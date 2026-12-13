import {Vector3, Spherical, MathUtils} from "three";

const {clamp, degToRad, lerp} = MathUtils;
const up = new Vector3(0,1,0);
const presets = {
  vivienda_v31: {panorama:[-.65,1.32,1.1], polar:78, margin:.012},
  herradura_v31: {panorama:[1,1.15,.35], polar:77, margin:.012}
};

// A conservative upper surface for static Y-up GLBs. Each projected triangle
// contributes its highest vertex to every cell in its XZ bounding rectangle.
function envelope(root, box, size) {
  const width = 160;
  const step = Math.max(size.x,size.z,Number.EPSILON)/width;
  const cell = v => clamp(Math.floor(v/step),0,width-1);
  const high = new Float64Array(width*width).fill(-Infinity);
  const low = new Float64Array(width*width).fill(Infinity);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const {index,attributes:{position}} = mesh.geometry;
    const vertex = (v,i) => v.fromBufferAttribute(position,index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    const count = index ? index.count : position.count;
    for (let i=0; i+2<count; i+=3) {
      vertex(a,i); vertex(b,i+1); vertex(c,i+2);
      const left=cell(Math.min(a.x,b.x,c.x)-box.min.x), right=cell(Math.max(a.x,b.x,c.x)-box.min.x);
      const start=cell(Math.min(a.z,b.z,c.z)-box.min.z), end=cell(Math.max(a.z,b.z,c.z)-box.min.z);
      const top=Math.max(a.y,b.y,c.y), bottom=Math.min(a.y,b.y,c.y);
      for (let z=start;z<=end;z++) for (let x=left;x<=right;x++) {
        const j=z*width+x;
        high[j]=Math.max(high[j],top);
        low[j]=Math.min(low[j],bottom);
      }
    }
  });

  const stride=width+1;
  const corners=new Float64Array(stride*stride).fill(-Infinity);
  const samples=[];
  for (let j=0;j<high.length;j++) {
    if (!Number.isFinite(high[j])) continue;
    const x=j%width, z=Math.floor(j/width), k=z*stride+x;
    // All four corners dominate this cell, so interpolation cannot dip below it.
    for (const p of [k,k+1,k+stride,k+stride+1]) corners[p]=Math.max(corners[p],high[j]);
    samples.push(box.min.x+(x+.5)*step,low[j],high[j],box.min.z+(z+.5)*step);
  }
  // Extend the footprint into empty cells once, so panning can slide along
  // a surveyed edge without centering the orbit in a large gap.
  const nearest=new Int32Array(high.length).fill(-1);
  const queue=[];
  for (let i=0;i<high.length;i++) if (Number.isFinite(high[i])) {
    nearest[i]=i;
    queue.push(i);
  }
  if (!queue.length) throw Error("Modelo sin superficie navegable");
  for (let cursor=0;cursor<queue.length;cursor++) {
    const j=queue[cursor];
    for (const k of [j-width,j+width,j-1,j+1]) {
      if (nearest[k]!==-1 || Math.abs(k%width-j%width)>1) continue;
      nearest[k]=nearest[j];
      queue.push(k);
    }
  }
  function anchor(t) {
    t.x=clamp(t.x,box.min.x,box.max.x);
    t.z=clamp(t.z,box.min.z,box.max.z);
    const index=cell(t.z-box.min.z)*width+cell(t.x-box.min.x);
    const j=nearest[index];
    if (j===index) return;
    t.x=Math.min(box.max.x,box.min.x+(j%width+.5)*step);
    t.z=Math.min(box.max.z,box.min.z+(Math.floor(j/width)+.5)*step);
  }
  const fallback=(box.min.y+box.max.y)/2;
  for (let i=0;i<corners.length;i++) if (!Number.isFinite(corners[i])) corners[i]=fallback;
  function height(x,z) {
    const u=(x-box.min.x)/step, v=(z-box.min.z)/step;
    const i=cell(x-box.min.x), j=cell(z-box.min.z), k=j*stride+i;
    return lerp(lerp(corners[k],corners[k+1],u-i),lerp(corners[k+stride],corners[k+stride+1],u-i),v-j);
  }

  // Fit the occupied cells in both frustum dimensions instead of retreating
  // to fit a sphere containing the empty corners of a long survey.
  function fit(target,dir,camera) {
    const right=new Vector3().crossVectors(up,dir).normalize();
    const vertical=new Vector3().crossVectors(dir,right);
    const tanY=Math.tan(degToRad(camera.fov/2)), tanX=tanY*camera.aspect;
    const point=new Vector3();
    let distance=0;
    for (let i=0;i<samples.length;i+=4) {
      for (let j=1;j<=2;j++) {
        point.set(samples[i],samples[i+j],samples[i+3]).sub(target);
        distance=Math.max(distance,point.dot(dir)+Math.max(Math.abs(point.dot(right))/tanX,
          Math.abs(point.dot(vertical))/tanY));
      }
    }
    return (distance+step*(1+1/Math.min(tanX,tanY)))*1.08;
  }
  return {height,fit,anchor};
}

export function aerialNavigation(camera, controls, root, box, options) {
  const size=box.getSize(new Vector3()), center=box.getCenter(new Vector3());
  const radius=size.length()/2;
  if (!(radius>0) || !Number.isFinite(radius)) throw Error("Extensión 3D inválida");
  const surface=envelope(root,box,size);
  const settings={...presets[options.propertyId],...options.navigation};
  const ratio=(value,base,min,max)=>Number.isFinite(value)?clamp(value,min,max):base;
  const clearance=radius*ratio(settings.margin,.015,.008,.1);
  // The entire eye path, including the chord between consecutive frames, stays
  // above the tallest world-space triangle. The target tracks local relief.
  const floor=box.max.y+clearance;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const offset=new Vector3();
  const direction=options.views?.panorama || presets[options.propertyId]?.panorama || options.direction || [.65,.95,1];
  const views={front:[0,.35,1],side:[1,.35,0],...options.views,panorama:direction,top:[0,1,.001]};
  camera.near=radius*.0005;
  controls.screenSpacePanning=false;
  controls.enableDamping=true;
  controls.dampingFactor=.12;
  controls.minPolarAngle=.001;
  controls.maxPolarAngle=degToRad(ratio(settings.polar,78,45,85));
  controls.minAzimuthAngle=-Infinity;
  controls.maxAzimuthAngle=Infinity;
  controls.minDistance=radius*ratio(settings.minDistance,.05,.02,.3);
  controls.autoRotateSpeed=1.5;
  let transition, lastTime=performance.now(), framing="panorama";

  function constrain() {
    const t=controls.target;
    offset.subVectors(camera.position,t);
    surface.anchor(t);
    const local=surface.height(t.x,t.z)+clearance*.1;
    t.y=tracking ? local : Math.max(local,Math.min(t.y,box.max.y));
    camera.position.copy(t).add(offset);
    camera.position.y=Math.max(camera.position.y,floor);
    camera.lookAt(t);
  }
  let tracking=true;
  // OrbitControls also updates synchronously inside wheel and touch handlers.
  controls.addEventListener("change",constrain);
  function stop() {
    transition=null;
    controls.autoRotate=false;
    options.onRotation?.(false);
  }
  controls.addEventListener("start",()=>{stop();framing=null;tracking=true;options.onManual?.();});

  const spherical=(eye,target)=>new Spherical().setFromVector3(eye.clone().sub(target));
  function move(to,target,smooth=true,followSurface=false) {
    stop();
    framing=null;
    // Drain pending inertia without letting it alter the next programmed pose.
    const eye=camera.position.clone(), focus=controls.target.clone();
    controls.enableDamping=false;
    controls.update();
    controls.enableDamping=true;
    camera.position.copy(eye);
    controls.target.copy(focus);
    tracking=followSurface;
    const a=spherical(eye,focus), b=spherical(to,target);
    b.phi=clamp(b.phi,controls.minPolarAngle,controls.maxPolarAngle);
    b.radius=clamp(b.radius,controls.minDistance,controls.maxDistance);
    b.theta=a.theta+Math.atan2(Math.sin(b.theta-a.theta),Math.cos(b.theta-a.theta));
    transition={a,b,focus,target,start:performance.now()};
    if (!smooth || reduced) interpolate(1);
  }
  const polar=new Spherical();
  function interpolate(t) {
    const {a,b,focus,target}=transition;
    const u=t*t*(3-2*t);
    polar.set(lerp(a.radius,b.radius,u),lerp(a.phi,b.phi,u),lerp(a.theta,b.theta,u));
    controls.target.lerpVectors(focus,target,u);
    camera.position.setFromSpherical(polar).add(controls.target);
    constrain();
    if (t===1) transition=null;
  }
  function update(now) {
    const moving=Boolean(transition);
    if (moving) interpolate(clamp((now-transition.start)/650,0,1));
    controls.update(clamp((now-lastTime)/1000,0,.1));
    lastTime=now;
    constrain();
    return moving;
  }
  function frame(name,smooth=true) {
    const target=center.clone();
    surface.anchor(target);
    target.y=surface.height(target.x,target.z)+clearance*.1;
    const sp=new Spherical().setFromVector3(new Vector3(...views[name]));
    sp.phi=clamp(sp.phi,controls.minPolarAngle,controls.maxPolarAngle);
    const dir=new Vector3().setFromSpherical(sp).normalize();
    const distance=surface.fit(target,dir,camera);
    move(dir.multiplyScalar(distance).add(target),target,smooth,true);
    framing=name;
  }
  function resize() {
    controls.maxDistance=radius*ratio(settings.maxDistance,3.6,3,6)/Math.min(1,camera.aspect);
    camera.far=controls.maxDistance+radius*4;
    if (framing) frame(framing,false);
  }
  function action(name) {
    const target=controls.target.clone(), delta=camera.position.clone().sub(target);
    if (["top","front","side","panorama"].includes(name)) return frame(name);
    if (name==="auto") {
      const enabled=!controls.autoRotate;
      transition=null;
      framing=null;
      controls.autoRotate=enabled;
      options.onRotation?.(enabled);
      return;
    }
    if (name==="orbit") delta.applyAxisAngle(up,Math.PI/6);
    else if (name==="in" || name==="out") delta.multiplyScalar(name==="in" ? .75 : 1.33);
    else {
      const axis=new Vector3().setFromMatrixColumn(camera.matrix,0);
      if (name==="up" || name==="down") axis.crossVectors(up,axis);
      target.addScaledVector(axis,delta.length()*.08*(name==="left" || name==="down"?-1:1));
    }
    move(delta.add(target),target,true,true);
  }
  return {update,resize,move,stop,action,reset:(smooth=true)=>frame("panorama",smooth)};
}
