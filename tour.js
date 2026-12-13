import {node, reducedMotion} from "./common.js";

const rad = Math.PI / 180;
const angle = n => Math.atan2(Math.sin(n),Math.cos(n));
function bearing(a,b) {
  return Math.atan2((b[1]-a[1])*Math.cos(a[0]*rad),b[0]-a[0]) / rad;
}

export async function createTour(stage,{base,scenes},change,back) {
  if (!window.Marzipano) await new Promise((resolve,reject) => {
    const script = node("script");
    script.src = base+"marzipano.js";
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  const M = window.Marzipano;
  const root = node("section",null,"tour");
  const surface = node("div",null,"sphere");
  surface.tabIndex = 0;
  surface.setAttribute("aria-label","Arrastra para girar o usa las flechas del teclado");
  const title = node("div",null,"scene-name");
  title.setAttribute("aria-live","polite");
  const rail = node("div",null,"scene-rail");
  const tools = node("div",null,"tour-tools");
  root.append(surface,title,rail,tools);
  stage.append(root);
  let viewer;
  try {
    viewer = new M.Viewer(surface,{controls:{mouseViewMode:"drag"}});
  } catch (error) {
    root.remove();
    throw error;
  }
  const resize = new ResizeObserver(() => {
    if (surface.clientWidth) viewer.updateSize();
  });
  resize.observe(surface);
  let active;
  const entries = new Map();
  function control(text,label,action,cls="") {
    const button = node("button",text,cls);
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label",label);
    button.onclick = action;
    return button;
  }
  const zoom = factor => active.view.setFov(active.view.fov()*factor);
  const reset = () => active.scene.lookTo(active.initial,{transitionDuration:reducedMotion.matches ? 0 : 400});
  tools.append(control("+","Acercar",()=>zoom(.8)),control("−","Alejar",()=>zoom(1.25)),
    control("↺","Restablecer orientación",reset),
    control("⛶","Alternar pantalla completa", async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.fullscreenEnabled) await stage.requestFullscreen();
      else root.classList.toggle("expanded");
    }));
  surface.onkeydown = e => {
    const actions = {ArrowLeft:()=>active.view.offsetYaw(-.12),ArrowRight:()=>active.view.offsetYaw(.12),
      ArrowUp:()=>active.view.offsetPitch(-.12),ArrowDown:()=>active.view.offsetPitch(.12),
      "+":()=>zoom(.8),"-":()=>zoom(1.25),Home:reset};
    if (Object.hasOwn(actions,e.key)) {e.preventDefault();actions[e.key]();}
  };
  for (const [i,data] of scenes.entries()) {
    const path = base+data.indice+"/";
    const thumb = control("",data.nombre,()=>root.showScene(data.indice),"scene-thumb");
    const img = node("img");
    img.src = path+"mini.webp";
    img.alt = "";
    thumb.append(img,node("span",String(i+1).padStart(2,"0")));
    rail.append(thumb);
    entries.set(data.indice,{data,thumb,path,i});
  }
  function initialize(entry) {
    const {path,data} = entry;
    const source = M.ImageUrlSource.fromString(path+"{z}/{f}/{y}/{x}.jpg",{cubeMapPreviewUrl:path+"preview.jpg"});
    const initial = {yaw:(data.yaw ?? 0)*rad,pitch:(data.pitch ?? 31)*rad,fov:Math.min(88,112*surface.clientHeight/surface.clientWidth)*rad};
    const view = new M.RectilinearView(initial,M.RectilinearView.limit.traditional(data.size,102*rad,128*rad));
    const scene = viewer.createScene({source,geometry:new M.CubeGeometry(data.levels),view});
    Object.assign(entry,{scene,view,initial});
    for (const link of data.enlaces || []) {
      const dest = entries.get(link.destino ?? link)?.data;
      if (!dest) continue;
      const yaw = link.yaw ?? (data.ll && dest.ll && Number.isFinite(data.rumbo) ?
        bearing(data.ll,dest.ll)-data.rumbo : null);
      if (!Number.isFinite(yaw)) continue;
      const arrow = control("↑","Ir a "+dest.nombre,()=>root.showScene(dest.indice),"tour-arrow");
      arrow.append(node("span",dest.nombre));
      scene.hotspotContainer().createHotspot(arrow,{yaw:angle(yaw*rad),pitch:(link.pitch ?? 41)*rad});
    }
    const cone = {};
    entry.cone = cone;
    function update() {
      if (!surface.clientWidth || !surface.clientHeight) return;
      cone.rumbo = data.rumbo + view.yaw()/rad;
      cone.amplitud = 2*Math.atan(Math.tan(view.fov()/2)*surface.clientWidth/surface.clientHeight)/rad;
    }
    view.addEventListener("change",update);
    update();
  }
  root.showScene = id => {
    const entry = entries.get(id) || entries.values().next().value;
    viewer.updateSize();
    if (!entry.scene) initialize(entry);
    if (entry !== active) {
      active = entry;
      entry.scene.switchTo({transitionDuration:reducedMotion.matches ? 0 : 450});
    }
    root.dataset.scene = entry.data.indice;
    title.replaceChildren(node("small",entry.data.tipo+" · "+(entry.i+1)+" / "+scenes.length),
      node("strong",entry.data.nombre));
    for (const item of entries.values()) item.thumb.setAttribute("aria-pressed",String(item === entry));
    rail.scrollLeft = entry.thumb.offsetLeft - (rail.clientWidth-entry.thumb.offsetWidth)/2;
    change(entry.data.indice,entry.cone);
  };
  if (scenes.some(s=>s.ll)) root.append(control("Ortofoto","Volver a la ortofotografía",()=>{
    root.classList.remove("expanded");
    back();
  },"tour-map"));
  return root;
}
