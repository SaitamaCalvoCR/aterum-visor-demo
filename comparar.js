import {area, image, node, price} from "./common.js";
import {coverageNote, distanceNote, distanceText, inventory, nearbyTypes, nearest, placeName} from "./poi.js";

export function comparisonTool(properties, action, modal) {
  const storage = "aterum-compare";
  const valid = new Map(properties.map(p => [p.id,p]));
  let selected = [], generation = 0;
  try {
    const remembered = JSON.parse(sessionStorage.getItem(storage));
    if (Array.isArray(remembered)) selected = [...new Set(remembered.filter(id => valid.has(id)))].slice(0,2);
  } catch { /* Session storage is optional. */ }
  const checked = id => selected.includes(id);
  const controls = new Map();
  const announce = modal.previousElementSibling;
  const body = modal.querySelector(".comparison-body");

  function sync() {
    action.textContent = `Comparar (${selected.length}/2)`;
    action.disabled = selected.length !== 2;
    for (const [id,input] of controls) input.checked = checked(id);
    try {sessionStorage.setItem(storage,JSON.stringify(selected));} catch { /* Optional. */ }
  }
  function selector(property) {
    const label = node("label",null,"compare-option");
    const input = node("input");
    input.type = "checkbox";
    input.setAttribute("aria-label",`Comparar ${property.nombre}`);
    input.checked = checked(property.id);
    input.onchange = () => {
      if (!input.checked) selected = selected.filter(id => id !== property.id);
      else if (selected.length < 2) selected.push(property.id);
      else {input.checked=false; announce.textContent="Quitá una propiedad antes de agregar otra."; return;}
      announce.textContent = `${selected.length} de 2 propiedades seleccionadas.`;
      sync();
    };
    controls.set(property.id,input);
    label.append(input,"Comparar");
    return label;
  }
  function table(left, right, rows) {
    const result = node("table",null,"comparison-table");
    const head = result.createTHead().insertRow();
    for (const title of ["Atributo",left.nombre,right.nombre]) {
      const cell = node("th",title); cell.scope="col"; head.append(cell);
    }
    const content = result.createTBody();
    for (const [title,a,b] of rows) {
      const row = content.insertRow();
      const field = node("th",title); field.scope="row"; row.append(field);
      row.insertCell().textContent=a || "Sin dato";
      row.insertCell().textContent=b || "Sin dato";
    }
    return result;
  }
  function open() {
    const [left,right] = selected.map(id => valid.get(id));
    if (!left || !right) return;
    const cards = node("div",null,"compare-previews");
    const summary = node("div",null,"compare-overflow");
    const results = node("div",null,"compare-overflow");
    const context = [left,right].map(property => {
      const card = node("section");
      card.append(image(property),node("h3",property.nombre));
      const selections = property.entornos || [];
      const input = node("select");
      input.setAttribute("aria-label",`Predio de ${property.nombre}`);
      input.append(...selections.map(entry => new Option(entry.nombre,entry.id)));
      if (selections.length > 1) {
        const label = node("label","Predio de referencia"); label.append(input); card.append(label);
      }
      cards.append(card);
      return {selections,input};
    });
    const facts = [
      ["Tipo", p => p.tipo],
      ["Superficie",p => area(p) && [area(p),p.origenArea].filter(Boolean).join(" · ")],
      ["Precio",price],
      ["Ortofotografía",p => p.modos.includes("ortofoto") ? "Disponible" : "Sin recurso"],
      ["Modelo 3D",p => p.modos.includes("3d") ? "Disponible" : "Sin recurso"],
    ];
    summary.append(table(left,right,facts.map(([label,fn]) => [label,fn(left),fn(right)])));
    body.replaceChildren(cards,summary,node("h3","Servicios y distancias"),results,
      node("p",distanceNote,"environment-note"),node("p",coverageNote,"environment-note"));
    async function load() {
      const request = ++generation;
      results.replaceChildren(node("p","Consultando inventarios…"));
      const data = await Promise.all(context.map(async ({selections,input}) => {
        const entry = selections.find(p => p.id === input.value);
        if (!entry) return null;
        try {return await inventory(entry.poi);}
        catch {return {error:true};}
      }));
      if (request !== generation || !modal.open) return;
      const count = inv => inv?.items ? `${inv.items.length} registros OSM · hasta 10 km` : inv?.error ? "Carga no disponible" : "Sin inventario verificado";
      const stop = (inv,types) => {
        const item = inv?.items && nearest(inv.items,types);
        return item ? `${placeName(item)} · ${distanceText(item.distancia_m)}` : inv?.items ? "Sin registro en el inventario" : null;
      };
      results.replaceChildren(table(left,right,[
        ["Inventario de servicios",...data.map(count)],
        ...nearbyTypes.map(([label,types]) => [label, ...data.map(inv => stop(inv,types))])
      ]));
      if (data.some(inv => inv?.items))
        results.append(node("p","© OpenStreetMap contributors · ODbL 1.0","environment-note"));
    }
    for (const {input} of context) input.onchange = load;
    modal.showModal();
    load();
  }
  modal.addEventListener("close", () => {generation++; action.focus();});
  action.onclick = open;
  sync();
  return {selector};
}
