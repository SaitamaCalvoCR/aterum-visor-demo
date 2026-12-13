export function orthoBounds({limites_wgs84: [west, south, east, north]}) {
  return [[south, west], [north, east]];
}

export function orthoLayer(resource, url, pane = "ortofoto") {
  const bounds = orthoBounds(resource);
  if (resource.formato !== "xyz") return L.imageOverlay(url, bounds, {pane});
  return L.tileLayer(`${url}/{z}/{x}/{y}.webp`, {
    pane, bounds, minNativeZoom: resource.zoom_min, maxNativeZoom: resource.zoom_max,
    maxZoom: 24, noWrap: true, keepBuffer: 1, updateWhenIdle: true,
    attribution: "Fotogrametría ATERUM"
  });
}
