import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { GeoPinMarker } from "../geo/WorldGeoMap";

interface AtlasTileMapProps {
  interactive?: boolean;
  selectedPin?: { lat: number; lng: number } | null;
  onSelectPin?: (coords: { lat: number; lng: number }) => void;
  targetPin?: { lat: number; lng: number; label: string } | null;
  hintCircle?: { lat: number; lng: number; radiusKm: number } | null;
  revealPins?: GeoPinMarker[];
  heightClass?: string;
  resizeKey?: string | number | boolean;
  className?: string;
}

function makePinIcon(color: string, label?: string, isTarget = false) {
  const size = isTarget ? 18 : 14;
  const ring = isTarget ? "#ffffff" : "#0e0e10";
  const badge = label
    ? `<div style="position:absolute;left:50%;bottom:${size + 6}px;transform:translateX(-50%);background:rgba(14,14,16,0.9);color:#fff;padding:2px 7px;border-radius:9999px;font-size:10px;font-weight:700;white-space:nowrap;border:1px solid ${color};box-shadow:0 2px 8px rgba(0,0,0,0.4);">${label}</div>`
    : "";
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="position:relative;width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2.5px solid ${ring};box-shadow:0 0 12px ${color};">${badge}</div>`,
  });
}

export function AtlasTileMap({
  interactive = false,
  selectedPin = null,
  onSelectPin,
  targetPin = null,
  hintCircle = null,
  revealPins = [],
  heightClass = "h-[160px]",
  resizeKey,
  className = "",
}: AtlasTileMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectPin);
  onSelectRef.current = onSelectPin;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const lastHintKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [20, 10],
      zoom: 2,
      minZoom: 1,
      maxZoom: 16,
      worldCopyJump: true,
      attributionControl: false,
    });

    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on("click", (e: L.LeafletMouseEvent) => {
      if (!interactiveRef.current || !onSelectRef.current) return;
      const wrapped = e.latlng.wrap();
      onSelectRef.current({ lat: wrapped.lat, lng: wrapped.lng });
    });

    let rafId = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        map.invalidateSize({ animate: false });
      });
    });
    ro.observe(el);

    return () => {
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
    const t = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 320);
    return () => window.clearTimeout(t);
  }, [resizeKey, heightClass]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];

    if (targetPin) {
      const targetLatLng: L.LatLngExpression = [targetPin.lat, targetPin.lng];
      boundsPoints.push(targetLatLng);
      L.marker(targetLatLng, {
        icon: makePinIcon("#10b981", targetPin.label, true),
        interactive: false,
      }).addTo(group);

      for (const pin of revealPins) {
        const pinLatLng: L.LatLngExpression = [pin.lat, pin.lng];
        boundsPoints.push(pinLatLng);
        const color = pin.isSelf ? "#ff8a00" : "#5b8def";
        L.polyline([pinLatLng, targetLatLng], {
          color,
          weight: 2,
          dashArray: "5 5",
          opacity: 0.85,
        }).addTo(group);
        L.marker(pinLatLng, {
          icon: makePinIcon(
            color,
            `${pin.nickname}${typeof pin.distanceKm === "number" ? ` · ${pin.distanceKm} km` : ""}`
          ),
          interactive: false,
        }).addTo(group);
      }

      if (boundsPoints.length >= 2) {
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [44, 44], maxZoom: 6 });
      } else {
        map.setView(targetLatLng, 4);
      }
      return;
    }

    if (!hintCircle) {
      lastHintKeyRef.current = null;
    } else {
      const circle = L.circle([hintCircle.lat, hintCircle.lng], {
        radius: hintCircle.radiusKm * 1000,
        color: "#2563eb",
        weight: 2,
        opacity: 0.85,
        fillColor: "#3b82f6",
        fillOpacity: 0.24,
        interactive: false,
      }).addTo(group);

      const hintKey = `${hintCircle.lat.toFixed(3)},${hintCircle.lng.toFixed(3)},${hintCircle.radiusKm}`;
      if (lastHintKeyRef.current !== hintKey) {
        lastHintKeyRef.current = hintKey;
        try {
          map.fitBounds(circle.getBounds(), { padding: [20, 20], maxZoom: 5, animate: true });
        } catch {
          // ignore if map size is 0 during mount
        }
      }
    }

    if (selectedPin) {
      L.marker([selectedPin.lat, selectedPin.lng], {
        icon: makePinIcon("#ff8a00"),
        interactive: false,
      }).addTo(group);
    }
  }, [selectedPin, targetPin, revealPins, hintCircle]);

  return (
    <div
      ref={containerRef}
      className={`w-full rounded-lg overflow-hidden border border-white/15 bg-[#8fd3f4] ${heightClass} ${className}`}
      style={{ cursor: interactive ? "crosshair" : "grab" }}
    />
  );
}
