import {relative} from "./paquetes.js";

export const groups = [
  {id:"salud", label:"Salud", symbol:"✚", types:["hospitales","clinicas","farmacias","centros_medicos"]},
  {id:"educacion", label:"Educación", symbol:"◇", types:["escuelas","colegios","universidades","centros_educativos"]},
  {id:"compras", label:"Compras y abastecimiento", symbol:"▤", types:["supermercados","minisuper","conveniencia","centros_comerciales","ferreterias"]},
  {id:"movilidad", label:"Movilidad", symbol:"↔", types:["paradas_autobus","terminales","gasolineras","carga_electrica"]},
  {id:"recreacion", label:"Recreación y turismo", symbol:"△", types:["playas","miradores","parques","atractivos","deportes"]},
  {id:"gastronomia", label:"Gastronomía", symbol:"◉", types:["restaurantes","cafeterias"]},
  {id:"seguridad", label:"Seguridad", symbol:"⬡", types:["policia","bomberos"]},
  {id:"servicios", label:"Servicios complementarios", symbol:"＋", types:["bancos","cajeros"]},
];

const names = {
  hospitales:"Hospital", clinicas:"Clínica", farmacias:"Farmacia", centros_medicos:"Centro médico",
  escuelas:"Escuela", colegios:"Colegio", universidades:"Universidad", centros_educativos:"Centro educativo",
  supermercados:"Supermercado", minisuper:"Minisúper", conveniencia:"Tienda de conveniencia",
  centros_comerciales:"Centro comercial", ferreterias:"Ferretería", paradas_autobus:"Parada de autobús",
  terminales:"Terminal", gasolineras:"Gasolinera", carga_electrica:"Carga eléctrica", playas:"Playa",
  miradores:"Mirador", parques:"Parque", atractivos:"Atractivo turístico", deportes:"Instalación deportiva",
  restaurantes:"Restaurante", cafeterias:"Cafetería", policia:"Puesto policial", bomberos:"Bomberos",
  bancos:"Banco", cajeros:"Cajero automático"
};

export const nearbyTypes = [
  ["Supermercado", ["supermercados"]], ["Farmacia", ["farmacias"]],
  ["Centro educativo", groups[1].types], ["Centro médico", ["hospitales","clinicas","centros_medicos"]],
  ["Parada de autobús", ["paradas_autobus"]], ["Gasolinera", ["gasolineras"]],
  ["Playa", ["playas"]], ["Parque", ["parques"]]
];
export const distanceNote = "Distancia geométrica desde el punto representativo OSM hasta el polígono del predio.";
export const coverageNote = "El inventario cuenta objetos OSM. Un lugar puede tener varios registros y la cobertura puede ser incompleta.";
const site = new URL("./", import.meta.url);
const requests = new Map();

export const categoryName = type => names[type] || "Servicio complementario";
export const placeName = item => item.nombre?.trim() || categoryName(item.categoria);
export const distanceText = meters => meters >= 1000
  ? `${(meters / 1000).toLocaleString("es-CR", {maximumFractionDigits:2})} km`
  : `${Math.round(meters).toLocaleString("es-CR")} m`;
export const nearest = (items, types) => items.find(item => types.some(type => item.tipos.includes(type)));

export function readTerritory(path) {
  if (!requests.has(path)) {
    requests.set(path, fetch(relative(site, path)).then(response => {
      if (!response.ok) throw new Error("No se pudo cargar el recurso territorial.");
      return response.json();
    }).catch(error => {requests.delete(path); throw error;}));
  }
  return requests.get(path);
}

export async function inventory(path) {
  const data = await readTerritory(path);
  if (data.type !== "FeatureCollection" || data.crs_distancia !== "EPSG:8908" || !Array.isArray(data.features))
    throw new Error("El inventario territorial no es compatible.");
  const items = [];
  const ids = new Set();
  for (const {geometry, properties:p} of data.features) {
    const [lng,lat] = geometry?.coordinates || [];
    if (geometry?.type !== "Point" || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        Math.abs(lat) > 90 || Math.abs(lng) > 180 || !p?.id || ids.has(p.id) ||
        !Number.isFinite(p.distancia_m) || p.distancia_m < 0 || p.distancia_m > 10000) continue;
    ids.add(p.id);
    const tipos = [...new Set([p.categoria, ...(Array.isArray(p.categorias) ? p.categorias : [])])];
    let belongs = groups.filter(g => g.types.some(type => tipos.includes(type)));
    if (!belongs.length) belongs = [groups.at(-1)];
    items.push({...p, tipos, ll:[lat,lng], grupos:belongs.map(g => g.id), simbolo:belongs[0].symbol});
  }
  items.sort((a,b) => a.distancia_m - b.distancia_m || a.id.localeCompare(b.id));
  return {items, fecha:data.fecha, attribution:data.attribution, licencia:data.licencia};
}
