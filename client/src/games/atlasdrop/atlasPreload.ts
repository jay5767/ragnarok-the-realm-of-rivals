// Pre-storage and lookahead prefetch engine for World Atlas minimap tiles and Street View roads.

export const ATLAS_MAP_CACHE = "ragnarok-atlas-cache-v1";
const DB_NAME = "ragnarok-atlas-db";
const DB_VERSION = 1;
const PANO_STORE = "panoMeta";

export interface RoadLink {
  pano: string;
  heading: number;
  lat?: number;
  lng?: number;
}

export interface TilePatch {
  key: string;
  z: number;
  x: number;
  y: number;
  ang: [number, number, number, number];
  uv: [number, number];
  dir: [number, number, number];
  rad: number;
}

export interface PanoLayout {
  baseW: number;
  baseH: number;
  maxZ: number;
  meta: TilePatch[][];
}

export interface PanoMetadata {
  pano: string;
  lat: number;
  lng: number;
  headingDeg: number;
  layout: PanoLayout;
  links: RoadLink[];
  cachedAt: number;
}

export const TILE_SIZE = 512;
const PI = Math.PI;
const D2R = PI / 180;

const RPC_SINGLE_IMAGE_SEARCH =
  "https://maps.googleapis.com/$rpc/google.internal.maps.mapsjs.v1.MapsJsInternalService/SingleImageSearch";

export function googleTileScale(): number {
  return 1;
}

const BAKED_KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined)?.trim() || "";
let cachedMapsKey: string | null = BAKED_KEY || null;
let mapsConfigInflight: Promise<string> | null = null;

export function getCachedMapsKey(): string | null {
  return cachedMapsKey;
}

export async function preloadMapsConfig(): Promise<string> {
  if (cachedMapsKey) return cachedMapsKey;
  if (mapsConfigInflight) return mapsConfigInflight;
  mapsConfigInflight = fetch("/api/public-config")
    .then((r) => (r.ok ? r.json() : null))
    .then((cfg: { googleMapsKey?: string } | null) => {
      const k = (cfg?.googleMapsKey || "").trim();
      cachedMapsKey = k;
      return k;
    })
    .catch(() => {
      cachedMapsKey = "";
      return "";
    })
    .finally(() => {
      mapsConfigInflight = null;
    });
  return mapsConfigInflight;
}

export function streetViewTileUrl(pano: string, z: number, x: number, y: number): string {
  return `https://streetviewpixels-pa.googleapis.com/v1/tile?cb_client=maps_sv.tactile&panoid=${encodeURIComponent(
    pano
  )}&x=${x}&y=${y}&zoom=${z}&nbt=1&fover=2`;
}

export function streetViewMetaUrl(pano: string): string {
  return (
    "https://www.google.com/maps/photometa/v1?authuser=0&hl=en&gl=us&pb=!1m4!1smaps_sv.tactile!11m2!2m1!1b1!2m2!1sen!2sus!3m3!1m2!1e2!2s" +
    encodeURIComponent(pano) +
    "!4m57!1e1!1e2!1e3!1e4!1e5!1e6!1e8!1e12!2m1!1e1!4m1!1i48!5m1!1e1!5m1!1e2!6m1!1e1!6m1!1e2!9m36!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e3!2b1!3e2!1m3!1e3!2b0!3e3!1m3!1e8!2b0!3e3!1m3!1e1!2b0!3e3!1m3!1e4!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e3"
  );
}

export function makePanoLayout(baseW: number, baseH: number, maxZ: number): PanoLayout {
  const fullW = baseW << maxZ;
  const fullH = baseH << maxZ;
  const meta: TilePatch[][] = [];

  for (let z = 0; z <= maxZ; z++) {
    const scale = 1 << (maxZ - z);
    const w = Math.max(1, fullW / scale);
    const h = Math.max(1, fullH / scale);
    const cols = Math.ceil(w / TILE_SIZE);
    const rows = Math.ceil(h / TILE_SIZE);
    const arr: TilePatch[] = [];

    for (let y = 0; y < rows; y++) {
      const py1 = Math.min((y + 1) * TILE_SIZE, h);
      const ph0 = (0.5 - (y * TILE_SIZE) / h) * PI;
      const ph1 = (0.5 - py1 / h) * PI;
      for (let x = 0; x < cols; x++) {
        const px1 = Math.min((x + 1) * TILE_SIZE, w);
        const th0 = ((x * TILE_SIZE) / w - 0.5) * 2 * PI;
        const th1 = (px1 / w - 0.5) * 2 * PI;
        const thC = (th0 + th1) / 2;
        const phC = (ph0 + ph1) / 2;
        arr.push({
          key: `${z}/${x}/${y}`,
          z,
          x,
          y,
          ang: [th0, th1, ph0, ph1],
          uv: [(px1 - x * TILE_SIZE) / TILE_SIZE, (py1 - y * TILE_SIZE) / TILE_SIZE],
          dir: [Math.cos(phC) * Math.sin(thC), Math.sin(phC), -Math.cos(phC) * Math.cos(thC)],
          rad: Math.hypot(((th1 - th0) / 2) * Math.cos(phC), (ph0 - ph1) / 2) * 1.15 + 0.02,
        });
      }
    }
    meta.push(arr);
  }

  return { baseW, baseH, maxZ, meta };
}

// ---------------------------------------------------------------------------
// IndexedDB + In-Memory Pano Metadata Cache
// ---------------------------------------------------------------------------

const coordToPanoMem = new Map<string, string>();
const coordToPanoInflight = new Map<string, Promise<string | null>>();
const panoMetaMem = new Map<string, PanoMetadata>();
const panoMetaInflight = new Map<string, Promise<PanoMetadata | null>>();
const warmedPanos = new Set<string>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openAtlasDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PANO_STORE)) {
          db.createObjectStore(PANO_STORE, { keyPath: "pano" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function readMetaFromDb(pano: string): Promise<PanoMetadata | null> {
  const db = await openAtlasDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PANO_STORE, "readonly");
      const req = tx.objectStore(PANO_STORE).get(pano);
      req.onsuccess = () => {
        const val = req.result as (Omit<PanoMetadata, "layout"> & { baseW: number; baseH: number; maxZ: number }) | undefined;
        if (!val || !val.baseW || !val.baseH || !Number.isFinite(val.maxZ)) {
          resolve(null);
          return;
        }
        // Expire stale metadata after 7 days
        if (Date.now() - (val.cachedAt || 0) > 7 * 24 * 60 * 60 * 1000) {
          resolve(null);
          return;
        }
        resolve({
          pano: val.pano,
          lat: val.lat,
          lng: val.lng,
          headingDeg: val.headingDeg,
          links: val.links || [],
          cachedAt: val.cachedAt,
          layout: makePanoLayout(val.baseW, val.baseH, val.maxZ),
        });
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeMetaToDb(meta: PanoMetadata): Promise<void> {
  const db = await openAtlasDb();
  if (!db) return;
  try {
    const tx = db.transaction(PANO_STORE, "readwrite");
    tx.objectStore(PANO_STORE).put({
      pano: meta.pano,
      lat: meta.lat,
      lng: meta.lng,
      headingDeg: meta.headingDeg,
      links: meta.links,
      cachedAt: meta.cachedAt,
      baseW: meta.layout.baseW,
      baseH: meta.layout.baseH,
      maxZ: meta.layout.maxZ,
    });
  } catch {
    // ignore quota errors
  }
}

// ---------------------------------------------------------------------------
// World Map Tiles Pre-Storage (Zoom 0, 1, 2 countries shown immediately)
// ---------------------------------------------------------------------------

let worldTilesPreloaded = false;
let worldTilesPreloading: Promise<void> | null = null;

export async function preloadWorldMapTiles(): Promise<void> {
  if (typeof window === "undefined") return;
  if (worldTilesPreloaded) return;
  if (worldTilesPreloading) return worldTilesPreloading;

  worldTilesPreloading = (async () => {
    const scale = googleTileScale();
    const urls: string[] = [];

    // z=0 (1 tile), z=1 (4 tiles), z=2 (16 tiles) = 21 world country tiles (~350KB)
    for (const z of [0, 1, 2]) {
      const count = 1 << z;
      for (let x = 0; x < count; x++) {
        for (let y = 0; y < count; y++) {
          const s = (x + y) % 4;
          urls.push(`https://mt${s}.google.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}&hl=en&scale=${scale}`);
        }
      }
    }

    const batchSize = 6;
    for (let i = 0; i < urls.length; i += batchSize) {
      const batch = urls.slice(i, i + batchSize);
      await Promise.all(
        batch.map(
          (url) =>
            new Promise<void>((resolve) => {
              const im = new Image();
              im.decoding = "async";
              im.onload = () => resolve();
              im.onerror = () => resolve();
              im.src = url;
            })
        )
      );
    }

    worldTilesPreloaded = true;
  })().finally(() => {
    worldTilesPreloading = null;
  });

  return worldTilesPreloading;
}

// ---------------------------------------------------------------------------
// Street View Coordinate Resolution + Metadata + Multi-Hop Road Prefetching
// ---------------------------------------------------------------------------

async function searchSingleImage(lat: number, lng: number, radius: number): Promise<string | null> {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = typeof window !== "undefined" ? window.setTimeout(() => ctrl?.abort(), 3000) : null;
  try {
    const body = JSON.stringify([
      ["apiv3", null, null, null, "US", null, null, null, null, null, [[0]]],
      [[null, null, lat, lng], radius],
      [null, ["en", "US"], null, null, null, null, null, null, [2], null, [[[2, true, 2]]]],
      [[1, 2, 3, 4, 8, 6]],
    ]);
    const res = await fetch(RPC_SINGLE_IMAGE_SEARCH, {
      method: "POST",
      headers: { "Content-Type": "application/json+protobuf" },
      body,
      signal: ctrl?.signal,
    });
    if (!res.ok) return null;
    const parsed = (await res.json()) as unknown[];
    const id = (parsed?.[1] as unknown[] | undefined)?.[1] as unknown[] | undefined;
    const pano = id?.[1];
    return typeof pano === "string" && pano.length > 0 ? pano : null;
  } catch {
    return null;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

function isOfficialRoadPanoId(pano: string): boolean {
  if (!pano) return false;
  // User-uploaded / indoor business photospheres use CAoS..., AF1Qip..., or F:- prefixes
  if (pano.startsWith("CAoS") || pano.startsWith("AF1Qip") || pano.startsWith("F:-")) {
    return false;
  }
  return true;
}

export async function resolvePanoId(
  lat: number,
  lng: number,
  options?: { roadsOnly?: boolean }
): Promise<string | null> {
  const roadsOnly = options?.roadsOnly !== false;
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}:${roadsOnly ? "r" : "a"}`;
  const cachedMem = coordToPanoMem.get(key);
  if (cachedMem) return cachedMem;
  const pending = coordToPanoInflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    let fallbackPano: string | null = null;
    for (const radius of [80, 350, 1200, 3500, 6000]) {
      const pano = await searchSingleImage(lat, lng, radius);
      if (!pano) continue;
      if (roadsOnly && !isOfficialRoadPanoId(pano)) continue;
      if (!fallbackPano) fallbackPano = pano;
      // Ensure we land on an outdoor connected road (links.length > 0), not an indoor/static photosphere
      const meta = await fetchPanoMeta(pano);
      if (meta && meta.links.length > 0) {
        coordToPanoMem.set(key, pano);
        return pano;
      }
    }
    if (!roadsOnly && fallbackPano) {
      coordToPanoMem.set(key, fallbackPano);
      return fallbackPano;
    }
    return null;
  })().finally(() => {
    coordToPanoInflight.delete(key);
  });

  coordToPanoInflight.set(key, job);
  return job;
}

export async function fetchPanoMeta(pano: string): Promise<PanoMetadata | null> {
  if (!pano) return null;
  const mem = panoMetaMem.get(pano);
  if (mem) return mem;
  const pending = panoMetaInflight.get(pano);
  if (pending) return pending;

  const job = (async (): Promise<PanoMetadata | null> => {
    const dbHit = await readMetaFromDb(pano);
    if (dbHit) {
      panoMetaMem.set(pano, dbHit);
      return dbHit;
    }

    try {
      const url = streetViewMetaUrl(pano);
      const res = await fetch(url);
      if (!res.ok) return null;
      const txt = await res.text();
      const root = JSON.parse(txt.replace(/^\)\]\}'/, "")) as unknown[];
      const md = ((root?.[1] as unknown[] | undefined)?.[0] as unknown[] | undefined) ?? null;
      if (!md) return null;

      // Sizes: md[2][3][0] = [[[h, w]], ...]
      const sizes = ((md[2] as unknown[] | undefined)?.[3] as unknown[] | undefined)?.[0] as
        | Array<Array<[number, number]>>
        | undefined;
      let layout: PanoLayout | null = null;
      if (Array.isArray(sizes) && sizes.length > 0 && sizes[0]?.[0]) {
        const bH = sizes[0][0][0];
        const bW = sizes[0][0][1];
        const mz = sizes.length - 1;
        const last = sizes[mz]?.[0];
        if (bW > 0 && bH > 0 && last && last[1] === bW << mz && last[0] === bH << mz) {
          layout = makePanoLayout(bW, bH, mz);
        }
      }
      if (!layout) {
        layout = makePanoLayout(512, 256, 4);
      }

      const locBlock = ((md[5] as unknown[] | undefined)?.[0] as unknown[] | undefined)?.[1] as unknown[] | undefined;
      const posArr = locBlock?.[0] as number[] | undefined;
      const headingDeg = Number((locBlock?.[2] as number[] | undefined)?.[0] ?? 0) || 0;
      const lat = Number(posArr?.[2] ?? 0);
      const lng = Number(posArr?.[3] ?? 0);

      // Extract connected road links from md[5][0][3][0] and md[5][0][6]
      const entries = ((((md[5] as unknown[] | undefined)?.[0] as unknown[] | undefined)?.[3] as unknown[] | undefined)?.[0] ??
        []) as unknown[][];
      const linksRaw = ((((md[5] as unknown[] | undefined)?.[0] as unknown[] | undefined)?.[6] as unknown[]) ?? []) as Array<
        [number, unknown[]]
      >;
      const links: RoadLink[] = [];
      const seenLinks = new Set<string>();
      for (const item of linksRaw) {
        if (!Array.isArray(item)) continue;
        const idx = Number(item[0]);
        const heading = Number((item[1] as unknown[] | undefined)?.[3]);
        const entry = entries[idx];
        const linkPano = (entry?.[0] as unknown[] | undefined)?.[1];
        const linkPos = (entry?.[2] as unknown[] | undefined)?.[0] as number[] | undefined;
        if (
          typeof linkPano === "string" &&
          linkPano &&
          linkPano !== pano &&
          !seenLinks.has(linkPano) &&
          Number.isFinite(heading)
        ) {
          seenLinks.add(linkPano);
          links.push({
            pano: linkPano,
            heading: ((heading % 360) + 360) % 360,
            lat: Number.isFinite(linkPos?.[2]) ? Number(linkPos?.[2]) : undefined,
            lng: Number.isFinite(linkPos?.[3]) ? Number(linkPos?.[3]) : undefined,
          });
        }
      }

      const parsed: PanoMetadata = {
        pano,
        lat,
        lng,
        headingDeg,
        layout,
        links,
        cachedAt: Date.now(),
      };
      panoMetaMem.set(pano, parsed);
      void writeMetaToDb(parsed);
      return parsed;
    } catch {
      return null;
    }
  })().finally(() => {
    panoMetaInflight.delete(pano);
  });

  panoMetaInflight.set(pano, job);
  return job;
}

// ---------------------------------------------------------------------------
// Pre-decoded Tile Image Memory Cache + Persistent CacheStorage Loader
// ---------------------------------------------------------------------------

const MAX_DECODED_TILE_CACHE = 320;
const decodedTileCache = new Map<string, HTMLImageElement>();
const decodedTileInflight = new Map<string, Promise<HTMLImageElement | null>>();

export function getDecodedTileFromMemory(url: string): HTMLImageElement | null {
  const hit = decodedTileCache.get(url);
  if (!hit) return null;
  // Refresh LRU order
  decodedTileCache.delete(url);
  decodedTileCache.set(url, hit);
  return hit;
}

export function loadAndCacheTileImage(url: string): Promise<HTMLImageElement | null> {
  const mem = getDecodedTileFromMemory(url);
  if (mem) return Promise.resolve(mem);
  const inflight = decodedTileInflight.get(url);
  if (inflight) return inflight;

  const job = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      decodedTileCache.set(url, img);
      if (decodedTileCache.size > MAX_DECODED_TILE_CACHE) {
        const oldest = decodedTileCache.keys().next().value;
        if (oldest) decodedTileCache.delete(oldest);
      }
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  }).finally(() => {
    decodedTileInflight.delete(url);
  });

  decodedTileInflight.set(url, job);
  return job;
}

const BASE_TILE_COORDS: ReadonlyArray<[number, number, number]> = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [2, 0, 0],
  [2, 1, 0],
  [2, 2, 0],
  [2, 3, 0],
  [2, 0, 1],
  [2, 1, 1],
  [2, 2, 1],
  [2, 3, 1],
];

export async function prefetchPanoBaseTiles(pano: string, maxZ = 2): Promise<void> {
  if (!pano) return;
  const coords = BASE_TILE_COORDS.filter(([z]) => z <= maxZ);
  // Load z=0 first, then z=1 & z=2 so base frames are ready immediately
  await Promise.all(coords.map(([z, x, y]) => loadAndCacheTileImage(streetViewTileUrl(pano, z, x, y))));
}

/**
 * Lookahead road graph preloader: stores metadata + base 360 sphere tiles for
 * 1-hop AND 2-hop connected road neighbors into memory + IndexedDB + CacheStorage
 * BEFORE the user clicks along the road.
 */
export async function preloadRoadNeighbors(
  meta: PanoMetadata,
  focusHeadingRad?: number,
  onWarmed?: (count: number) => void
): Promise<void> {
  if (!meta.links.length) return;

  // Prioritize links roughly aligned with the direction the player is looking
  const sortedLinks = [...meta.links].sort((a, b) => {
    if (focusHeadingRad === undefined) return 0;
    const focusDeg = ((focusHeadingRad / D2R) % 360 + 360) % 360;
    const da = Math.abs((((a.heading - focusDeg + 540) % 360) - 180));
    const db = Math.abs((((b.heading - focusDeg + 540) % 360) - 180));
    return da - db;
  });

  // Hop 1: warm all direct connected links (z=0..2 tiles)
  const hop1Targets = sortedLinks.slice(0, 4);
  const hop1Metas = await Promise.all(
    hop1Targets.map(async (link) => {
      const [m] = await Promise.all([
        fetchPanoMeta(link.pano),
        warmedPanos.has(link.pano) ? Promise.resolve() : prefetchPanoBaseTiles(link.pano, 2),
      ]);
      warmedPanos.add(link.pano);
      return m;
    })
  );

  onWarmed?.(hop1Targets.length);

  // Hop 2: follow the road 1 more step along top 2 branches (z=0..1 quick base)
  const hop2Panos: string[] = [];
  for (const hm of hop1Metas) {
    if (!hm) continue;
    for (const l2 of hm.links) {
      if (l2.pano === meta.pano || hop1Targets.some((h) => h.pano === l2.pano) || hop2Panos.includes(l2.pano)) {
        continue;
      }
      hop2Panos.push(l2.pano);
      if (hop2Panos.length >= 4) break;
    }
    if (hop2Panos.length >= 4) break;
  }

  if (hop2Panos.length > 0) {
    await Promise.all(
      hop2Panos.map(async (p2) => {
        await Promise.all([
          fetchPanoMeta(p2),
          warmedPanos.has(p2) ? Promise.resolve() : prefetchPanoBaseTiles(p2, 1),
        ]);
        warmedPanos.add(p2);
      })
    );
    onWarmed?.(hop1Targets.length + hop2Panos.length);
  }
}
