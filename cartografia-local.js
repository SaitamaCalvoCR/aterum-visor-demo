// Coordenadas normalizadas de Web Mercator para dibujar únicamente el encuadre visible.
const cache = new Map();
const world = 40075016.68557849;
const bounds = [[9.45,-84.85],[9.98,-84.35]];
const url = file => new URL("./assets/bases/"+file,import.meta.url).href;
const major = new Set(["motorway","trunk","primary","secondary","tertiary"]);
const area = new Set(["park","water","building"]);

function index(row, contour) {
  const [type,name,ref,geometry] = contour ? ["contour",row[0],"",row[1]] : row;
  const paths = area.has(type) ? geometry.flat() : [type==="place" || type==="poi" ? [geometry] : geometry];
  let west=1,east=0,north=1,south=0;
  for (const path of paths) for (const point of path) {
    const [x,y] = point;
    point[0] = contour ? .5+x/world : .5+x/360;
    point[1] = contour ? .5-y/world : .5-Math.asinh(Math.tan(y*Math.PI/180))/(2*Math.PI);
    west=Math.min(west,point[0]); east=Math.max(east,point[0]);
    north=Math.min(north,point[1]); south=Math.max(south,point[1]);
  }
  return {type,name,ref,paths,west,east,north,south};
}

function data(file) {
  if (!cache.has(file)) cache.set(file,fetch(url(file+".json")).then(async response=>{
    if (!response.ok) throw Error(file);
    const rows=await response.json();
    return rows.map(r=>index(r,file==="curvas"));
  }).catch(error=>{cache.delete(file);throw error;}));
  return cache.get(file);
}

function render(map, mode, canvas, labels, datasets) {
  const dark=mode==="oscuro", hybrid=mode==="hibrido", topo=mode==="topografico";
  const z=map.getZoom(), scale=256*2**z, origin=map.getPixelBounds().min;
  const {x:w,y:h}=map.getSize();
  const dpr=Math.min(devicePixelRatio,2);
  canvas.width=w*dpr; canvas.height=h*dpr;
  canvas.style.width=w+"px"; canvas.style.height=h+"px";
  const ctx=canvas.getContext("2d");
  ctx.scale(dpr,dpr);
  ctx.lineCap=ctx.lineJoin="round";
  const pos=map.containerPointToLayerPoint([0,0]);
  L.DomUtil.setPosition(canvas,pos);
  L.DomUtil.setPosition(labels,pos);
  const candidates=[], roads=[];
  const X=x=>x*scale-origin.x, Y=y=>y*scale-origin.y;
  const rank={park:0,water:1,contour:2,building:3,river:4};
  const visible=datasets.flatMap(rows=>rows.filter(f=>X(f.west)<w+40 && X(f.east)>-40 &&
    Y(f.north)<h+40 && Y(f.south)>-40));
  visible.sort((a,b)=>(rank[a.type]??5)-(rank[b.type]??5));
  for (const f of visible) {
    const {type:t,name,ref,paths}=f;
    const x=X((f.west+f.east)/2), y=Y((f.north+f.south)/2);
    if (t==="place" || t==="poi" || t==="building" || t==="park") {
      const town=t==="place" && ["city","town","village"].includes(ref);
      if (name && z>=(town?9:t==="place"?12:t==="park"?14:16))
        candidates.push([town?0:t==="place"?2:5,name,x,y,t==="place"?"town":"poi"]);
      if (!area.has(t)) continue;
    }
    const main=major.has(t), contour=t==="contour", water=t==="river";
    if (t==="proposed" || t==="construction" || (hybrid && (area.has(t) || water))) continue;
    if (contour && (z<12 || (z<14 && name%100))) continue;
    if (!main && !area.has(t) && !contour && z<(water?12:13)) continue;
    if (t==="building" && z<15) continue;
    const path=new Path2D();
    let anchor, best=Infinity;
    for (const points of paths) {
      let a,b;
      for (const [lng,lat] of points) {
        const u=X(lng),v=Y(lat);
        if (a===undefined) path.moveTo(u,v);
        else {
          path.lineTo(u,v);
          if ((name || ref) && !area.has(t)) {
            const dx=u-a,dy=v-b;
            const fraction=Math.max(0,Math.min(1,((w/2-a)*dx+(h/2-b)*dy)/(dx*dx+dy*dy||1)));
            const px=a+fraction*dx,py=b+fraction*dy;
            const cost=Math.hypot(px-w/2,py-h/2);
            if (cost<best && px>20 && px<w-20 && py>20 && py<h-20) {
              anchor=[px,py,Math.atan(dy/(dx||.001))]; best=cost;
            }
          }
        }
        a=u;b=v;
      }
    }
    if (area.has(t)) {
      ctx.fillStyle=t==="water"?(dark?"#173949":"#add9e9"):t==="park"?
        (dark?"#28443d":topo?"#72995326":"#d0e5c8"):(dark?"#47585e":"#d6cec0");
      ctx.fill(path,"evenodd");
      if (t==="building") {ctx.lineWidth=.65;ctx.strokeStyle=dark?"#637579":"#b8afa1";ctx.stroke(path);}
    } else if (contour || water) {
      ctx.lineWidth=water ? 1.6 : name%100 ? .65 : 1.2;
      ctx.strokeStyle=water?(dark?"#43819a":"#70bad4"):name%100?"#8b674666":"#80542ea6";
      ctx.stroke(path);
      if (anchor && name && (water || !(name%100))) candidates.push([6,water?name:name+" m",...anchor.slice(0,2),water?"water":"height",anchor[2]]);
    } else {
      const width=hybrid?(main?2:1.1):Math.max(1,Math.min(16,2**(z-15)*1.7))+(main?2.5:0);
      ctx.strokeStyle=hybrid?"#14211e88":dark?"#182627":"#b7bcaf";
      ctx.lineWidth=width+(hybrid?1:1.6);ctx.stroke(path);
      roads.push([path,width,main]);
      if (anchor) {
        if (ref && main) candidates.push([1,ref,anchor[0],anchor[1],"route"]);
        if (name && z>=(main?13:14)) candidates.push([main?3:4,name,anchor[0],anchor[1]+(ref?28:0),"street",anchor[2]]);
      }
    }
  }
  for (const [path,width,main] of roads) {
    ctx.strokeStyle=main?(dark?"#cfa665":hybrid?"#ffdb81":"#ffda8a"):dark?"#66797c":hybrid?"#ffffff99":"#fff";
    ctx.lineWidth=width;ctx.stroke(path);
  }
  const used=[], names=new Set(), fragment=document.createDocumentFragment();
  for (const [,name,x,y,kind,angle=0] of candidates.sort((a,b)=>a[0]-b[0])) {
    if (names.has(name) || y<15 || y>h-18) continue;
    const rotation=Math.abs(angle)>1.2?0:angle;
    const half=String(name).length*(kind==="town"?4.7:3.6)+10;
    const dx=Math.abs(Math.cos(rotation))*half+5,dy=Math.abs(Math.sin(rotation))*half+12;
    if (x<dx || x>w-dx || used.some(([u,v,a,b])=>Math.abs(u-x)<a+dx && Math.abs(v-y)<b+dy)) continue;
    used.push([x,y,dx,dy]);names.add(name);
    const label=document.createElement("span");
    label.className="geo-label "+kind;
    label.textContent=name;
    label.style.cssText=`left:${x}px;top:${y}px;transform:translate(-50%,-50%) rotate(${rotation}rad)`;
    fragment.append(label);
  }
  labels.replaceChildren(fragment);
}

export async function regional(map,mode,osm,status) {
  const topo=mode==="topografico";
  const datasets=await Promise.all(topo?[data("region"),data("curvas")]:[data("region")]);
  if (!map.getPane("referencias")) {
    const pane=map.createPane("referencias");
    pane.style.zIndex=290;pane.style.pointerEvents="none";
  }
  const Cartography=L.Layer.extend({
    options:{attribution:osm},
    onAdd() {
      this.canvas=L.DomUtil.create("canvas","base-lines leaflet-zoom-hide",map.getPane("contexto"));
      this.labels=L.DomUtil.create("div","geo-labels leaflet-zoom-hide",map.getPane("referencias"));
      this.draw();
    },
    onRemove(){this.canvas.remove();this.labels.remove();},
    getEvents(){return {moveend:this.draw,resize:this.draw};},
    draw() {
      if (!this._map || !this.canvas) return;
      render(map,mode,this.canvas,this.labels,datasets);
      if (map.getZoom()>=15 && !this.detail) {
        this.detail=data("detalle").then(rows=>{
          datasets.push(rows);
          if (this._map) this.draw();
        }).catch(()=>{this.detail=null;if (this._map) status.textContent="Detalle cartográfico no disponible.";});
      }
      if (!map.getBounds().intersects(bounds)) status.textContent="Fuera de la cobertura de referencias regionales.";
      else if (status.textContent.startsWith("Fuera de")) status.textContent="";
    }
  });
  const group=L.layerGroup();
  if (topo) {
    const relief=L.imageOverlay(url("relieve.webp"),bounds,{pane:"contexto",
      attribution:'<a href="./assets/bases/credito.txt" target="_blank">Copernicus GLO-30 · curvas 20 m</a>'});
    relief.on("error",()=>{status.textContent="No se pudo cargar el relieve.";});
    group.addLayer(relief);
  }
  return group.addLayer(new Cartography());
}
