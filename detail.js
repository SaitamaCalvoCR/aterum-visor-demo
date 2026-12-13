import { $, area, catalog, image, link, modes, node, price, resources, variants } from "./common.js";
import { catalogo, cargar } from "./paquetes.js";
import { environmentPanel } from "./entorno.js";

const params = new URLSearchParams(location.search);
const stage = $("stage");
const status = $("stage-status");
const terrainModes = new Set(["ortofoto", "entorno", "accesibilidad", "territorio"]);
const modeLabels = {...modes, accesibilidad:"Accesibilidad", territorio:"Territorio"};
let property, mapFrame, modelFrame, gallery, shown, environment, parcel, available, connectedMap, advanced = false;

let tour, tourData, tourLoading;
let selectedScene = Number(params.get("escena") || 0);
let sight;
function tourConfig() {
  const base = "./recorridos/" + encodeURIComponent(property.id) + "/";
  return tourData ??= fetch(base + "tour.json").then(r => r.json()).then(scenes => ({base,scenes}))
    .catch(error => { tourData = null; throw error; });
}

function updateScene(index, cone) {
  selectedScene = index;
  sight = cone;
  const url = new URL(location.href);
  url.searchParams.set("escena",index);
  history.replaceState(null,"",url);
}

async function openTour() {
  status.textContent = "Abriendo recorrido…";
  try {
    const config = await tourConfig();
    if (shown !== "360") return;
    tourLoading ??= import("./tour.js").then(m => m.createTour(stage, config, updateScene, () => activate("ortofoto")));
    tour = await tourLoading;
    tour.hidden = shown !== "360";
    if (!tour.hidden) {
      status.textContent = "";
      tour.showScene(selectedScene);
    }
  } catch {
    tourLoading = null;
    if (shown === "360") status.textContent = "No se pudo abrir la vista 360°. Comprueba WebGL y pulsa Recorrido 360° para reintentar.";
  }
}

const back = new URLSearchParams(params.get("regreso") || "");
if (Object.hasOwn(variants, back.get("diseno"))) $("back").href = `./?${back}`;

function info() {
  const panel = $("property-info-panel");
  panel.hidden = false;
  panel.open = matchMedia("(min-width: 861px)").matches;
  const content = $("property-details");
  if (property.miniatura) content.append(image(property, true));
  if (property.descripcion) content.append(node("p", property.descripcion));
  const facts = node("dl");
  for (const [label, value] of [["Tipo", property.tipo], ["Superficie", area(property)],
    ["Referencia de superficie", property.origenArea], ["Precio", price(property)]]) {
    if (!value) continue;
    const row = node("div");
    row.append(node("dt", label), node("dd", value));
    facts.append(row);
  }
  if (facts.childElementCount) content.append(facts);
  if (property.modos.length) content.append(node("h2", "Recursos disponibles"), resources(property));
  const contacts = (property.contactos || []).filter(action =>
    typeof action.etiqueta === "string" && /^(https:\/\/|mailto:|tel:)/i.test(action.url));
  if (contacts.length) content.append(node("h2", "Contacto"),
    ...contacts.map(action => link(action.etiqueta, action.url, "button primary")));
}

function frame(page, mode, title) {
  const view = node("iframe");
  view.title = title;
  view.allowFullscreen = true;
  const query = new URLSearchParams({inmueble: property.id, modo: mode});
  if (parcel) query.set("predio",parcel);
  view.src = `${page}?${query}`;
  return view;
}

async function loadGallery() {
  status.textContent = "Cargando galería…";
  const pack = await cargar(await catalogo());
  const figures = pack.data.multimedia.filter(item => ["fotografia", "panoramica", "video"].includes(item.tipo));
  const section = node("div", null, "detail-gallery");
  for (const item of figures) {
    const figure = node("figure");
    const video = item.tipo === "video";
    const media = node(video ? "video" : "img");
    if (video) {
      media.controls = true;
      media.preload = "none";
    } else {
      media.alt = item.nombre || "Fotografía del inmueble";
      media.loading = "lazy";
      media.decoding = "async";
    }
    media.addEventListener("error", () => media.replaceWith(node("p", "No se pudo cargar este recurso.")));
    media.src = pack.url(item.archivo);
    figure.append(media, node("figcaption", [item.nombre, item.atribucion].filter(Boolean).join(" · ")));
    section.append(figure);
  }
  section.hidden = shown !== "galeria";
  stage.append(section);
  return section;
}

function releaseModel() {
  modelFrame?.contentWindow?.releaseModel?.();
  modelFrame?.remove();
  modelFrame = null;
}

async function activate(mode, write = true) {
  if (!available.includes(mode)) return;
  if (shown === mode && !status.textContent) return;
  if (mode !== "3d") releaseModel();
  shown = mode;
  const terrain = terrainModes.has(mode);
  const localEnvironment = environment && (mode === "entorno" || mode === "accesibilidad");
  environment?.setMode(localEnvironment ? mode : null);
  $("property-info-panel").open = !localEnvironment && matchMedia("(min-width: 861px)").matches;
  $("advanced").hidden = !terrain;
  if (mapFrame) mapFrame.hidden = !terrain;
  if (gallery) gallery.hidden = true;
  if (tour) tour.hidden = mode !== "360";
  status.textContent = "";
  for (const button of $("mode-list").children) button.setAttribute("aria-pressed", String(button.value === mode));
  if (write) {
    const url = new URL(location.href);
    url.searchParams.set("modo", mode);
    history.replaceState(null, "", url);
  }
  if (terrain) {
    if (!mapFrame) {
      mapFrame = frame("territorio.html", mode === "ortofoto" ? mode : "entorno", "Mapa y exploración territorial");
      mapFrame.addEventListener("load", () => {
        if (terrainModes.has(shown)) syncTerritory();
      });
      stage.append(mapFrame);
    } else syncTerritory();
  } else if (mode === "360") {
    await openTour();
  } else if (mode === "3d") {
    modelFrame = frame("modelo.html", mode, "Exploración del modelo 3D");
    stage.append(modelFrame);
  } else {
    try {
      if (!gallery) {
        if (galleryPending) return;
        galleryPending = true;
        gallery = await loadGallery();
      }
      gallery.hidden = shown !== "galeria";
      if (shown === "galeria") status.textContent = "";
    } catch {
      if (shown === "galeria") status.textContent = "No se pudo abrir la galería. Selecciona Galería para reintentar.";
    } finally {
      galleryPending = false;
    }
  }
}
let galleryPending = false;

function syncTerritory() {
  const frame = mapFrame?.contentWindow;
  frame?.setTerritoryMode?.(shown === "ortofoto" ? shown : "entorno");
  const tech = advanced || shown === "territorio" || (shown === "accesibilidad" && !environment);
  frame?.setTerritoryAdvanced?.(tech);
  const tools = frame?.aterumTerritory;
  if (tools !== connectedMap) {
    connectedMap = tools;
    environment?.connect(tools);
  }
  tools?.mode(shown);
  if (tools && shown === "ortofoto" && available.includes("360")) {
    tourConfig().then(config => {
      if (shown !== "ortofoto") return;
      tools.cameras(config,selectedScene,sight,index => {
        selectedScene = index;
        activate("360");
      });
    }).catch(() => { status.textContent = "Cámaras 360° no disponibles."; });
  }
  if (shown === "accesibilidad" && !environment) tools?.transport();
  syncBoundaries();
}

function syncBoundaries(recenter = false) {
  const entries = property.entornos || [];
  const focused = shown === "entorno" || shown === "accesibilidad";
  connectedMap?.boundaries(entries, parcel, recenter && focused);
}

function selectParcel(id) {
  const references = property.entornos || [];
  if (!references.some(entry => entry.id === id) || parcel === id) return;
  parcel = id;
  const url = new URL(location.href);
  if (references.length > 1) url.searchParams.set("predio", id);
  history.replaceState(null,"",url);
  syncBoundaries(true);
}

$("advanced").onclick = () => {
  advanced = !advanced;
  $("advanced").setAttribute("aria-pressed", String(advanced));
  syncTerritory();
};

const fullscreen = $("viewer-fullscreen");
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    fullscreen.hidden = true;
  }
};

window.addEventListener("pagehide", releaseModel);
window.addEventListener("pageshow", event => {
  if (event.persisted && shown === "3d") {
    shown = null;
    activate("3d", false);
  }
});
window.addEventListener("message", event => {
  if (event.origin !== location.origin) return;
  if (event.source === mapFrame?.contentWindow && event.data?.type === "aterum-territory-ready") {
    if (terrainModes.has(shown)) syncTerritory();
  }
  if (event.source === mapFrame?.contentWindow && event.data?.type === "aterum-select-parcel") {
    selectParcel(event.data.id);
    environment?.selectParcel(event.data.id);
  }
  if (event.source === modelFrame?.contentWindow && event.data?.type === "aterum-model-fallback") {
    activate(property.modos.find(mode => mode !== "3d"));
  }
});

try {
  const data = await catalog();
  property = data.propiedades.find(item => item.id === params.get("inmueble"));
  if (!property) throw new Error("No se encontró esta propiedad en el catálogo.");
  document.title = `ATERUM Visor · ${property.nombre}`;
  $("property-title").textContent = property.nombre;
  $("property-location").textContent = property.ubicacion;
  $("property-state").textContent = property.estado;
  available = [...property.modos];
  const references = property.entornos || [];
  if (references.length || property.movilidad) available.push("accesibilidad");
  if (property.territorio) available.push("territorio");
  if (references.length) {
    parcel = references.find(p => p.id === params.get("predio"))?.id || references[0].id;
    environment = environmentPanel($("environment"), references, parcel, selectParcel);
  }
  for (const mode of available) {
    const button = node("button", modeLabels[mode], "button quiet");
    button.value = mode;
    button.onclick = () => activate(mode);
    $("mode-list").append(button);
  }
  info();
  if (property.modos.length) {
    const requested = params.get("modo");
    const initial = property.modos.find(mode => mode !== "3d") || property.modos[0];
    activate(available.includes(requested) ? requested : initial, false);
  } else status.textContent = "Esta ficha todavía no tiene recursos visuales.";
} catch (error) {
  status.textContent = error.message;
}
