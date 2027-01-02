import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { RotateCcw } from "lucide-react";
import type { GeoPinMarker } from "../geo/WorldGeoMap";
import { googleTileScale, preloadWorldMapTiles } from "./atlasPreload";

type MapLayerStyle = "m" | "p" | "y";
const MAP_LAYER_KEY = "ragnarok-atlas-map-layer";

interface AtlasTileMapProps {
  interactive?: boolean;
  selectedPin?: { lat: number; lng: number } | null;
  onSelectPin?: (coords: { lat: number; lng: number }) => void;
  onDragStateChange?: (dragging: boolean) => void;
  targetPin?: { lat: number; lng: number; label: string } | null;
  hintCircle?: { lat: number; lng: number; radiusKm: number } | null;
  revealPins?: GeoPinMarker[];
  widthPx?: number;
  heightPx?: number;
  heightClass?: string;
  resizeKey?: string | number | boolean;
  className?: string;
  showResetButton?: boolean;
}

function makePinIcon(color: string, label?: string, isTarget = false) {
  const width = isTarget ? 28 : 24;
  const height = isTarget ? 34 : 30;
  const badge = label
    ? `<div style="position:absolute;left:50%;bottom:${height + 5}px;transform:translateX(-50%);background:rgba(10,16,13,0.92);color:#fff;padding:2px 8px;border-radius:9999px;font-size:10px;font-weight:700;white-space:nowrap;max-width:190px;overflow:hidden;text-overflow:ellipsis;border:1px solid ${color};box-shadow:0 3px 10px rgba(0,0,0,0.45);backdrop-filter:blur(4px);">${label}</div>`
    : "";
  const innerDot = isTarget
    ? `<path d="M12 5.2l1.35 2.75 3.05.44-2.2 2.15.52 3.03L12 12.14l-2.72 1.43.52-3.03-2.2-2.15 3.05-.44z" fill="#ffffff"/>`
    : `<circle cx="12" cy="10.5" r="3.6" fill="#ffffff"/>`;
  return L.divIcon({
    className: "",
    iconSize: [width, height],
    iconAnchor: [width / 2, height],
    html: `<div style="position:relative;width:${width}px;height:${height}px;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.55));">${badge}<svg viewBox="0 0 24 30" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><path d="M12 1C5.9 1 1 5.9 1 12c0 7.6 9.4 16.3 10.3 17.1a1 1 0 0 0 1.4 0C13.6 28.3 23 19.6 23 12 23 5.9 18.1 1 12 1z" fill="${color}" stroke="#09150e" stroke-width="1.6"/>${innerDot}</svg></div>`,
  });
}

export function AtlasTileMap({
  interactive = false,
  selectedPin = null,
  onSelectPin,
  onDragStateChange,
  targetPin = null,
  hintCircle = null,
  revealPins = [],
  widthPx,
  heightPx,
  heightClass = "h-[180px]",
  resizeKey,
  className = "",
  showResetButton = true,
}: AtlasTileMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const baseTileLayerRef = useRef<L.TileLayer | null>(null);
  const [mapLayerStyle, setMapLayerStyle] = useState<MapLayerStyle>(() => {
    if (typeof window === "undefined") return "m";
    const saved = localStorage.getItem(MAP_LAYER_KEY);
    return saved === "p" || saved === "y" ? saved : "m";
  });
  const onSelectRef = useRef(onSelectPin);
  onSelectRef.current = onSelectPin;
  const onDragRef = useRef(onDragStateChange);
  onDragRef.current = onDragStateChange;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const lastHintKeyRef = useRef<string | null>(null);
  const lastRevealKeyRef = useRef<string | null>(null);
  const justDraggedRef = useRef<number>(0);

  useEffect(() => {
    void preloadWorldMapTiles();
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const initialZoom = !widthPx || widthPx > 320 ? 2 : 1;

    const map = L.map(el, {
      center: [22, 8],
      zoom: initialZoom,
      minZoom: 0,
      maxZoom: 10,
      zoomSnap: 1,
      zoomDelta: 1,
      wheelDebounceTime: 50,
      wheelPxPerZoomLevel: 90,
      preferCanvas: true,
      zoomControl: true,
      worldCopyJump: true,
      maxBounds: [
        [-85, -360],
        [85, 360],
      ],
      maxBoundsViscosity: 1.0,
      attributionControl: false,
      inertia: false,
      bounceAtZoomLimits: false,
    });

    L.control.attribution({ prefix: false, position: "bottomright" }).addTo(map);

    const tileScale = googleTileScale();
    const primaryLayer = L.tileLayer(
      `https://mt{s}.google.com/vt/lyrs=${mapLayerStyle}&x={x}&y={y}&z={z}&hl=en&scale=${tileScale}`,
      {
        subdomains: ["0", "1", "2", "3"],
        tileSize: 256,
        detectRetina: false,
        minZoom: 0,
        maxZoom: 18,
        updateWhenZooming: false,
        updateWhenIdle: false,
        keepBuffer: 6,
        attribution: "&copy; Google",
      }
    ).addTo(map);
    baseTileLayerRef.current = primaryLayer;

    primaryLayer.on("tileloadstart", (ev: L.TileEvent) => {
      if (ev.tile && ev.tile.tagName === "IMG") {
        (ev.tile as HTMLImageElement).decoding = "async";
      }
    });

    let switchedToFallback = false;
    primaryLayer.on("tileerror", () => {
      if (switchedToFallback) return;
      switchedToFallback = true;
      const voyager = L.tileLayer(
        "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
        {
          subdomains: "abcd",
          minZoom: 0,
          maxZoom: 18,
          detectRetina: true,
          keepBuffer: 6,
          attribution: "&copy; OpenStreetMap &copy; CARTO",
        }
      ).addTo(map);
      let switchedToEsri = false;
      voyager.on("tileerror", () => {
        if (switchedToEsri) return;
        switchedToEsri = true;
        L.tileLayer(
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
          {
            minZoom: 0,
            maxZoom: 18,
            keepBuffer: 6,
            attribution: "Tiles &copy; Esri",
          }
        ).addTo(map);
      });
    });

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on("dragstart", () => {
      onDragRef.current?.(true);
    });

    map.on("dragend", () => {
      justDraggedRef.current = Date.now();
      onDragRef.current?.(false);
    });

    map.on("click", (e: L.LeafletMouseEvent) => {
      if (!interactiveRef.current || !onSelectRef.current) return;
      if (Date.now() - justDraggedRef.current < 160) return;
      const wrapped = e.latlng.wrap();
      onSelectRef.current({ lat: wrapped.lat, lng: wrapped.lng });
    });

    const onGlobalRelease = () => {
      onDragRef.current?.(false);
      // Force-release Leaflet internal _draggable if mouseup happened over cross-origin iframe or outside window
      const draggable = (
        map as unknown as {
          dragging?: { _draggable?: { _moving?: boolean; _onUp?: (ev: MouseEvent) => void; finishDrag?: () => void } };
        }
      ).dragging?._draggable;
      if (draggable?._moving) {
        try {
          if (typeof draggable.finishDrag === "function") {
            draggable.finishDrag();
          } else if (typeof draggable._onUp === "function") {
            draggable._onUp(new MouseEvent("mouseup", { bubbles: true }));
          }
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener("mouseup", onGlobalRelease, true);
    window.addEventListener("pointerup", onGlobalRelease, true);
    window.addEventListener("blur", onGlobalRelease);

    // Trigger immediate + delayed invalidateSize so tiles always paint immediately
    const syncSize = () => {
      try {
        map.invalidateSize({ animate: false });
      } catch {
        // ignore unmounted map
      }
    };
    requestAnimationFrame(syncSize);
    const t50 = window.setTimeout(syncSize, 50);
    const t220 = window.setTimeout(syncSize, 220);

    let rafId = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncSize);
    });
    ro.observe(el);

    return () => {
      window.removeEventListener("mouseup", onGlobalRelease, true);
      window.removeEventListener("pointerup", onGlobalRelease, true);
      window.removeEventListener("blur", onGlobalRelease);
      window.clearTimeout(t50);
      window.clearTimeout(t220);
      cancelAnimationFrame(rafId);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    const t1 = window.setTimeout(() => map.invalidateSize({ animate: false }), 80);
    const t2 = window.setTimeout(() => map.invalidateSize({ animate: false }), 260);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [resizeKey, widthPx, heightPx, heightClass]);

  const selectedLat = selectedPin?.lat ?? null;
  const selectedLng = selectedPin?.lng ?? null;
  const targetLat = targetPin?.lat ?? null;
  const targetLng = targetPin?.lng ?? null;
  const targetLabel = targetPin?.label ?? "";
  const hintLat = hintCircle?.lat ?? null;
  const hintLng = hintCircle?.lng ?? null;
  const hintRadius = hintCircle?.radiusKm ?? 0;

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];

    if (targetLat !== null && targetLng !== null) {
      const targetLatLng: L.LatLngExpression = [targetLat, targetLng];
      boundsPoints.push(targetLatLng);
      L.marker(targetLatLng, {
        icon: makePinIcon("#10b981", targetLabel, true),
        interactive: false,
      }).addTo(group);

      for (const pin of revealPins) {
        const pinLatLng: L.LatLngExpression = [pin.lat, pin.lng];
        boundsPoints.push(pinLatLng);
        const color = pin.isSelf ? "#22c55e" : "#5b8def";
        L.polyline([pinLatLng, targetLatLng], {
          color,
          weight: 2.5,
          dashArray: "5 5",
          opacity: 0.9,
        }).addTo(group);
        L.marker(pinLatLng, {
          icon: makePinIcon(
            color,
            `${pin.nickname}${typeof pin.distanceKm === "number" ? ` · ${pin.distanceKm} km` : ""}`
          ),
          interactive: false,
        }).addTo(group);
      }

      // Only fitBounds once per distinct reveal result so manual zoom/pan never snaps back
      const revealKey = `${targetLat.toFixed(4)},${targetLng.toFixed(4)},${revealPins.length}`;
      if (lastRevealKeyRef.current !== revealKey) {
        lastRevealKeyRef.current = revealKey;
        if (boundsPoints.length >= 2) {
          map.fitBounds(L.latLngBounds(boundsPoints), { padding: [76, 76], maxZoom: 5 });
        } else {
          map.setView(targetLatLng, 4);
        }
      }
      return;
    }

    lastRevealKeyRef.current = null;

    if (hintLat !== null && hintLng !== null && hintRadius > 0) {
      const circle = L.circle([hintLat, hintLng], {
        radius: hintRadius * 1000,
        color: "#2563eb",
        weight: 2,
        opacity: 0.85,
        fillColor: "#3b82f6",
        fillOpacity: 0.24,
        interactive: false,
      }).addTo(group);

      const hintKey = `${hintLat.toFixed(3)},${hintLng.toFixed(3)},${hintRadius}`;
      if (lastHintKeyRef.current !== hintKey) {
        lastHintKeyRef.current = hintKey;
        try {
          map.fitBounds(circle.getBounds(), { padding: [20, 20], maxZoom: 5, animate: true });
        } catch {
          // ignore if container momentarily 0
        }
      }
    } else {
      lastHintKeyRef.current = null;
    }

    if (selectedLat !== null && selectedLng !== null) {
      L.marker([selectedLat, selectedLng], {
        icon: makePinIcon("#22c55e"),
        interactive: false,
      }).addTo(group);
    }
  }, [
    selectedLat,
    selectedLng,
    targetLat,
    targetLng,
    targetLabel,
    hintLat,
    hintLng,
    hintRadius,
    revealPins,
  ]);

  useEffect(() => {
    const layer = baseTileLayerRef.current;
    if (!layer) return;
    const tileScale = googleTileScale();
    layer.setUrl(`https://mt{s}.google.com/vt/lyrs=${mapLayerStyle}&x={x}&y={y}&z={z}&hl=en&scale=${tileScale}`);
    if (typeof window !== "undefined") {
      localStorage.setItem(MAP_LAYER_KEY, mapLayerStyle);
    }
  }, [mapLayerStyle]);

  const handleResetView = (e: React.MouseEvent) => {
    e.stopPropagation();
    const map = mapRef.current;
    if (!map) return;
    map.invalidateSize({ animate: false });
    const resetZoom = !widthPx || widthPx > 320 ? 2 : 1;
    map.setView([22, 8], resetZoom, { animate: true });
  };

  return (
    <div
      className={`atlas-tile-map relative isolate overflow-hidden rounded-xl border border-white/25 bg-[#77d1f6] shadow-2xl ${
        widthPx || heightPx ? "" : `w-full ${heightClass}`
      } ${className}`}
      style={{
        ...(widthPx ? { width: `${widthPx}px` } : {}),
        ...(heightPx ? { height: `${heightPx}px` } : {}),
      }}
    >
      <style>{`
        .atlas-tile-map .leaflet-container {
          width: 100%;
          height: 100%;
          background: #77d1f6;
          font-family: inherit;
        }
        .atlas-tile-map .leaflet-tile-pane img.leaflet-tile {
          max-width: none !important;
          max-height: none !important;
          visibility: visible !important;
          opacity: 1 !important;
        }
        .atlas-tile-map .leaflet-bar {
          border: 1px solid rgba(255, 255, 255, 0.22) !important;
          border-radius: 10px !important;
          overflow: hidden;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4) !important;
        }
        .atlas-tile-map .leaflet-bar a {
          width: 28px !important;
          height: 28px !important;
          line-height: 27px !important;
          background: rgba(11, 22, 16, 0.88) !important;
          color: #ffffff !important;
          border-bottom-color: rgba(255, 255, 255, 0.14) !important;
          font-weight: 800 !important;
          transition: background 0.15s ease, color 0.15s ease;
        }
        .atlas-tile-map .leaflet-bar a:hover {
          background: #1d5e2a !important;
          color: #4ade80 !important;
        }
        .atlas-tile-map .leaflet-control-attribution {
          font-size: 9px;
          padding: 1px 6px;
          border-top-left-radius: 6px;
          background: rgba(10, 14, 18, 0.72);
          color: rgba(255, 255, 255, 0.85);
        }
        .atlas-tile-map .leaflet-control-attribution a {
          color: #93c5fd;
        }
      `}</style>
      <div
        ref={containerRef}
        className="w-full h-full"
        style={{ cursor: interactive ? "crosshair" : "grab" }}
      />
      {/* Modern Top-Right Map Layer Switcher (shown when expanded or full-size so small corner stays clean) */}
      {(!widthPx || widthPx >= 320) && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute top-2 right-2 z-[401] inline-flex items-center rounded-lg bg-[#0b1610]/88 backdrop-blur-md border border-white/20 p-0.5 shadow-lg"
        >
          {(
            [
              { id: "m", label: "Map" },
              { id: "p", label: "Terrain" },
              { id: "y", label: "Sat" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMapLayerStyle(opt.id)}
              className={`px-1.5 py-0.5 rounded-[5px] text-[9px] font-extrabold transition-colors cursor-pointer ${
                mapLayerStyle === opt.id
                  ? "bg-[#228b3b] text-white"
                  : "text-white/75 hover:text-white hover:bg-white/10"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
      {showResetButton && (
        <button
          type="button"
          onClick={handleResetView}
          onMouseDown={(e) => e.stopPropagation()}
          title="Reset view"
          aria-label="Reset view"
          className="absolute top-[74px] left-[10px] z-[401] w-[30px] h-[30px] rounded-[10px] bg-[#0b1610]/90 hover:bg-[#1d5e2a] text-white hover:text-[#4ade80] border border-white/25 shadow-lg flex items-center justify-center cursor-pointer transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
