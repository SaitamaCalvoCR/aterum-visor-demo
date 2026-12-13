import { $, area, catalog, image, link, node, price, reducedMotion, resources, variants } from "./common.js";
import { fondos, layerPanel, layerSwitch, roadLayer } from "./fondos.js";
import { orthoLayer, orthoBounds } from "./ortho-layer.js";
import { comparisonTool } from "./comparar.js";

const params = new URLSearchParams(location.search);
let variant = Object.hasOwn(variants, params.get("diseno")) ? params.get("diseno") : "";
const compare = "./?laboratorio=1";
const designURL = id => `./?diseno=${id}`;
const form = $("filters");
const fields = ["q", "ubicacion", "tipo", "precio", "area"];
let results = [], selected = params.get("seleccion"), map, pins, popup, currentView, all, aerial, compareTool;
let aerialControl, aerialOpacity;
const fitButton = $("fit-sectors");
const cards = $("properties");

function currentURL() {
  const url = new URL(location.href);
  url.search = "";
  url.searchParams.set("diseno", variant);
  for (const field of fields) {
    const value = form.elements[field].value.trim();
    if (value) url.searchParams.set(field, value);
  }
  if (selected) url.searchParams.set("seleccion", selected);
  if (variant === "editorial" && currentView === "mapa") url.searchParams.set("panel", currentView);
  if (map && map.getContainer().offsetWidth) {
    const center = map.getCenter();
    url.searchParams.set("camara", [center.lat.toFixed(5), center.lng.toFixed(5), map.getZoom()].join(","));
  } else if (params.has("camara")) url.searchParams.set("camara", params.get("camara"));
  return url;
}

function save() {
  history.replaceState(history.state, "", currentURL());
}

function propertyURL(property, mode) {
  const returnTo = currentURL();
  returnTo.searchParams.set("seleccion", property.id);
  const query = new URLSearchParams({inmueble: property.id, regreso: returnTo.search});
  if (mode) query.set("modo", mode);
  return `detalle.html?${query}`;
}

function propertyLink(text, property, style, mode) {
  const anchor = link(text, propertyURL(property, mode), style);
  const update = () => { anchor.href = propertyURL(property, mode); };
  for (const event of ["pointerdown", "focus"]) anchor.addEventListener(event, update);
  anchor.addEventListener("click", () => {
    map?.stop();
    update();
  });
  return anchor;
}

function comparison(data) {
  for (const [id, design] of Object.entries(variants)) {
    const card = node("article", null, "concept");
    const preview = node("img", null, "concept-preview");
    preview.src = `assets/laboratorio/${id}.webp`;
    preview.alt = `Captura de la interfaz ${design.name}`;
    preview.addEventListener("error", () => preview.hidden = true, {once: true});
    const body = node("div", null, "concept-content");
    body.append(node("h2", design.name), node("p", design.description),
      link(`Abrir ${design.name} ↗`, designURL(id), "button primary"));
    card.append(preview, body);
    $("concepts").append(card);
  }
  const featured = data.propiedades.filter(item => item.destacado).length;
  $("edition").textContent = featured ? `Revisión privada · ${featured} proyectos fotogramétricos` : "Revisión privada";
}

function initFilters() {
  for (const [field, placeholder] of [["ubicacion", "Todas"], ["tipo", "Todos"]]) {
    const values = [...new Set(all.map(p => p[field]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
    const input = form.elements[field];
    input.append(new Option(placeholder, ""), ...values.map(value => new Option(value)));
    $(field === "ubicacion" ? "location-filter" : "type-filter").hidden = values.length === 0;
  }
  const prices = all.filter(p => Number.isFinite(p.precio));
  const currencies = new Set(prices.map(p => p.moneda));
  $("price-filter").hidden = prices.length === 0 || currencies.size !== 1 || !prices[0]?.moneda;
  if (!$("price-filter").hidden) $("price-filter").querySelector("span").textContent += ` (${prices[0].moneda})`;
  $("area-filter").hidden = !all.some(p => Number.isFinite(p.area));
  for (const field of fields) {
    const input = form.elements[field];
    if (!input.closest("label").hidden && params.has(field)) input.value = params.get(field);
    if (!input.validity.valid) input.value = "";
  }
  form.addEventListener("submit", event => event.preventDefault());
  form.addEventListener("input", () => { if (form.checkValidity()) renderResults(); });
  form.addEventListener("reset", event => {
    event.preventDefault();
    for (const field of fields) form.elements[field].value = "";
    renderResults();
  });
}

const normalize = value => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es");

function card(property, index) {
  const article = node("article", null, "property-card");
  article.dataset.id = property.id;
  article.classList.toggle("featured", property.destacado);
  const cover = propertyLink("", property, "cover");
  cover.setAttribute("aria-label", `Explorar ${property.nombre}`);
  cover.append(image(property, false, variant === "editorial" && (property.destacado || index === 0)));
  const body = node("div", null, "property-body");
  body.append(node("p", property.tipo || property.estado, "kicker"), node("h2", property.nombre));
  body.append(node("p", property.ubicacion, "location"), node("p", property.descripcion, "description"));
  const facts = [price(property), area(property)].filter(Boolean);
  if (facts.length) body.append(node("p", facts.join(" · "), "facts"));
  body.append(resources(property));
  const actions = node("div", null, "card-actions");
  actions.append(propertyLink("Explorar propiedad ↗", property, "button primary"));
  if (property.centroSector) {
    const locate = node("button", "Ver en mapa", "button quiet");
    locate.type = "button";
    locate.onclick = () => select(property, true);
    actions.append(locate);
  }
  if (variant !== "explore" && property.modos.includes("3d")) {
    actions.append(propertyLink("Abrir modelo 3D", property, "button quiet", "3d"));
  }
  actions.append(compareTool.selector(property));
  body.append(actions);
  article.append(cover, body);
  return article;
}

// One point represents a public sector. Co-located entries stay individually selectable.
function renderPins() {
  if (!pins) return;
  map.closePopup();
  pins.clearLayers();
  const groups = new Map();
  for (const property of results.filter(p => p.centroSector)) {
    const key = property.centroSector.join(",");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(property);
  }
  for (const group of groups.values()) {
    const active = group.some(p => p.id === selected);
    const label = group.length > 1 ? `${group.length} inmuebles` :
      price(group[0]) || (group[0].destacado ? group[0].nombre : group[0].tipo || "Inmueble");
    const chip = node("span", label);
    const marker = L.marker(group[0].centroSector, {
      alt: `${group[0].ubicacion} · ${label}`,
      title: `${group[0].ubicacion} · ${label}`,
      icon: L.divIcon({className: `sector-pin${active ? " active" : ""}${group[0].destacado ? " featured-pin" : ""}`, html: chip, iconSize: null})
    });
    marker.on("click", () => {
      const property = group.find(p => p.id === selected) || group[0];
      select(property, false);
      [...pins.getLayers()].find(pin => pin.getLatLng().equals(property.centroSector))?.getElement()?.focus({preventScroll: true});
    });
    pins.addLayer(marker);
  }
  fitButton.disabled = groups.size === 0;
}

function popupContent(property) {
  const detail = node("section", null, "property-popup");
  detail.append(image(property, true), node("h2", property.nombre), node("p", property.ubicacion, "location"));
  detail.append(node("p", [property.tipo, area(property), price(property)].filter(Boolean).join(" · "), "popup-facts"), resources(property),
    propertyLink("Explorar propiedad ↗", property, "button primary"));
  if (variant === "immersive" && property.ortofoto) {
    const ortho = node("button", "Ver ortofoto aquí", "button quiet");
    ortho.onclick = () => showAerial(property);
    detail.append(ortho);
  }
  const group = results.filter(p => String(p.centroSector) === String(property.centroSector));
  if (group.length > 1) {
    const label = node("label", "Inmuebles en este sector");
    const other = node("select");
    for (const candidate of group) other.add(new Option(candidate.nombre, candidate.id));
    other.value = property.id;
    other.onchange = () => {
      select(group.find(p => p.id === other.value), false);
      popup.getElement()?.querySelector("select")?.focus();
    };
    label.append(other);
    detail.append(label);
  }
  return detail;
}

function clearAerial() {
  aerial?.remove();
  aerial = null;
  if (aerialControl) aerialControl.input.checked = false;
  $("clear-aerial").hidden = true;
  fitButton.hidden = false;
}

function showAerial(property, zoom = true) {
  clearAerial();
  map.stop().closePopup();
  aerial = orthoLayer(property.ortofoto, new URL(property.ortofoto.archivo, location.href).href, "aerial");
  aerial.addTo(map);
  if (aerialOpacity) aerial.setOpacity(Number(aerialOpacity.value)/100);
  if (aerialControl) aerialControl.input.checked = true;
  if (zoom) map.fitBounds(orthoBounds(property.ortofoto), {padding: [36, 55], maxZoom: property.ortofoto.zoom_max,
    animate: !reducedMotion.matches});
  $("clear-aerial").hidden = false;
  fitButton.hidden = true;
}

function setCatalog(expanded) {
  cards.hidden = !expanded;
  $("catalog-credit").hidden = !expanded || results.length === 0 || results.every(p => p.miniatura);
  const button = $("collapse-catalog");
  button.textContent = expanded ? "Ocultar" : "Mostrar";
  button.setAttribute("aria-expanded", String(expanded));
}

function highlight() {
  for (const article of cards.children) {
    const active = article.dataset.id === selected;
    article.classList.toggle("selected", active);
    const button = article.querySelector("button");
    if (button) button.setAttribute("aria-pressed", String(active));
  }
}

function select(property, zoom) {
  selected = property.id;
  if ($("map-panel").hidden) setView("mapa");
  if (variant === "immersive" && innerWidth <= 860 && zoom) setCatalog(false);
  map.stop();
  if (aerial) {
    if (property.ortofoto) showAerial(property, false);
    else clearAerial();
  }
  highlight();
  renderPins();
  if (zoom) map.setView(property.centroSector, Math.max(map.getZoom(), 12), {animate: !reducedMotion.matches});
  save();
  popup = L.popup({
    maxWidth: 290, maxHeight: Math.max(150, Math.min(325, map.getSize().y - 112)),
    autoPan: !zoom || reducedMotion.matches,
    autoPanPaddingTopLeft: [12, 38], autoPanPaddingBottomRight: [42, 51], offset: [0, -18]
  })
    .setLatLng(property.centroSector).setContent(popupContent(property)).openOn(map);
  if (zoom) $("map-panel").scrollIntoView({block: "nearest", behavior: reducedMotion.matches ? "instant" : "smooth"});
}

function fit() {
  clearAerial();
  const positions = results.flatMap(property => property.centroSector ? [property.centroSector] : []);
  const regionalProjects = results.filter(property => property.destacado && property.centroSector).length >= 2;
  if (positions.length) map.fitBounds(L.latLngBounds(positions),
    {padding:[76,65],maxZoom:regionalProjects ? 13 : 11,animate:false});
  else map.setView([9.74, -84.55], 9, {animate: false});
}

function initMap() {
  map = L.map("overview-map", {
    maxZoom: 24, zoomControl: false, fadeAnimation: !reducedMotion.matches, zoomAnimation: !reducedMotion.matches
  });
  map.createPane("contexto").style.zIndex = 210;
  map.createPane("aerial").style.zIndex = 250;
  map.createPane("tematico").style.zIndex = 320;
  map.createPane("rotulos").style.zIndex = 440;
  L.control.zoom({position: "bottomright"}).addTo(map);
  L.control.scale({position: "bottomleft", imperial: false}).addTo(map);
  pins = L.layerGroup().addTo(map);
  const camera = params.get("camara")?.split(",").map(Number);
  if (camera?.length === 3 && camera.every(Number.isFinite) &&
      Math.abs(camera[0]) <= 85 && Math.abs(camera[1]) <= 180 && camera[2] >= 0 && camera[2] <= 24) {
    map.setView(camera.slice(0, 2), camera[2]);
  } else fit();
  map.on("moveend", save);
  new ResizeObserver(() => { if (!$("map-panel").hidden) map.invalidateSize({animate: false}); }).observe($("overview-map"));
  fondos(map, $("map-bases"), $("map-status")).catch(() => {
    $("map-status").textContent = "No se pudo cargar el mapa base.";
  });
  const host = $("map-bases");
  roadLayer(map,host,$("map-status"));
  if (all.some(property => property.ortofoto)) {
    aerialControl = layerSwitch(host,"Ortofotografía",false,(shown,input) => {
      const property = results.find(item => item.id === selected && item.ortofoto) || results.find(item => item.ortofoto);
      if (shown && property) showAerial(property);
      else {input.checked=false; clearAerial();}
    });
    const label = node("label","Opacidad de ortofoto","overlay-opacity");
    aerialOpacity = node("input");
    Object.assign(aerialOpacity,{type:"range",min:"0",max:"100",value:"100"});
    aerialOpacity.oninput = () => aerial?.setOpacity(Number(aerialOpacity.value)/100);
    label.append(aerialOpacity);
    layerPanel(host).querySelector(".overlay-list .layer-choices").append(label);
  }
  renderPins();
  fitButton.onclick = fit;
  $("clear-aerial").onclick = fit;
}

function setView(view) {
  currentView = view;
  $("catalog-panel").hidden = view === "mapa";
  $("map-panel").hidden = view === "catalogo";
  for (const button of $("view-switch").children) button.setAttribute("aria-pressed", String(button.value === view));
  if (view === "mapa") {
    if (!map) initMap();
    else map.invalidateSize({animate: false});
  }
  save();
}

function renderResults() {
  const filters = Object.fromEntries(fields.map(field => [field, form.elements[field].value.trim()]));
  const search = normalize(filters.q);
  results = all.filter(p =>
    (!search || normalize([p.nombre, p.ubicacion, p.tipo, p.descripcion].join(" ")).includes(search)) &&
    (!filters.ubicacion || p.ubicacion === filters.ubicacion) && (!filters.tipo || p.tipo === filters.tipo) &&
    (!filters.precio || (Number.isFinite(p.precio) && p.precio <= Number(filters.precio))) &&
    (!filters.area || (Number.isFinite(p.area) && p.area >= Number(filters.area))));
  if (!results.some(p => p.id === selected)) selected = null;
  $("results").textContent = results.length === 1 ? "1 propiedad" : `${results.length} propiedades`;
  $("clear-filters").hidden = !Object.values(filters).some(Boolean);
  cards.replaceChildren(...results.map(card));
  const projects = $("project-selector").querySelector("select");
  projects.replaceChildren(new Option("Seleccionar", ""), ...results.filter(p => p.centroSector).map(p => new Option(p.nombre, p.id)));
  projects.value = selected || "";
  if (!results.length) cards.append(node("p", "No hay propiedades con esos filtros.", "empty"));
  $("catalog-credit").hidden = cards.hidden || results.length === 0 || results.every(p => p.miniatura);
  highlight();
  renderPins();
  save();
}

function explore(data) {
  all = data.propiedades;
  compareTool = comparisonTool(all,$("compare-selected"),$("compare-dialog"));
  document.body.dataset.variant = variant;
  $("comparison").hidden = true;
  $("explorer").hidden = false;
  $("explorer-title").textContent = variants[variant].title;
  initFilters();
  if (variant === "editorial") {
    $("view-switch").hidden = false;
    for (const [value, label] of [["catalogo", "Catálogo"], ["mapa", "Mapa"]]) {
      const button = node("button", label, "button quiet");
      button.value = value;
      button.onclick = () => setView(value);
      $("view-switch").append(button);
    }
  }
  renderResults();
  if (variant === "editorial") setView(params.get("panel") === "mapa" ? "mapa" : "catalogo");
  else initMap();
  if (variant === "immersive") {
    const collapse = $("collapse-catalog");
    collapse.hidden = false;
    setCatalog(innerWidth > 860);
    collapse.onclick = () => setCatalog(cards.hidden);
    const selector = $("project-selector");
    selector.hidden = false;
    selector.querySelector("select").onchange = event => {
      const property = results.find(p => p.id === event.target.value);
      if (property) select(property, true);
    };
  }
}

try {
  const data = await catalog();
  if (!variant && (!data.local || !params.has("laboratorio"))) variant = "explore";
  const nav = $("variant-nav");
  for (const [id, design] of Object.entries(variants)) {
    const tab = link(design.name, designURL(id));
    if (id === variant) tab.setAttribute("aria-current", "page");
    nav.append(tab);
  }
  if (data.local) {
    const tab = link("Laboratorio", compare);
    if (!variant) tab.setAttribute("aria-current", "page");
    nav.append(tab);
  }
  if (variant) explore(data);
  else comparison(data);
} catch (error) {
  $("edition").textContent = error.message;
}
