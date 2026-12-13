import { $, catalog, image, node } from "./common.js";
import { catalogo, cargar } from "./paquetes.js";
import {modelExtras} from "./model-features.js";

const container = $("vista3D");
const message = $("model-message");
const cameraActions = document.querySelectorAll("[data-camera]");
let model, extras, loading = false, released = false, still;
const rotation = document.querySelector('[data-camera="orbit"]');
rotation.title = "Girar 30° · Mantén pulsado para rotación continua";
let held = false, holdTimer;
rotation.onpointerdown = event => {
  if (event.button !== 0 || rotation.disabled) return;
  rotation.setPointerCapture(event.pointerId);
  held = false;
  holdTimer = setTimeout(() => {
    held = true;
    extras?.stop();
    model?.action("auto");
  },500);
};
rotation.onpointerup = rotation.onpointercancel = () => clearTimeout(holdTimer);
rotation.oncontextmenu = event => event.preventDefault();
$("model-fullscreen").hidden = parent !== window;

window.releaseModel = () => {
  released = true;
  extras?.stop();
  if (model) {model.dispose(); model = null;}
  else container.querySelector("canvas")?.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
};
window.addEventListener("pagehide", window.releaseModel);

async function load() {
  if (loading || released) return;
  loading = true;
  message.hidden = false;
  message.textContent = "Cargando modelo 3D…";
  try {
    const state = await catalogo();
    if (state.unknown || !new URLSearchParams(location.search).has("inmueble")) throw new Error();
    const pack = await cargar(state);
    const property = (await catalog()).propiedades.find(item => item.id === state.key);
    if (property?.nombre) document.title = `ATERUM · ${property.nombre} · Modelo 3D`;
    if (!still) {
      if (property?.miniatura) {
        still = image(property, true, true);
        still.classList.add("model-still");
        container.prepend(still);
      }
    }
    const asset = pack.data.multimedia.find(item => item.tipo === "modelo_3d");
    if (!asset || released) throw new Error();
    const {createViewer} = await import("./viewer3d.js");
    if (released) return;
    const validVector = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) && Math.hypot(...v) > 0;
    const views = Object.fromEntries(Object.entries(asset.vistas || {}).filter(([,v]) => validVector(v)));
    const direction = views.panorama || (property?.destacado ? (property.tipo === "Vivienda" ? [1, .76, .68] : [.48, 1.23, 1]) : undefined);
    const compactDevice = matchMedia("(max-width: 650px)").matches || (navigator.deviceMemory ?? Infinity) <= 4;
    const file = compactDevice && asset.archivo_movil ? asset.archivo_movil : asset.archivo;
    model = await createViewer(container, message, pack.url(file), {direction, views,
      propertyId:state.key, navigation:asset.navegacion,
      onRotation:active => rotation.setAttribute("aria-pressed",String(active)),
      onFrame:() => extras?.update(), onManual:() => extras?.stop()});
    if (released) return window.releaseModel();
    extras = modelExtras(container, document.querySelector(".model-toolbar"), model, asset, pack);
    $("reset").disabled = false;
    if (still) still.hidden = true;
    $("model-fullscreen").disabled = !document.fullscreenEnabled;
    for (const button of cameraActions) button.disabled = false;
  } catch {
    if (released) return;
    message.textContent = "El modelo 3D no está disponible en este navegador o no se pudo cargar.";
    const retry = node("button", "Reintentar", "button quiet");
    const fallback = node("button", "Ver otro recurso", "button primary");
    retry.onclick = load;
    fallback.onclick = () => parent.postMessage({type: "aterum-model-fallback"}, location.origin);
    if (parent !== window) message.append(document.createElement("br"), fallback, " ");
    message.append(retry);
  } finally {
    loading = false;
  }
}

$("reset").onclick = () => {extras?.stop(); model?.reset();};
for (const button of cameraActions) button.onclick = event => {
  if (button === rotation) {
    if (held && event.detail) {held=false;return;}
    if (rotation.getAttribute("aria-pressed")==="true" || event.shiftKey) {
      extras?.stop();
      model?.action("auto");
      return;
    }
  }
  extras?.stop();
  if (button.dataset.camera === "panorama") model?.reset();
  else model?.action(button.dataset.camera);
};
$("model-fullscreen").onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.body.requestFullscreen();
  } catch {
    $("model-fullscreen").disabled = true;
  }
};
load();
