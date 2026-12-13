import {node, link} from "./common.js";
import {groups, inventory, nearbyTypes, nearest, placeName, categoryName, distanceText, distanceNote, coverageNote} from "./poi.js";

const PAGE = 24;

export function environmentPanel(root, parcels, initial, onParcel) {
  const heading = node("h2","Entorno");
  const choose = node("select");
  choose.setAttribute("aria-label","Predio del inventario");
  choose.append(...parcels.map(p => new Option(p.nombre,p.id)));
  choose.value = parcels.some(p => p.id === initial) ? initial : parcels[0].id;
  const parcelLabel = node("label","Predio de referencia");
  parcelLabel.append(choose);
  const radius = node("select");
  radius.setAttribute("aria-label","Distancia máxima");
  radius.append(...[[500,"500 m"],[1000,"1 km"],[2000,"2 km"],[5000,"5 km"],[10000,"10 km"]].map(([v,t]) => new Option(t,v)));
  radius.value = "10000";
  const rangeLabel = node("label","Distancia máxima");
  rangeLabel.append(radius);
  const filters = node("div",null,"environment-filters");
  filters.append(parcelLabel,rangeLabel);
  const feedback = node("p",null,"environment-feedback");
  feedback.setAttribute("role","status");
  const category = node("fieldset",null,"poi-categories");
  category.append(node("legend","Categorías"));
  const inputs = new Map();
  for (const group of groups) {
    const input = node("input");
    input.type = "checkbox";
    input.setAttribute("aria-label",group.label);
    input.onchange = () => {limit = PAGE; render();};
    const count = node("span","0","poi-count");
    const label = node("label");
    label.append(input,node("span",group.symbol,"poi-symbol"),node("span",group.label),count);
    inputs.set(group.id,{input,count,label});
    category.append(label);
  }
  const closest = node("details", null, "environment-section");
  const nearestList = node("ul",null,"poi-list");
  closest.append(node("summary","Qué tenés cerca"),nearestList);
  const listing = node("details",null,"environment-section");
  const list = node("ul",null,"poi-list");
  const more = node("button","Ver más resultados","button quiet");
  const bounds = node("button","Encuadrar resultados","button quiet");
  bounds.hidden = true;
  bounds.onclick = () => {
    map?.frameResults();
    document.getElementById("stage").scrollIntoView({block:"nearest"});
  };
  more.onclick = () => {limit += PAGE; render(false);};
  listing.open = true;
  listing.append(node("summary","Listado"),list,more);
  const note = node("p",distanceNote,"environment-note");
  const attribution = node("p",null,"environment-note");
  root.replaceChildren(heading,filters,feedback,bounds,category,note,closest,listing,
    node("p",coverageNote,"environment-note"),attribution);
  let mode, map, data, generation = 0, limit = PAGE;

  function row(item, label = categoryName(item.categoria)) {
    const entry = node("li");
    const action = node("button",null,"poi-result");
    action.append(node("strong",placeName(item)),node("span",label),node("b",distanceText(item.distancia_m)));
    action.onclick = () => map?.focus(item);
    entry.append(action);
    return entry;
  }
  function render(updateMap = true) {
    if (!data) return;
    const access = mode === "accesibilidad";
    const within = data.items.filter(item => item.distancia_m <= Number(radius.value));
    const scope = access ? within.filter(item => item.grupos.includes("movilidad")) : within;
    const active = [...inputs].filter(([,r]) => r.input.checked).map(([id]) => id);
    const visible = access ? scope : scope.filter(item => item.grupos.some(g => active.includes(g)));
    heading.textContent = access ? "Accesibilidad" : "Entorno";
    category.hidden = access;
    for (const [id,{count}] of inputs) count.textContent = scope.filter(item => item.grupos.includes(id)).length;
    feedback.textContent = !scope.length ? "El inventario no registra puntos en esta distancia." :
      `${scope.length} registros en el radio · ${visible.length} en el mapa`;
    const types = access ? nearbyTypes.filter(([,types]) => types.some(t => groups[3].types.includes(t))) : nearbyTypes;
    nearestList.replaceChildren(...types.map(([label,types]) => {
      const item = nearest(scope,types);
      return item ? row(item,label) : node("li",`${label} · Sin registro en este radio`,"poi-empty");
    }));
    list.replaceChildren(...visible.slice(0,limit).map(item => row(item)));
    if (!visible.length) list.append(node("li",scope.length ? "Activá una categoría para ver sus registros."
      : "Sin registros para mostrar.","poi-empty"));
    more.hidden = visible.length <= limit;
    bounds.hidden = !visible.length;
    attribution.replaceChildren(link(data.attribution || "© OpenStreetMap contributors","https://www.openstreetmap.org/copyright"),
      ` · ${data.licencia} · Extracto ${data.fecha}`);
    if (updateMap && mode) map?.markers(visible);
  }
  async function load() {
    const request = ++generation;
    const entry = parcels.find(p => p.id === choose.value);
    onParcel(entry.id);
    limit = PAGE;
    data = null;
    if (mode) map?.markers([]);
    feedback.textContent = "Cargando inventario…";
    list.replaceChildren(); nearestList.replaceChildren();
    for (const {count} of inputs.values()) count.textContent = "–";
    more.hidden = true;
    bounds.hidden = true;
    try {
      const result = await inventory(entry.poi);
      if (request !== generation) return;
      data = result;
      render();
    } catch {
      if (request !== generation) return;
      const retry = node("button","Reintentar","button quiet");
      retry.onclick = load;
      feedback.replaceChildren("No se pudo cargar el inventario. ",retry);
    }
  }
  choose.onchange = load;
  radius.onchange = () => {limit = PAGE; render();};
  return {
    setMode(next) {
      mode = next;
      root.hidden = !mode;
      if (!mode) {map?.markers([]); return;}
      if (data) render();
      else load();
    },
    connect(adapter) {map = adapter; if (data && mode) render();},
    selectParcel(id) {
      if (id === choose.value || !parcels.some(p => p.id === id)) return;
      choose.value = id;
      if (mode) load();
      else data = null;
    }
  };
}
