import {node, link, reducedMotion} from "./common.js";
import {categoryName, distanceText, inventory, placeName, readTerritory} from "./poi.js";
import {layerPanel, layerSwitch} from "./fondos.js";
import {parcelStyle} from "./predios.js";

export function toolsForMap(map, pack, host) {
  const marks = L.layerGroup().addTo(map);
  const parcels = L.layerGroup().addTo(map);
  const features = L.layerGroup();
  const cameras = L.layerGroup();
  features.addLayer(cameras);
  const tourSwitch=layerSwitch(host,"Recorrido 360°",true,show=>{
    map.closePopup();
    if (show) features.addLayer(cameras);
    else features.removeLayer(cameras);
  });
  tourSwitch.label.hidden=true;
  let visible = [], stops = [], stopSource, stopEpoch = 0, referenceEpoch = 0, measurement;
  const popup = item => {
    const card = node("section", null, "poi-popup");
    card.append(node("strong", placeName(item)), node("p", categoryName(item.categoria)),
      node("p", `${distanceText(item.distancia_m)} de distancia geométrica`));
    if (item.horario_registrado) card.append(node("p", item.horario_registrado));
    for (const [label, url] of [["Objeto OSM",item.url_fuente], ["Sitio registrado",item.sitio_web]]) {
      if (typeof url === "string" && /^https?:\/\//i.test(url)) {
        const anchor = link(label, url);
        anchor.target = "_blank"; anchor.rel = "noopener noreferrer";
        card.append(anchor, node("br"));
      }
    }
    return card;
  };
  function focus(item) {
    map.setView(item.ll, Math.max(15, Math.min(17, map.getZoom())), {animate: false});
    L.popup({maxHeight: 190}).setLatLng(item.ll).setContent(popup(item)).openOn(map);
  }
  function draw() {
    const cells = new Map();
    const zoom = map.getZoom();
    const items = new Map((poi.input.checked ? visible : []).map(item => [item.id,item]));
    if (transit.input.checked) for (const item of stops) items.set(item.id,item);
    for (const item of items.values()) {
      const {x,y} = map.project(item.ll, zoom);
      const key = `${Math.floor(x/52)}:${Math.floor(y/52)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(item);
    }
    marks.clearLayers();
    for (const cell of cells.values()) {
      const first = cell[0];
      const count = cell.length;
      const icon = L.divIcon({className: count > 1 ? "poi-cluster" : "poi-marker",
        html: node("span", count > 1 ? count : first.simbolo), iconSize:[30,30], iconAnchor:[15,15]});
      const marker = L.marker(first.ll, {icon, pane:"poi", title:count > 1 ? `${count} registros OSM` : placeName(first)});
      if (count === 1) marker.bindPopup(() => popup(first), {maxHeight:190});
      else marker.on("click", () => {
        const bounds = L.latLngBounds(cell.map(item => item.ll));
        if (zoom < 20 && !bounds.getSouthWest().equals(bounds.getNorthEast())) {
          map.fitBounds(bounds, {maxZoom: Math.min(20, zoom+3), padding:[40,50], animate:!reducedMotion.matches});
        } else {
          const list = node("div", null, "poi-cluster-list");
          for (const item of cell) {
            const entry = node("button", placeName(item), "outline");
            entry.onclick = () => focus(item);
            list.append(entry);
          }
          L.popup({maxHeight:200}).setLatLng(first.ll).setContent(list).openOn(map);
        }
      });
      marks.addLayer(marker);
    }
  }
  map.on("zoomend", draw);
  const panel = node("details", null, "map-toolbox");
  panel.hidden = true;
  const summary = node("summary", "Herramientas de ortofoto");
  const inner = node("div", null, "map-toolbox-options");
  const measured = node("div");
  const additions = layerPanel(host).querySelector(".overlay-list .layer-choices");
  const legend = node("div",null,"parcel-legend");
  legend.hidden = true;
  legend.append(node("span","Predio seleccionado","parcel-key selected"),
    node("span","Otros predios","parcel-key"));
  map.getContainer().parentElement.append(legend);
  const chooserLabel = node("label","Predio seleccionado");
  const chooser = node("select");
  chooser.setAttribute("aria-label","Predio seleccionado");
  chooserLabel.append(chooser);
  chooserLabel.hidden = true;
  chooser.onchange = () => parent.postMessage({type:"aterum-select-parcel",id:chooser.value},location.origin);
  const perimeter = layerSwitch(host,"Límites prediales",true,(shown) => {
    if (shown) parcels.addTo(map);
    else parcels.remove();
    legend.hidden = !shown || chooser.options.length < 2;
  });
  perimeter.label.hidden = true;
  const poi = layerSwitch(host,"Puntos de interés",true,() => {map.closePopup();draw();});
  poi.label.hidden = !pack.data.territorio_v32?.length;
  const transit = layerSwitch(host,"Paradas de transporte público",false,refreshStops);
  transit.label.hidden = poi.label.hidden;
  const transitStatus = node("p",null,"perimeter-status");
  transitStatus.setAttribute("role","status");
  async function refreshStops() {
    const request = ++stopEpoch;
    stops = [];
    transitStatus.textContent = "";
    draw();
    if (!transit.input.checked || !stopSource) return;
    try {
      const data = await inventory(stopSource);
      if (request !== stopEpoch) return;
      stops = data.items.filter(item => item.tipos.includes("paradas_autobus") || item.tipos.includes("terminales"));
      if (!stops.length) transitStatus.textContent = "El inventario no registra paradas para este predio.";
      draw();
    } catch {
      if (request !== stopEpoch) return;
      transit.input.checked = false;
      transitStatus.textContent = "No se pudieron consultar las paradas.";
    }
  }
  const perimeterStatus = node("p",null,"perimeter-status");
  perimeterStatus.setAttribute("role","status");
  additions.append(chooserLabel,perimeterStatus,transitStatus);
  inner.append(measured);
  panel.append(summary, inner);
  map.getContainer().parentElement.append(panel);
  const featureData = Array.isArray(pack.ficha.puntos_ortofoto) ? pack.ficha.puntos_ortofoto : [];
  const box = pack.data.multimedia.find(item => item.tipo === "ortofoto")?.limites_wgs84;
  if (box?.length === 4) for (const p of featureData) {
    if (!Array.isArray(p.coordenadas) || p.coordenadas.length !== 2 || !p.coordenadas.every(Number.isFinite) || !p.titulo) continue;
    const [lng, lat] = p.coordenadas;
    if (lng < box[0] || lng > box[2] || lat < box[1] || lat > box[3]) continue;
    const description = node("div");
    description.append(node("strong", p.titulo), node("p", p.descripcion));
    if (p.imagen) {
      try {
        const img = node("img");
        img.src = pack.url(p.imagen); img.alt = p.titulo; img.loading = "lazy";
        description.append(img);
      } catch { /* An invalid optional image leaves the point available. */ }
    }
    features.addLayer(L.circleMarker([lat,lng], {radius:7,color:"#16221c",fillColor:"#f5f1d9",fillOpacity:1,pane:"poi"})
      .bindPopup(description));
  }
  let measurementMode;
  let enabled = false;
  const startTools = async mode => {
    if (mode !== "ortofoto") return;
    if (!measurementMode) measurementMode = import("./medir.js").then(({measurements}) => {
      measurement = measurements(map, measured);
      measurement.visible(enabled);
    }).catch(() => {measurementMode = null; measured.textContent = "La medición no está disponible.";});
    await measurementMode;
  };
  panel.addEventListener("toggle", () => {if (panel.open && enabled) startTools("ortofoto");});

  return {
    focus,
    cameras({base,scenes},selected,sight,open) {
      cameras.clearLayers();
      tourSwitch.label.hidden=!enabled || !scenes.some(s=>s.ll);
      const bounds = box && L.latLngBounds([[box[1],box[0]],[box[3],box[2]]]);
      for (const item of scenes) {
        if (!bounds || item.ll?.length !== 2 || !item.ll.every(Number.isFinite) || !bounds.contains(item.ll)) continue;
        const current = item.indice === selected;
        const card = node("section",null,"tour-popup");
        const img = node("img");
        img.loading = "lazy";
        img.alt = "";
        img.src = base+item.indice+"/mini.webp";
        const action = node("button","Explorar vista 360°");
        action.onclick = () => {map.closePopup();open(item.indice);};
        const note = Number.isFinite(item.relativa) ?
          "Proyección en tierra · Vuelo a "+item.relativa.toFixed(1).replace(".",",")+" m sobre el despegue" : item.tipo;
        card.append(img,node("strong",item.nombre),node("small",note),action);
        const icon = L.divIcon({className:"tour-pin"+(current ? " current" : ""),iconSize:[52,28],
          html:'<svg width="17" height="16" viewBox="0 0 20 18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 5h4l1-3h6l1 3h4v11H2Z"/><circle cx="10" cy="10" r="3"/></svg>360°'});
        const marker = L.marker(item.ll,{icon,title:item.nombre+" · 360°",zIndexOffset:current ? 20 : 0});
        marker.on("click",()=>{
          const pt = map.latLngToContainerPoint(item.ll);
          const size = map.getSize();
          const popup = L.popup({autoPan:false,className:"camera-card",minWidth:166,maxWidth:175})
            .setLatLng(item.ll).setContent(card).openOn(map);
          const el = popup.getElement();
          const margin = el.offsetWidth/2+6;
          const dx = Math.max(margin,Math.min(pt.x,size.x-margin))-pt.x;
          const top = map.getContainer().getBoundingClientRect().top;
          const dy = Math.max(0,top+100-el.getBoundingClientRect().top)-14;
          popup.options.offset = L.point(dx,dy);
          popup.update();
        });
        cameras.addLayer(marker);
        if (current && Number.isFinite(sight?.rumbo) && Number.isFinite(sight.amplitud)) {
          const points = [item.ll];
          for (let i=0;i<=24;i++) {
            const a = (sight.rumbo+(i/24-.5)*sight.amplitud)*Math.PI/180;
            points.push([item.ll[0]+Math.cos(a)*10/111320,item.ll[1]+Math.sin(a)*10/(111320*Math.cos(item.ll[0]*Math.PI/180))]);
          }
          cameras.addLayer(L.polygon(points,{color:"#f4d77a",weight:1,fillOpacity:.29,interactive:false,pane:"rotulos",className:"tour-cone"}));
          card.insertBefore(node("small","Campo visual aproximado"),action);
        }
      }
    },
    markers(items) {
      visible = items;
      map.closePopup();
      draw();
    },
    frameResults() {
      if (!visible.length) return;
      map.closePopup().fitBounds(L.latLngBounds(visible.map(item => item.ll)),{
        maxZoom:17, padding:[32,44], animate:!reducedMotion.matches
      });
    },
    async boundaries(entries, selected, recenter = false) {
      const newSource = entries.find(entry => entry.id === selected)?.poi;
      if (stopSource !== newSource) {
        stopSource = newSource;
        refreshStops();
      }
      const request = ++referenceEpoch;
      try {
        const data = await Promise.all(entries.map(entry => readTerritory(entry.perimetro)));
        if (request !== referenceEpoch) return;
        parcels.clearLayers();
        data.forEach((feature, index) => {
          const current = entries[index].id === selected;
          const outline = L.geoJSON(feature, {pane:current ? "predio" : "prediosContexto",
            interactive:false, className:"parcel-reference",style:parcelStyle(current)});
          parcels.addLayer(outline);
          if (current && recenter && outline.getBounds().isValid())
            map.setView(outline.getBounds().getCenter(), 13, {animate:false});
        });
        perimeter.label.hidden = !data.length;
        chooser.replaceChildren(...entries.map(entry => new Option(entry.nombre,entry.id)));
        chooser.value = selected;
        chooserLabel.hidden = entries.length < 2;
        legend.hidden = entries.length < 2 || !perimeter.input.checked;
        perimeterStatus.textContent = "";
      } catch {
        if (request === referenceEpoch) {
          perimeterStatus.textContent = "No se pudo abrir el perímetro de referencia.";
        }
      }
    },
    mode(mode) {
      enabled = mode === "ortofoto";
      panel.hidden = !enabled;
      tourSwitch.label.hidden=!enabled || !cameras.getLayers().length;
      if (enabled) {
        features.addTo(map);
        measurement?.visible(true);
        if (panel.open) startTools(mode);
      } else {
        features.remove();
        measurement?.visible(false);
      }
    },
    transport() {
      document.querySelector('[data-module="transporte"]')?.click();
    }
  };
}
