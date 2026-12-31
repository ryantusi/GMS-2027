/**
 * Cached loader for `/geo/world.geojson` so the Preloader can fetch and parse
 * globe cartography once up front and `GlobeBase` receives it instantaneously.
 */

let cachedWorldGeo: unknown = null;
let inflightPromise: Promise<unknown> | null = null;

export function fetchWorldGeoJson(): Promise<unknown> {
  if (cachedWorldGeo) {
    return Promise.resolve(cachedWorldGeo);
  }
  if (inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = fetch('/geo/world.geojson', { cache: 'force-cache' })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((data) => {
      cachedWorldGeo = data;
      return data;
    })
    .catch((err) => {
      inflightPromise = null;
      throw err;
    });

  return inflightPromise;
}

export function getCachedWorldGeoJson(): unknown {
  return cachedWorldGeo;
}
