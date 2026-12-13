import {orthoLayer, orthoBounds} from "./ortho-layer.js";
import {toolsForMap} from "./map-v32.js";
import {parcelStyle} from "./predios.js";
import {layerPanel, layerSwitch, roadLayer} from "./fondos.js";
import {catalogo,cargar} from "./paquetes.js";
import {readNavigation,writeNavigation} from "./navigation.js";
import {fondos} from "./fondos.js";
const $ = id => document.getElementById(id);
const groups = {propiedad:"Propiedad",topografia:"Topografía",servicios:"Servicios cercanos",
  transporte:"Transporte público",hidrografia:"Agua y entorno natural",drenaje:"Drenaje"};
const conex={directa:"Calle de acceso",cercana:"Paradas cercanas",regional:"Conexiones regionales",contexto:"Trazado de referencia"};
const colors = {propiedad:"#b57908",servicios:"#14694b",transporte:"#3159a1",hidrografia:"#086685",topografia:"#905b2d"};
const views = {mapa:["btnMapa","vistaMapa"],"3d":["btn3D","vista3D"],informacion:["btnInfo","vistaInfo"]};
const number = (x,d=1) => x.toLocaleString("es-CR",{maximumFractionDigits:d});
const make = (type,value) => {
  const node=document.createElement(type);
  if(value!=null) node.textContent=value;
  return node;
};
let map, pack, model, busy, shown, fitBounds, sectionActive, selectedItem, selectedShape, chartAvailable=false, moduleEpoch=0;
const registry = new Map(), controls = new Map();
const ICON = {
  gasolineras:'<path d="M4 21V4h9v17M3 21h11M6 8h5M13 12h2l2 2v4a2 2 0 0 0 4 0V8l-3-3"/>',
  supermercados:'<path d="M2 3h3l3 12h11l3-8H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  educacion:'<path d="M2 9l10-5 10 5-10 5zM6 11v6c4 3 8 3 12 0v-6"/>',
  salud:'<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
  farmacias:'<path d="M6 18a5 5 0 0 1 0-7l5-5a5 5 0 1 1 7 7l-5 5a5 5 0 0 1-7 0zM9 9l6 6"/>',
  transporte:'<rect x="4" y="3" width="16" height="16" rx="3"/><path d="M4 11h16M7 19v2m10-2v2M8 15h1m6 0h1"/>',
  hidrografia:'<path d="M12 3c-2 4-6 7-6 12a6 6 0 0 0 12 0c0-5-4-8-6-12z"/>',
  turismo:'<path d="m12 3 2.8 5.6 6.2 1-4.5 4.3 1.1 6.1-5.6-3-5.6 3 1.1-6.1L3 9.6l6.2-1z"/>',
  default:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="2"/>'
};
function icon(props,module){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+(ICON[props.categoria]||ICON[module]||ICON.default)+'</svg>';
}

function message(text) {
  $("mapStatus").textContent=text;
  $("mapStatus").hidden=!text;
}

function popup(props, row) {
  const element=make("section");
  const labels={gasolineras:"Gasolinera",supermercados:"Supermercado",educacion:"Educación",
    salud:"Salud",farmacias:"Farmacia",rio:"Río",quebrada:"Quebrada",stream:"Quebrada"};
  element.append(make("strong",props.nombre || row.nombre));
  const pair=(label,value)=>{if(value!=null && value!=="")element.append(make("p",`${label} · ${value}`));};
  pair("Categoría",labels[props.categoria] || props.categoria || props.tipo);
  if (Number.isFinite(props.distancia_m)) pair("Distancia lineal",number(props.distancia_m)+" m");
  if (Number.isFinite(props.distancia_red_m)) pair("Distancia por red",number(props.distancia_red_m/1000)+" km");
  if (Number.isFinite(props.duracion_s)) pair("Tiempo estimado",number(props.duracion_s/60)+" min");
  pair("Origen del recorrido",props.estado_acceso);
  pair("Conectividad",conex[props.nivel_conectividad]);
  pair("Estado",props.estado_servicio?.replaceAll("_"," "));
  pair("Operador",props.operador);
  pair("Origen",props.origen);
  pair("Destino",props.destino);
  pair("Sentido",props.sentido);
  pair("Licencia",props.licencia);
  pair("Atribución",props.atribucion);
  pair("Descripción",props.descripcion);
  for(const stop of props.paradas||[]){
    pair("Parada", [stop.nombre||"Parada registrada", Number.isFinite(stop.distancia_lineal_m)?number(stop.distancia_lineal_m)+" m lineales":null,
      Number.isFinite(stop.distancia_peatonal_m)?number(stop.distancia_peatonal_m)+" m a pie":null,
      Number.isFinite(stop.duracion_peatonal_s)?number(stop.duracion_peatonal_s/60)+" min estimados":null,
      stop.metodo?.replaceAll("_"," "),stop.confianza_acceso?.replaceAll("_"," ")].filter(Boolean).join(" · "));
  }
  for(const terminal of props.terminales||[])pair("Terminal",terminal.nombre||terminal.localidad);
  pair("Fuente",props.fuente==="osm"?"OpenStreetMap":props.fuente);
  if (row.modulo==="hidrografia") element.append(make("p","Elemento cartografiado de referencia."));
  return element;
}

function registrar(row, factory) {
  const key=row.archivo, section=row.modulo || "propiedad", color=colors[section] || "#697969";
  if (registry.has(key)) throw new Error("Hay capas duplicadas en el manifiesto.");
  if (!controls.has(section)) {
    const item=make("details");
    item.open=true;
    item.append(make("summary",groups[section] || section));
    $("layers").append(item);
    controls.set(section,item);
  }
  const label=make("label"), input=make("input"), swatch=make("span");
  input.type="checkbox";
  swatch.className="layer-swatch";
  swatch.style.background=color;
  label.append(input,swatch,document.createTextNode(row.nombre));
  controls.get(section).append(label);
  const state={input, row, layer:null, pending:null, factory, color};
  registry.set(key,state);
  input.addEventListener("change",()=>toggle(state));
  input.checked=row.visible;
  return state;
}

async function toggle(state) {
  if (!state.input.checked) {
    state.layer?.remove();
    return;
  }
  try {
    if (!state.layer) {
      state.pending ??= state.factory(state.color);
      state.layer=await state.pending;
    }
    if (state.input.checked) {
      state.layer.addTo(map);
      if (!fitBounds?.isValid() && state.layer.getBounds?.().isValid()) {
        fitBounds=state.layer.getBounds();
        $("fit").disabled=false;
        center();
      }
    }
  } catch {
    state.input.checked=false;
    $("layer-status").textContent=`No se pudo cargar ${state.row.nombre}. Vuelve a activarla para reintentar.`;
  } finally {state.pending=null;}
}

function center() {
  if (fitBounds?.isValid()) map.fitBounds(fitBounds,{paddingTopLeft:[42,85],paddingBottomRight:[45,94],maxZoom:20,animate:false});
}

async function cartografia(data) {
  map=L.map("map",{attributionControl:true,maxZoom:24});
  new ResizeObserver(()=>map.invalidateSize({animate:false})).observe($("map"));
  for (const [name,z] of Object.entries({contexto:210,ortofoto:250,tematico:320,lineas:410,prediosContexto:440,predio:465,poi:510,mediciones:540,rotulos:570}))
    map.createPane(name).style.zIndex=z;
  L.control.scale({imperial:false}).addTo(map);
  const pending=[];
  for (const row of data.capas) {
    const layer = registrar(row,async color=>{
      const fc=await pack.get(row.archivo);
      if (fc.type!=="FeatureCollection" || !Array.isArray(fc.features)) throw new Error("GeoJSON inválido.");
      const parcel=row.fuente==="expediente" && !row.modulo;
      return L.geoJSON(fc,{pane:parcel?"predio":"lineas",style:f=>parcel ? parcelStyle(true) : ({color,weight:3,fillOpacity:.16,dashArray:row.modulo==="transporte"&&f.properties?.duracion_s?"7 5":null}),
        pointToLayer:(f,ll)=>L.marker(ll,{pane:"poi",icon:L.divIcon({className:"map-pin",html:icon(f.properties||{},row.modulo),
          iconSize:[30,30],iconAnchor:[15,15],popupAnchor:[0,-14]})}),
        onEachFeature:(f,g)=>g.bindPopup(()=>popup(f.properties || {},row))});
    });
    layer.input.checked=row.visible && !row.modulo;
    if(layer.input.checked) pending.push(toggle(layer));
  }
  let ortho;
  for (const item of data.multimedia.filter(m=>m.tipo==="ortofoto" && m.limites_wgs84?.length===4)) {
    const [x,y,X,Y]=item.limites_wgs84;
    if (![x,y,X,Y].every(Number.isFinite) || x>=X || y>=Y) continue;
    const row={...item,visible:!ortho,nombre:item.nombre || "Ortofotografía"};
    const state=registrar(row,async()=>{
      const overlay=orthoLayer(item, pack.url(item.archivo));
      overlay.on(item.formato === "xyz" ? "tileerror" : "error",()=>{
        if (item.formato === "xyz") { $("layer-status").textContent="Algunas teselas no están disponibles."; return; }
        overlay.remove();state.input.checked=false;
        $("layer-status").textContent="La ortofoto no se pudo cargar.";
      });
      if (!ortho) ortho=overlay;
      return overlay;
    });
    if(row.visible) {
      state.input.checked = new URLSearchParams(location.search).get("modo") !== "entorno";
      if (state.input.checked) pending.push(toggle(state));
      $("opacity-panel").hidden=false;
      $("opacity").oninput=()=>ortho?.setOpacity(Number($("opacity").value)/100);
      const zoom=make("button","Acercar a la ortofoto");
      zoom.className="outline";
      zoom.onclick=()=>map.fitBounds([[y,x],[Y,X]],{padding:[35,50],maxZoom:20});
      $("opacity-panel").append(zoom);
    }
  }
  if (data.fuentes.osm) map.attributionControl.addAttribution(
    '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · ODbL');
  await Promise.all(pending);
  const limit=[...registry.values()].find(s=>s.layer?.getBounds?.().isValid() && s.row.fuente==="expediente" && !s.row.modulo);
  if (limit) {
    fitBounds=limit.layer.getBounds();
    if(Number.isFinite(pack.ficha.area_m2)){
      L.marker(fitBounds.getCenter(),{pane:"rotulos",interactive:false,
        icon:L.divIcon({className:"parcel-label",html:number(pack.ficha.area_m2,0)+" m²",iconSize:null})}).addTo(map);
    }
    $("fit").disabled=false;
    center();
    message("");
  } else {
    const context=data.capas.find(r=>r.modulo==="servicios") || data.capas[0];
    let points=[];
    if(context) try{
      const fc=await pack.get(context.archivo);
      points=fc.features.flatMap(f=>f.geometry?.type==="Point"?[f.geometry.coordinates]:[]);
    }catch{}
    if(points.length){
      const middle=i=>points.map(p=>p[i]).sort((a,b)=>a-b)[Math.floor(points.length/2)];
      const ll=[1,0].map(i=>Math.round(middle(i)*100)/100);
      fitBounds=L.latLngBounds(ll,ll).pad(.1); map.setView(ll,14);
      $("fit").textContent="Centrar sector";$("fit").disabled=false;
      message("Vista del sector · perímetro reservado");
    }else{const xyz = data.multimedia.find(item => item.formato === "xyz" && item.limites_wgs84);
      if (xyz) {
        fitBounds = L.latLngBounds(orthoBounds(xyz));
        map.setView(fitBounds.getCenter(), 14);
        $("fit").disabled = false; message("");
      } else if (data.centro_sector_v32?.length === 2) {
        const center = data.centro_sector_v32;
        fitBounds = L.latLngBounds(center, center);
        map.setView(center, 14);
        $("fit").textContent = "Centrar sector"; $("fit").disabled = false;
        message("Vista general del sector");
      } else {
        map.setView([0,0],2);message("El paquete no contiene una ubicación pública para encuadrar.");
      }}
  }
  $("fit").onclick=()=>limit?center():(fitBounds && map.setView(fitBounds.getCenter(),14));
  for(const [id,zoom] of [["nearby",14],["region",11]]){
    $(id).disabled=!fitBounds;$(id).onclick=()=>map.setView(fitBounds.getCenter(),zoom);
  }
  fondos(map,$("base-options"),$("tile-status")).catch(()=>{$("tile-status").textContent="Fondos no disponibles.";});
}

function localize(feature,row) {
  map.closePopup();
  selectedShape?.remove();
  selectedShape=L.geoJSON(feature,{pane:"poi",style:{color:"#0656ed",weight:6,fillOpacity:.2},
    pointToLayer:(f,ll)=>L.marker(ll,{pane:"poi",icon:L.divIcon({className:"map-pin selected",
      html:icon(f.properties||{},row.modulo),iconSize:[34,34],iconAnchor:[17,17]})}),
    onEachFeature:(f,g)=>g.bindPopup(()=>popup(f.properties||{},row))}).addTo(map);
  const bounds=selectedShape.getBounds();
  if(bounds.isValid())map.fitBounds(bounds,{maxZoom:feature.geometry.type==="Point"?17:16,padding:[58,96],animate:false});
  selectedShape.getLayers()[0]?.openPopup();
}

function moduleCard(section) {
  const epoch=++moduleEpoch, target=$("module-content");
  map.closePopup();
  sectionActive=section;selectedShape?.remove();selectedShape=null;selectedItem=null;
  for(const button of $("modules").querySelectorAll("button"))
    button.setAttribute("aria-pressed",String(button.dataset.module===section));
  for(const state of registry.values()){
    if(state.row.modulo && state.row.modulo!==section && state.input.checked){
      state.input.checked=false;toggle(state);
    }
  }
  $("profile").hidden=!(section==="topografia" && chartAvailable);
  target.replaceChildren(make("h2",groups[section]||"Explorar inmueble"));
  if(section==="propiedad"){
    const {ficha,data}=pack;
    const desc=ficha.descripcion || (data.modo==="revision_local"?"Explora el predio y su entorno en el mapa.":"Explora el entorno en el mapa.");
    target.append(make("p",desc));
    if(Number.isFinite(ficha.area_m2))target.append(make("strong",number(ficha.area_m2,2)+" m²"));
    if(ficha.origen_area)target.append(make("small",ficha.origen_area));
    if(Number.isFinite(ficha.precio))target.append(make("strong",[ficha.moneda,number(ficha.precio,2)].filter(Boolean).join(" ")));
    return;
  }
  if(section==="topografia"){
    target.append(make("p",chartAvailable?"Dibuja un perfil y explora la pendiente del terreno.":"El perfil no está disponible en este expediente."));
    return;
  }
  target.append(make("p","Cargando elementos…"));
  const rows=[...registry.values()].filter(s=>s.row.modulo===section && s.row.archivo.endsWith(".geojson"));
  Promise.allSettled(rows.map(s=>pack.get(s.row.archivo).then(fc=>fc.features.map(feature=>({feature,row:s.row})))))
    .then(results=>{
      if(epoch!==moduleEpoch)return;
      const entries=results.flatMap(r=>r.status==="fulfilled"?r.value:[]);
      const unique=new Map(entries.filter(e=>e.feature.geometry).map(e=>{
        const p=e.feature.properties||{};
        return [p.id||p.poi_id||JSON.stringify(e.feature.geometry),e];
      }));
      target.replaceChildren(make("h2",groups[section]));
      if(!unique.size){target.append(make("p","No hay elementos disponibles."));return;}
      const category=e=>e.feature.properties?.nivel_conectividad||e.feature.properties?.categoria||e.row.nombre;
      const items=[...unique.values()], cats=[...new Set(items.map(category))];
      const filter=make("select");filter.setAttribute("aria-label","Categoría");filter.append(new Option("Todas las categorías",""));
      const names={gasolineras:"Gasolineras",supermercados:"Supermercados",educacion:"Educación",salud:"Salud",farmacias:"Farmacias",turismo:"Turismo"};
      for(const cat of cats)filter.append(new Option(conex[cat]||names[cat]||cat,cat));
      if(cats.length>1)target.append(filter);
      const list=make("div");list.className="element-list";target.append(list);
      let limit=12;
      function fill(){
        list.replaceChildren();
        const subset=items.filter(e=>!filter.value||category(e)===filter.value);
        for(const {feature,row} of subset.slice(0,limit)){
          const p=feature.properties||{}, button=make("button"), symbol=make("span"), copy=make("span");
          button.className="element-card";button.type="button";button.setAttribute("aria-pressed","false");
          symbol.className="element-icon";symbol.innerHTML=icon(p,section);
          copy.append(make("strong",p.nombre||row.nombre),make("small",
            [conex[p.nivel_conectividad]||names[p.categoria]||p.categoria||row.nombre,Number.isFinite(p.distancia_m)?number(p.distancia_m)+" m lineales":null,
              Number.isFinite(p.duracion_s)?number(p.duracion_s/60)+" min estimados":null].filter(Boolean).join(" · ")));
          button.append(symbol,copy);
          button.onclick=()=>{selectedItem?.setAttribute("aria-pressed","false");selectedItem=button;
            button.setAttribute("aria-pressed","true");localize(feature,row);};
          list.append(button);
        }
        if(subset.length>limit){
          const more=make("button","Ver más");more.className="outline";more.onclick=()=>{limit+=12;fill();};list.append(more);
        }
      }
      filter.onchange=()=>{limit=12;fill();};fill();
    });
}

function info() {
  const {data,ficha,url}=pack;
  $("property-info").replaceChildren();
  const list=make("dl");
  const commercial=[["Ubicación",ficha.ubicacion_comercial],["Descripción",ficha.descripcion],
    ["Superficie",Number.isFinite(ficha.area_m2)?number(ficha.area_m2,2)+" m²":null],
    ["Referencia de superficie",ficha.origen_area],
    ["Precio",Number.isFinite(ficha.precio)?[ficha.moneda,number(ficha.precio,2)].filter(Boolean).join(" "):null],
    ["Contacto autorizado",ficha.contacto_autorizado],["Agencia",ficha.agencia]];
  for(const [label,value] of commercial) if(typeof value==="string" && value){
    const row=make("div");row.append(make("dt",label),make("dd",value));list.append(row);
  }
  $("property-info").append(list);
  for (const item of data.multimedia) {
    if(!["fotografia","panoramica","video"].includes(item.tipo)) continue;
    const tile=make("figure");
    if(item.tipo==="video"){
      const btn=make("button","Reproducir "+(item.nombre||"video")); btn.className="outline";
      btn.onclick=()=>{const video=make("video");video.controls=true;video.src=url(item.archivo);
        btn.replaceWith(video);video.play().catch(()=>{});};tile.append(btn);
    } else {
      const img=make("img");img.src=url(item.archivo);img.alt=item.nombre||"Fotografía";img.loading="lazy";tile.append(img);
    }
    tile.append(make("figcaption",item.atribucion));
    $("media").append(tile);
  }
}

function sources() {
  const {data,url}=pack;
  for(const source of Object.values(data.fuentes)){
    const item=make("li", [source.atribucion||source.nombre,source.licencia,source.fecha].filter(Boolean).join(" · "));
    if (typeof source.url==="string" && source.url.startsWith("https://")) {
      item.append(" ",Object.assign(make("a","Condiciones"),{href:source.url,rel:"noopener"}));
    }
    for (const path of source.datos||[]) item.append(" ",Object.assign(make("a","GeoJSON"),{href:url(path)}));
    $("sources").append(item);
  }
  for(const note of data.avisos)$("notices").append(make("li",note));
  const states={disponible:"Disponible según el inventario",no_disponible:"Sin producto",insuficiente:"Resolución insuficiente",
    adecuada_general:"Representatividad general",limitada:"Representatividad limitada"};
  for(const [name,value] of Object.entries(data.modulos)){
    if(groups[name]) $("availability").append(make("li",`${groups[name]} · ${states[value.estado] || String(value.estado).replaceAll("_"," ")}`));
  }
}

async function startModel(){
  if (busy || model) return;
  busy=true;
  try {
    $("modelStatus").hidden=false;
    $("modelStatus").textContent="Cargando modelo 3D…";
    const {createViewer}=await import("./viewer3d.js");
    const resource=pack.data.multimedia.find(m=>m.tipo==="modelo_3d");
    model=await createViewer($("viewer3d"),$("modelStatus"),pack.url(resource.archivo));
    $("resetCamera").disabled=false;
    $("resetCamera").onclick=()=>model.reset();
    document.querySelectorAll("[data-camera]").forEach(b=>{b.disabled=false;b.onclick=()=>model.action(b.dataset.camera);});
    model.setVisible(shown==="3d");
  } catch {
    $("modelStatus").textContent="No se pudo abrir el modelo en este dispositivo. ";
    const retry=make("button","Reintentar");retry.onclick=startModel;$("modelStatus").append(retry);
  } finally {busy=false;}
}

function activate(view,write=true) {
  if (view==="3d" && $("btn3D").hidden) view="mapa";
  shown=view;
  if(write) writeNavigation(view,null);
  for(const [name,[button,panel]] of Object.entries(views)){
    $(panel).hidden=name!==view;
    $(button).setAttribute("aria-pressed",String(name===view));
  }
  model?.setVisible(view==="3d");
  if(view==="3d")startModel();
  $("property-panel").classList.toggle("other-view",view!=="mapa");
  if(view==="mapa")requestAnimationFrame(()=>map?.invalidateSize({pan:false}));
  if(view==="informacion" && !$("property-info").childElementCount)info();
}

try {
  const state=await catalogo();
  for(const [id,entry] of Object.entries(state.catalog.propiedades)) $("property-switch").add(new Option(entry.titulo,id));
  $("property-switch").value=state.key;
  $("property-switch").onchange=()=>{
    const next=new URL(location.href);
    next.searchParams.set("inmueble",$("property-switch").value);
    next.searchParams.delete("vista");
    location.assign(next);
  };
  pack=await cargar(state);
  const {data,ficha}=pack;
  $("title").textContent=ficha.titulo || data.identidad?.titulo || state.catalog.propiedades[state.key].titulo;
  $("location").textContent=ficha.ubicacion_comercial || data.identidad?.canton || "";
  $("local-badge").hidden=data.modo!=="revision_local";
  $("btn3D").hidden=!data.multimedia.some(m=>m.tipo==="modelo_3d");
  if(pack.issue||state.unknown) $("layer-status").textContent=pack.issue || "Se abrió el inmueble predeterminado.";
  sources();
  await cartografia(data);
  if(data.configuracion?.topografia) {
    try {
      const rep=await pack.get(data.configuracion.topografia);
      if (rep.publicar_detalle===true && (data.modo==="revision_local" || data.topografia?.dem_autorizado===true)) {
        const {prepararPerfil}=await import("./perfil.js");
        prepararPerfil(map,pack,registrar);
        chartAvailable=true;
      } else $("layer-status").textContent="Perfil no disponible para la representatividad de este predio.";
    } catch { $("layer-status").textContent="No se pudo abrir la configuración topográfica."; }
  }
  const labels={propiedad:"Propiedad",topografia:"Topografía",servicios:"Servicios",transporte:"Transporte",hidrografia:"Agua"};
  const enabled=new Set(["propiedad",...data.capas.map(c=>c.modulo),...(data.configuracion?.topografia?["topografia"]:[])]);
  for(const [name,label] of Object.entries(labels)){
    if(!enabled.has(name))continue;
    const button=make("button",label);button.dataset.module=name;
    button.onclick=()=>{activate("mapa");moduleCard(name);};$("modules").append(button);
  }
  moduleCard("propiedad");
  $("collapse-panel").onclick=()=>{
    const collapsed=document.body.classList.toggle("minimized");
    $("collapse-panel").textContent=collapsed?"Mostrar panel":"Ocultar panel";
    $("collapse-panel").setAttribute("aria-expanded",String(!collapsed));
    requestAnimationFrame(()=>map.invalidateSize({pan:false}));
  };
  $("fullscreen").onclick=async()=>{
    try{
      if(document.fullscreenElement) await document.exitFullscreen();
      else await $("vistaMapa").requestFullscreen();
      map.invalidateSize({pan:false});
    }catch{$("tile-status").textContent="Pantalla completa no disponible en este dispositivo.";}
  };
  for(const [name,[button]] of Object.entries(views)) $(button).onclick=()=>activate(name);
  window.addEventListener("popstate",()=>activate(readNavigation().view,false));
  activate(readNavigation().view,false);
  $("shareView").onclick=async()=>{
    try {await navigator.clipboard.writeText(location.href);$("shareStatus").textContent="Enlace copiado.";}
    catch {$("shareStatus").textContent="Puedes copiar el enlace de la barra de direcciones.";}
    setTimeout(()=>$("shareStatus").textContent="",3000);
  };
} catch (error) {message(`No se pudo abrir la propiedad. ${error.message}`);}

// Runs in the existing territorial module so the V3 shell can switch the orthophoto layer.
let territoryMode = new URLSearchParams(location.search).get("modo");
const territoryCameras = new Map();
let territoryModeInitialized = false;
let orthoSwitch;
const orthophotos = () => [...registry.values()].filter(state => state.row.tipo === "ortofoto");
function showOrthophoto(show) {
  orthophotos().forEach((state, index) => {
    state.input.checked = show && index === 0;
    toggle(state);
  });
  if (orthoSwitch) orthoSwitch.input.checked = show;
  $("opacity-panel").hidden = !show || !orthophotos().length;
}
function setTerritoryMode(mode) {
  const previous = territoryMode;
  const changed = mode !== previous || !territoryModeInitialized;
  if (territoryModeInitialized && changed) territoryCameras.set(previous,[map.getCenter(),map.getZoom()]);
  territoryModeInitialized = true;
  territoryMode = mode;
  if (changed) showOrthophoto(mode === "ortofoto");
  if (changed) {
    const camera = territoryCameras.get(mode);
    const ortho = orthophotos()[0]?.row;
    if (camera) map.setView(...camera, {animate:false});
    else if (mode === "ortofoto" && ortho) map.fitBounds(orthoBounds(ortho),
      {padding:[28,36],maxZoom:ortho.zoom_max ?? 20,animate:false});
    else if (previous === "ortofoto" && ortho) map.setView(L.latLngBounds(orthoBounds(ortho)).getCenter(),13,{animate:false});
    map.fire("aterum-mode");
  }
  requestAnimationFrame(() => map?.invalidateSize({animate:false}));
}

if (territoryMode && map) {
  const host = $("base-options");
  const additions = layerPanel(host).querySelector(".overlay-list .layer-choices");
  if (orthophotos().length) {
    orthoSwitch = layerSwitch(host,"Ortofotografía",false,showOrthophoto);
    additions.append($("opacity-panel"));
    orthophotos().forEach(state => state.input.closest("label").hidden = true);
  }
  const ortho = [...registry.values()].find(state => state.row.formato === "xyz");
  if (ortho) {
    const fitOrtho = () => map.fitBounds(orthoBounds(ortho.row), {
      padding: [30, 38], maxZoom: ortho.row.zoom_max, animate: false
    });
    $("fit").onclick = fitOrtho;
    $("opacity-panel").querySelector("button").onclick = fitOrtho;
  }
  window.setTerritoryMode = setTerritoryMode;
  window.aterumTerritory = toolsForMap(map, pack, host);
  roadLayer(map,host,$("tile-status"));
  if ([...registry.values()].some(state => state.row.tipo !== "ortofoto")) additions.append($("layer-panel"));
  else $("layer-panel").hidden = true;
  window.setTerritoryAdvanced = enabled => {
    document.body.classList.toggle("v31-basic", !enabled);
    document.body.classList.remove("minimized");
    $("collapse-panel").textContent = "Ocultar panel";
    $("collapse-panel").setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => map.invalidateSize({animate: false}));
  };
  window.setTerritoryAdvanced(false);
  setTerritoryMode(territoryMode);
  const references = pack.data.territorio_v32 || [];
  if (references.length) {
    const requested = new URLSearchParams(location.search).get("predio");
    window.aterumTerritory.boundaries(references,references.find(p => p.id === requested)?.id || references[0].id);
  }
  window.aterumTerritory.mode(territoryMode);
  if (window !== parent) parent.postMessage({type: "aterum-territory-ready"}, location.origin);
}
