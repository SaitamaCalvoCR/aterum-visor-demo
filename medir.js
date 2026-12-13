import "./vendor/proj4.js";
import {node} from "./common.js";

const CRTM05 = "+proj=tmerc +lat_0=0 +lon_0=-84 +k=0.9999 +x_0=500000 +y_0=0 +ellps=GRS80 +units=m +no_defs";

function intersect(a,b,c,d) {
  const side = (p,q,r) => Math.sign((q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]));
  return side(a,b,c)*side(a,b,d) <= 0 && side(c,d,a)*side(c,d,b) <= 0 &&
    [0,1].every(axis => Math.min(a[axis],b[axis]) <= Math.max(c[axis],d[axis]) &&
      Math.min(c[axis],d[axis]) <= Math.max(a[axis],b[axis]));
}

function surface(points) {
  const n = points.length;
  let sum = 0;
  for (let i=0; i<n; i++) {
    const [x,y] = points[i];
    const [u,v] = points[(i+1)%n];
    sum += (x-points[0][0])*(v-points[0][1]) - (y-points[0][1])*(u-points[0][0]);
    for (let j=i+2; j<n; j++) {
      if ((j+1)%n === i) continue;
      if (intersect(points[i], points[(i+1)%n], points[j], points[(j+1)%n])) return null;
    }
  }
  return Math.abs(sum)/2;
}

export function measurements(map, root) {
  const tools = node("div", null, "measure-actions");
  const status = node("p", "", "measure-status");
  status.setAttribute("role", "status");
  const drawing = node("div", null, "measure-drawing");
  const hint = node("p");
  hint.setAttribute("role","status");
  drawing.append(hint);
  drawing.hidden = true;
  const panel = root.closest("details");
  panel.parentElement.append(drawing);
  const transform = globalThis.proj4("EPSG:4326", CRTM05);
  const completed = L.layerGroup().addTo(map);
  const draft = L.featureGroup().addTo(map);
  const style = {color:"#5b2807", weight:3, fillColor:"#fff0a8", fillOpacity:.28, interactive:false, pane:"mediciones"};
  let mode, points = [];
  function button(label, fn, target = tools) {
    const b = node("button", label, "outline");
    b.onclick = fn;
    target.append(b);
    return b;
  }
  const cancel = () => {
    mode = null; points = []; draft.clearLayers();
    finish.disabled = true;
    drawing.hidden = true;
  };
  function start(kind) {
    map.fire("aterum-measuring");
    cancel();
    mode = kind;
    hint.textContent = kind === "area" ? "Marcá tres o más vértices." : "Marcá dos o más vértices.";
    panel.open = false;
    drawing.hidden = false;
  }
  button("Medir distancia", () => start("distance"));
  button("Medir superficie", () => start("area"));
  const finish = button("Terminar medición", () => {
    const xy = points.map(({lng,lat}) => transform.forward([lng,lat]));
    const value = mode === "area" ? surface(xy) : xy.slice(1)
      .reduce((sum, [x,y], i) => sum+Math.hypot(x-xy[i][0],y-xy[i][1]),0);
    if (!Number.isFinite(value) || value <= 0) {
      cancel();
      status.textContent = "Geometría inválida. Dibujá nuevamente sin cruzar los bordes.";
      panel.open = true;
      return;
    }
    const label = `${value.toLocaleString("es-CR",{maximumFractionDigits:2})} ${mode === "area" ? "m²" : "m"} · referencial`;
    completed.addLayer((mode === "area" ? L.polygon(points,style) : L.polyline(points,style))
      .bindTooltip(label,{permanent:true,direction:"center"}));
    cancel();
    status.textContent = label;
    panel.open = true;
  }, drawing);
  button("Cancelar trazado", () => {cancel(); panel.open = true;}, drawing);
  finish.disabled = true;
  map.on("aterum-profile",cancel);
  button("Borrar mediciones", () => {cancel(); completed.clearLayers(); status.textContent = "Mediciones borradas.";});
  root.replaceChildren(tools,status,node("small","Mediciones referenciales en CR05 / CRTM05."));
  map.on("click", ({latlng}) => {
    if (!mode || points.at(-1)?.equals(latlng)) return;
    points.push(latlng);
    draft.clearLayers();
    for (const point of points) draft.addLayer(L.circleMarker(point,{...style,radius:4,fillOpacity:1}));
    draft.addLayer(mode === "area" && points.length >= 3 ? L.polygon(points,style) : L.polyline(points,style));
    finish.disabled = points.length < (mode === "area" ? 3 : 2);
  });
  return {visible(show) {
    if (show) {completed.addTo(map); draft.addTo(map);}
    else {cancel(); completed.remove(); draft.remove(); status.textContent = "";}
  }};
}
