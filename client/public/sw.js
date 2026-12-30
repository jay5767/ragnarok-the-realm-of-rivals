const ATLAS_CACHE = "ragnarok-atlas-cache-v1";
const MAX_ATLAS_ENTRIES = 650;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("ragnarok-atlas-") && k !== ATLAS_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isAtlasCacheableUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "https:") return false;
    if (/^mt[0-3]\.google\.com$/.test(u.hostname) && u.pathname.startsWith("/vt")) return true;
    if (u.hostname === "streetviewpixels-pa.googleapis.com" && u.pathname.startsWith("/v1/tile")) {
      return true;
    }
    if (u.hostname === "www.google.com" && u.pathname.startsWith("/maps/photometa/v1")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function trimAtlasCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_ATLAS_ENTRIES) return;
  const excess = keys.length - MAX_ATLAS_ENTRIES;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || !isAtlasCacheableUrl(req.url)) {
    return;
  }

  event.respondWith(
    caches.open(ATLAS_CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreVary: true });
      if (cached) {
        return cached;
      }
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === "opaque")) {
          const clone = res.clone();
          void cache
            .put(req, clone)
            .then(() => trimAtlasCache(cache))
            .catch(() => {});
        }
        return res;
      } catch (err) {
        if (cached) return cached;
        throw err;
      }
    })
  );
});
