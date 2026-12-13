import {relative} from "./paquetes.js";

export const $ = id => document.getElementById(id);
export const modes = { "3d": "Modelo 3D", ortofoto: "Ortofotografía", "360":"Recorrido 360°", entorno: "Entorno", galeria: "Galería" };
export const variants = {
  explore: { name: "Explore", title: "Explora propiedades", description: "Consulta el catálogo y el mapa en paralelo. Filtra los resultados y ubica cada inmueble por sector." },
  immersive: { name: "Immersive", title: "Explora el territorio", description: "Recorre el mapa con el catálogo en un panel plegable y acceso directo al modelo 3D." },
  editorial: { name: "Editorial", title: "Colección de inmuebles", description: "Recorre las propiedades en un catálogo visual y abre el mapa cuando quieras situarlas." }
};
export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const site = new URL("./", import.meta.url);
const poster = relative(site, "assets/cartografia.webp");

export function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function link(text, href, style = "") {
  const anchor = node("a", text, style);
  anchor.href = href;
  return anchor;
}

export async function catalog() {
  const response = await fetch(relative(site, "catalogo-v3.json"), {redirect: "error"});
  if (!response.ok) throw new Error("No se pudo cargar el catálogo. Recarga la página para reintentar.");
  const data = await response.json();
  if (data.version !== 1 || !Array.isArray(data.propiedades)) throw new Error("El catálogo V3 no es compatible.");
  return data;
}

export function image(property, eager = false, large = false) {
  const source = large && property.fotografia ? property.fotografia : property.miniatura;
  const img = node("img", null, source ? "property-photo" : "property-photo cartography");
  img.src = source ? relative(site, source) : poster;
  img.alt = source ? [property.imagenTipo || "Vista de referencia", property.nombre].join(" · ") : "";
  img.loading = eager ? "eager" : "lazy";
  img.decoding = "async";
  img.addEventListener("error", () => {
    img.src = poster;
    img.alt = "";
    img.classList.add("cartography");
  }, {once: true});
  return img;
}

export function resources(property) {
  const list = node("ul", null, "resources");
  list.setAttribute("aria-label", "Recursos disponibles");
  for (const id of property.modos) list.append(node("li", modes[id]));
  return list;
}

export function price(property) {
  if (!Number.isFinite(property.precio)) return "";
  try {
    return new Intl.NumberFormat("es-CR", {style: "currency", currency: property.moneda}).format(property.precio);
  } catch {
    return property.precio.toLocaleString("es-CR");
  }
}

export function area(property) {
  return Number.isFinite(property.area) ? `${property.area.toLocaleString("es-CR", {maximumFractionDigits: 1})} m²` : "";
}
