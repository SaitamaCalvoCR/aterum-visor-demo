const PATH = /^[a-z\d_./-]+$/i;
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function relative(root, path) {
  if (typeof path !== "string" || !PATH.test(path) || path.startsWith("/") ||
      path.split("/").some(part => !part || part === ".." || part === "."))
    throw new Error("Referencia inválida en el catálogo.");
  const url = new URL(path,root);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname))
    throw new Error("Referencia fuera del paquete.");
  return url;
}

async function json(url) {
  const response = await fetch(url,{redirect:"error"});
  if (!response.ok) throw new Error(`Recurso ausente (HTTP ${response.status}).`);
  return response.json();
}

export async function catalogo() {
  const site = new URL("./",location.href);
  const catalog = await json(relative(site,"catalogo.json"));
  if (catalog.schema_version !== "1.0" || !object(catalog.propiedades) ||
      !Object.hasOwn(catalog.propiedades,catalog.predeterminada))
    throw new Error("El catálogo de inmuebles no es compatible.");
  const requested = new URL(location.href).searchParams.get("inmueble");
  const key = requested && Object.hasOwn(catalog.propiedades,requested) ? requested : catalog.predeterminada;
  return {site,catalog,key,unknown:requested && requested !== key};
}

export async function cargar({site,catalog,key}) {
  const entry = catalog.propiedades[key];
  const manifest = relative(site,entry.manifest);
  const root = new URL("./",manifest);
  const data = await json(manifest);
  if (data.schema_version !== "1.0" || data.crs !== "EPSG:4326")
    throw new Error("La versión o el CRS del paquete no es compatible con este visor.");
  if (!data.publicacion_id || !Array.isArray(data.capas) || !Array.isArray(data.multimedia) ||
      !object(data.fuentes) || !object(data.modulos) || !Array.isArray(data.avisos))
    throw new Error("El manifiesto del inmueble está incompleto.");
  for (const layer of data.capas) {
    if (!layer.nombre || !["expediente","osm"].includes(layer.fuente) || layer.formato !== "geojson" ||
        typeof layer.visible !== "boolean") throw new Error("Capa incompatible en el manifiesto.");
    relative(root,layer.archivo);
  }
  for (const media of data.multimedia) relative(root,media.archivo);
  const get = name => json(relative(root,name));
  try {
    const ficha = await get(data.propiedad);
    return {data,ficha:object(ficha)?ficha:{},get,url:name=>relative(root,name).href};
  } catch {
    return {data,ficha:{},get,url:name=>relative(root,name).href,issue:"La ficha de la propiedad no está disponible."};
  }
}
