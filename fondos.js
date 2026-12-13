const osm = '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · ODbL';
const context = new URL("./config/contexto-osm.geojson", import.meta.url);
let contextRequest;

export function layerPanel(host) {
  if (host.querySelector(".layer-control")) return host.querySelector(".layer-control");
  const panel = document.createElement("details");
  panel.className = "layer-control";
  const summary = document.createElement("summary");
  summary.setAttribute("aria-label", "Mapas base y capas");
  summary.title = "Mapas base y capas";
  const icon = document.createElement("span");
  icon.className = "layer-icon";
  icon.setAttribute("aria-hidden","true");
  summary.append(icon);
  const box = document.createElement("div");
  box.className = "layer-box";
  for (const [className, title] of [["base-list", "Mapas base"], ["overlay-list", "Capas adicionales"]]) {
    const section = document.createElement("section");
    section.className = className;
    const heading = document.createElement("strong");
    heading.textContent = title;
    const controls = document.createElement("div");
    controls.className = "layer-choices";
    section.append(heading, controls);
    box.append(section);
  }
  panel.append(summary, box);
  host.append(panel);
  return panel;
}

export function layerSwitch(host, title, initial, update) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = initial;
  input.onchange = () => update(input.checked, input);
  label.append(input, document.createTextNode(title));
  layerPanel(host).querySelector(".overlay-list .layer-choices").append(label);
  return {label,input};
}

async function vector(mode) {
  contextRequest ??= fetch(context).then(response => {
    if (!response.ok) throw Error();
    return response.json();
  }).catch(error => {contextRequest = null; throw error;});
  const data = await contextRequest;
  const dark = mode === "oscuro" || mode === "hibrido";
  const roads = mode === "red";
  return L.geoJSON(data, {
    pane: roads ? "tematico" : "contexto", interactive:false, attribution:osm,
    filter: f => !roads || f.geometry.type !== "Point",
    style: f => {
      const major = ["primary","trunk","motorway","secondary"].includes(f.properties.tipo);
      return {color: dark ? (major ? "#e9d39b" : "#c0cbc4") : (major ? "#a16f3d" : "#738683"),
        weight: major ? (roads ? 3 : 2.2) : (roads ? 1.8 : 1.1), opacity:mode === "hibrido" ? .67 : .87};
    },
    pointToLayer(f, ll) {
      const label = document.createElement("span");
      label.textContent = f.properties.nombre;
      return L.marker(ll, {interactive:false, pane:"contexto",
        icon:L.divIcon({className:`place-label${dark ? " light-label" : ""}`,html:label,iconSize:null})});
    }
  });
}

export function roadLayer(map, host, status) {
  let layer, request;
  return layerSwitch(host, "Red vial", false, async (show, input) => {
    if (!show) return layer?.remove();
    try {
      request ??= vector("red");
      layer = await request;
      if (input.checked) layer.addTo(map);
    } catch {
      request = null;
      input.checked = false;
      status.textContent = "No se pudo cargar la red vial.";
    }
  });
}

export async function fondos(map, host, status) {
  const panel = layerPanel(host);
  const options = panel.querySelector(".base-list .layer-choices");
  const response = await fetch(new URL("./config/basemaps.json", import.meta.url));
  if (!response.ok) throw Error("Configuración de fondos no disponible.");
  const config = await response.json();
  const list = config.fondos.filter(item => item.estado === "disponible");
  const buttons = new Map();
  let active, pending, group, imagery, generation=0;

  function raster(item) {
    const settings = {maxZoom:24,maxNativeZoom:item.maxNativeZoom,minNativeZoom:item.minNativeZoom,
      noWrap:true,attribution:osm};
    const tiles = item.wms ? L.tileLayer.wms(item.url,{...settings,layers:item.wms,format:"image/png",
      attribution:'<a href="https://www.snitcr.go.cr/snit_condiciones">Ortofotos IGN · Registro Nacional 2014–2017</a>'})
      : L.tileLayer(item.url,settings);
    let timer;
    const warning=()=>{
      if (map.hasLayer(tiles)) status.textContent="Imágenes incompletas. Pulsa el fondo activo para reintentar o elige otro.";
    };
    tiles.on("loading",()=>{clearTimeout(timer); timer=setTimeout(warning,15000);});
    tiles.on("tileerror",warning);
    tiles.on("load remove",()=>clearTimeout(timer));
    return tiles;
  }

  async function select(item) {
    if (!item || pending===item.id) return;
    const token=++generation;
    pending=item.id;
    status.textContent="";
    const next=L.layerGroup();
    try {
      if (item.tipo==="vector" || item.tipo==="hibrido") {
        const refs=item.regional ? await (await import("./cartografia-local.js")).regional(map,item.id,osm,status)
          : await vector(item.id);
        next.addLayer(refs);
      }
      if (token!==generation) return;
      if (item.tipo!=="vector") {
        if (!imagery) imagery=raster(item);
        if (active===item.id && map.hasLayer(imagery)) imagery.redraw();
        else if (!map.hasLayer(imagery)) imagery.addTo(map);
      } else imagery?.remove();
      group?.remove();
      group=next.addTo(map);
      active=item.id;
      map.getContainer().dataset.fondo=active;
      for (const [id,button] of buttons) button.setAttribute("aria-pressed",String(id===active));
    } catch {
      if (token!==generation) return;
      next.remove();
      status.textContent="No se pudo cargar el fondo solicitado. Vuelve a seleccionarlo para reintentar.";
    } finally {
      if (token===generation) pending=null;
    }
  }

  for (const item of list) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.base = item.id;
    button.title = item.proveedor;
    const preview = document.createElement("span");
    preview.className = `base-preview preview-${item.id}`;
    if (item.miniatura) {
      const image = document.createElement("img");
      image.alt = "";
      image.loading = "lazy";
      image.src = new URL(item.miniatura, import.meta.url).href;
      preview.append(image);
    }
    button.append(preview, document.createTextNode(item.nombre));
    button.onclick = () => select(item);
    buttons.set(item.id, button);
    options.append(button);
  }
  await select(list.find(item => item.id === config.predeterminado) || list[0]);
}
