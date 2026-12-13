import {muestrear,estadisticas} from "./muestreo.js";
import "./vendor/proj4.js";

const $ = id => document.getElementById(id);
const svg = (tag,attrs,root) => {
  const child=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [key,value] of Object.entries(attrs))child.setAttribute(key,value);
  root.append(child);
  return child;
};

export function prepararPerfil(map,pack,registrar) {
  const get = pack.get;
  $("profile").hidden=false;
  const chart=$("chart"), slider=$("sample"), status=$("profile-status");
  let points=[],samples=[],drawing=false,context,request;
  const line=L.polyline([],{color:"#a86108",weight:4,interactive:false,pane:"mediciones"});
  const cursor=L.circleMarker([0,0],{radius:6,color:"#8c5300",fillOpacity:.9,interactive:false,pane:"mediciones"});
  get("topografia/estadisticas.json").then(stats=>{
    const outputs=[[stats.elevacion_m?.min,"Mínima","m"],[stats.elevacion_m?.max,"Máxima","m"],
      [stats.elevacion_m?.media,"Media","m"],[stats.elevacion_m?.rango,"Desnivel","m"],
      [stats.pendiente_pct?.media,"Pendiente media","%"]];
    $("terrain-summary").textContent=outputs.filter(([value])=>Number.isFinite(value))
      .map(([value,label,unit])=>`${label} ${value.toLocaleString("es-CR",{maximumFractionDigits:1})} ${unit}`).join(" · ");
  }).catch(()=>{});
  const info=()=>{status.textContent="Dibuja una línea de dos o más vértices en el mapa.";};
  info();
  registrar({archivo:"topografia/pendientes/pendientes.png",nombre:"Pendientes",modulo:"topografia",visible:false},async()=>{
    const [meta, legend]=await Promise.all([get("topografia/pendientes/georreferenciacion.json"),
      get("topografia/pendientes/leyenda.json")]);
    if(meta.crs!=="EPSG:3857") throw new Error("Proyección no compatible.");
    const [x,y,X,Y]=meta.bounds_xy;
    const overlay=L.imageOverlay(pack.url("topografia/pendientes/pendientes.png"),[
      L.CRS.EPSG3857.unproject(L.point(x,y)),L.CRS.EPSG3857.unproject(L.point(X,Y))],{opacity:.68,pane:"tematico"});
    const container=$("slope-legend");
    overlay.on("add",()=>{
      container.replaceChildren();
      for(const item of legend.filter(row=>row.color)){
        const entry=document.createElement("span"), swatch=document.createElement("i");
        swatch.className="layer-swatch";swatch.style.background=item.color;
        entry.append(swatch,item.etiqueta);container.append(entry);
      }
      container.hidden=false;
    });
    overlay.on("remove",()=>container.hidden=true);
    return overlay;
  });
  if(pack.data.modo==="revision_local")for(const [id,label] of [["relieve","Relieve sombreado"],["elevacion","Mapa de elevaciones"]]){
    const archivo=`topografia/${id}/${id}.png`;
    registrar({archivo,nombre:label,modulo:"topografia",visible:false},async()=>{
      const meta=await get(`topografia/${id}/georreferenciacion.json`);
      const [x,y,X,Y]=meta.bounds_xy;
      return L.imageOverlay(pack.url(archivo),[L.CRS.EPSG3857.unproject(L.point(x,y)),
        L.CRS.EPSG3857.unproject(L.point(X,Y))],{opacity:.64,pane:"tematico"});
    });
  }
  function clear(){
    drawing=false;points=[];samples=[];line.remove();cursor.remove();chart.replaceChildren();slider.hidden=true;
    $("profile-reading").textContent="";$("finish").disabled=true;$("csv").disabled=true;info();
  }
  $("clear").onclick=clear;
  map.on("aterum-mode aterum-measuring",()=>{if(drawing)clear();});
  $("draw").onclick=()=>{
    map.fire("aterum-profile");clear();drawing=true;line.setLatLngs([]).addTo(map);
    status.textContent="Marca los vértices y pulsa Finalizar.";
  };
  map.getContainer().addEventListener("click",event=>{
    if(!drawing)return;
    if (event.target.closest(".leaflet-control, .leaflet-popup")) return;
    event.stopPropagation();
    points.push(map.mouseEventToLatLng(event));line.setLatLngs(points);$("finish").disabled=points.length<2;
  },true);
  async function load() {
    const [grid,meta] = await Promise.all([get("topografia/elevacion/cuadricula.json"),get("topografia/elevacion/metadatos.json")]);
    if(meta.crs!=="8908" || meta.unidad!=="m" || !meta.wkt || !Array.isArray(grid) ||
       !grid.length || meta.geotransform[2]!==0 || meta.geotransform[4]!==0)
      throw new Error("La cuadrícula métrica no es compatible.");
    return {grid,meta,transform:globalThis.proj4("EPSG:4326",meta.wkt)};
  }
  $("finish").onclick=async()=>{
    if(!drawing || points.length<2)return;
    drawing=false;$("finish").disabled=true;
    try{
      request??=load();
      context=await request;
      const {grid,meta,transform}=context;
      samples=muestrear(grid,meta.geotransform,points.map(({lat,lng})=>transform.forward([lng,lat])),
        Math.min(...meta.resolucion_m)/2);
      render();
      const kind={mdt:"Modelo digital del terreno",mds:"Modelo digital de superficie"}[String(meta.tipo_modelo).toLowerCase()]
        || "Modelo de elevación de tipo no documentado";
      status.textContent=`${kind} · ${meta.resolucion_m.join(" × ")} m. ${meta.precision_vertical_m==null?"Precisión vertical sin documentar.":""}`;
      $("csv").disabled=false;
    }catch(error){request=null;status.textContent=error.message;}
  };
  function render(){
    const summary=estadisticas(samples), span=Math.max(1,summary.rango_m);
    const x=p=>10+300*p.distancia_m/summary.longitud_m;
    const y=p=>115-100*(p.elevacion_m-summary.min_m)/span;
    chart.replaceChildren();
    const parts=[];
    let draw=false;
    for(const sample of samples){
      if(sample.elevacion_m===null){
        svg("line",{x1:x(sample),x2:x(sample),y1:10,y2:115,stroke:"#d8bb92","stroke-width":4},chart);
        draw=false;
        continue;
      }
      parts.push(`${draw?"L":"M"}${x(sample)},${y(sample)}`);
      draw=true;
    }
    svg("path",{d:parts.join(" "),fill:"none",stroke:"#087b61","stroke-width":2},chart);
    const rule=svg("line",{y1:10,y2:115,stroke:"#a86108"},chart);
    slider.max=samples.length-1;slider.hidden=false;
    function show(i) {
      const sample=samples[i];
      const [lng,lat]=context.transform.inverse([sample.x,sample.y]);
      cursor.setLatLng([lat,lng]).addTo(map);
      rule.setAttribute("x1",x(sample));rule.setAttribute("x2",x(sample));
      slider.value=i;
      $("profile-reading").textContent=`${sample.distancia_m.toFixed(1)} m · ${sample.elevacion_m==null?"Sin elevación":sample.elevacion_m.toFixed(2)+" m de elevación"}`;
    }
    slider.oninput=()=>show(Number(slider.value));
    chart.onpointermove=event=>{
      if(!samples.length)return;
      const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(chart.getScreenCTM().inverse());
      let nearest=0;
      samples.forEach((p,i)=>{if(Math.abs(x(p)-point.x)<Math.abs(x(samples[nearest])-point.x))nearest=i;});
      show(nearest);
    };
    show(0);
  }
  $("csv").onclick=()=>{
    if(!samples.length)return;
    const cols=Object.keys(samples[0]);
    const text=[cols.join(","),...samples.map(row=>cols.map(key=>row[key]??"").join(","))].join("\n");
    const url=URL.createObjectURL(new Blob([text],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="perfil_terreno.csv";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
}
