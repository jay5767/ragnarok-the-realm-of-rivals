import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { Camera, ChevronLeft, ChevronRight, Compass, Lock, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { FastStreetViewCanvas } from "./FastStreetViewCanvas";
import { getCachedMapsKey, preloadMapsConfig, resolvePanoId } from "./atlasPreload";

interface LiveStreetCameraProps {
  lat: number;
  lng: number;
  round: number;
  moveMode?: "moving" | "no_move" | "nmpz";
  roadsOnly?: boolean;
  compassNonce?: number;
  resetNonce?: number;
  className?: string;
}

interface ReconPhoto {
  url: string;
}

const BAKED_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined)?.trim() || "";

export function LiveStreetCamera({
  lat,
  lng,
  round,
  moveMode = "moving",
  roadsOnly = true,
  compassNonce = 0,
  resetNonce = 0,
  className = "",
}: LiveStreetCameraProps) {
  const [mapsKey, setMapsKey] = useState<string>(() => getCachedMapsKey() ?? BAKED_MAPS_KEY);
  const [configResolved, setConfigResolved] = useState<boolean>(() => getCachedMapsKey() !== null || Boolean(BAKED_MAPS_KEY));
  const [photos, setPhotos] = useState<ReconPhoto[]>([]);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [loading, setLoading] = useState(!BAKED_MAPS_KEY);
  const [useEmbedFallback, setUseEmbedFallback] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [resolvedPano, setResolvedPano] = useState<string | null>(null);
  const [panoResolving, setPanoResolving] = useState(true);
  const [zoom, setZoom] = useState(1.12);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [reloadNonce, setReloadNonce] = useState(0);
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    setUseEmbedFallback(false);
    setIframeLoaded(false);
    const fallback = window.setTimeout(() => setIframeLoaded(true), 2600);
    return () => window.clearTimeout(fallback);
  }, [lat, lng, round, resetNonce, reloadNonce]);

  useEffect(() => {
    let cancelled = false;
    setResolvedPano(null);
    setPanoResolving(true);
    // Timeout guard so slow metadata lookup never blocks the embed indefinitely
    const guard = window.setTimeout(() => {
      if (!cancelled) setPanoResolving(false);
    }, 1800);
    void resolvePanoId(lat, lng, { roadsOnly })
      .then((pano) => {
        if (cancelled) return;
        setResolvedPano(pano);
        setPanoResolving(false);
      })
      .catch(() => {
        if (!cancelled) setPanoResolving(false);
      })
      .finally(() => {
        window.clearTimeout(guard);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(guard);
    };
  }, [lat, lng, round, roadsOnly]);

  useEffect(() => {
    if (configResolved) return;
    let cancelled = false;
    void preloadMapsConfig().then((key) => {
      if (cancelled) return;
      if (key) setMapsKey(key);
      setConfigResolved(true);
    });
    return () => {
      cancelled = true;
    };
  }, [configResolved]);

  useEffect(() => {
    setZoom(1.12);
    setPan({ x: 0, y: 0 });
    setPhotoIdx(0);
  }, [lat, lng, round, resetNonce]);

  useEffect(() => {
    if (!configResolved || mapsKey) return;
    let cancelled = false;
    setLoading(true);
    const endpoint = `https://en.wikipedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${encodeURIComponent(
      `${lat}|${lng}`
    )}&ggsradius=3500&ggslimit=6&prop=pageimages&piprop=thumbnail&pithumbsize=1280&format=json&origin=*`;

    fetch(endpoint)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Geo photo fetch failed"))))
      .then((data: { query?: { pages?: Record<string, { thumbnail?: { source?: string } }> } }) => {
        if (cancelled) return;
        const pages = Object.values(data.query?.pages ?? {});
        const found = pages
          .map((p) => p.thumbnail?.source)
          .filter((u): u is string => Boolean(u))
          .map((url) => ({ url }));
        setPhotos(found);
      })
      .catch(() => {
        if (!cancelled) setPhotos([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [lat, lng, round, reloadNonce, mapsKey]);

  useEffect(() => {
    const clearDrag = () => {
      dragRef.current = null;
    };
    window.addEventListener("pointerup", clearDrag);
    window.addEventListener("pointercancel", clearDrag);
    window.addEventListener("blur", clearDrag);
    return () => {
      window.removeEventListener("pointerup", clearDrag);
      window.removeEventListener("pointercancel", clearDrag);
      window.removeEventListener("blur", clearDrag);
    };
  }, []);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    const maxPan = (zoom - 1) * 260 + 80;
    setPan({
      x: Math.max(-maxPan, Math.min(maxPan, dragRef.current.px + dx)),
      y: Math.max(-maxPan * 0.6, Math.min(maxPan * 0.6, dragRef.current.py + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    setZoom((z) => Math.max(1, Math.min(2.8, Number((z + delta).toFixed(2)))));
  };

  // For Moving & NMPZ when a Google Maps key is configured, use the official Google Street View Embed
  // (identical HD graphics, native 3D road arrows, and smooth road gliding to WorldGuessr).
  // For No-Move (where road arrows must stay locked) or when no key is available, use FastStreetViewCanvas.
  const shouldUseGlidingEmbed = Boolean(mapsKey) && moveMode !== "no_move";

  if (!shouldUseGlidingEmbed) {
    return (
      <div className={`relative w-full h-full overflow-hidden bg-[#0b0c10] ${className}`}>
        <FastStreetViewCanvas
          lat={lat}
          lng={lng}
          round={round}
          moveMode={moveMode}
          compassNonce={compassNonce}
          resetNonce={resetNonce}
          onFallbackToEmbed={() => setUseEmbedFallback(true)}
        />
        {moveMode !== "moving" && (
          <div className="absolute top-14 left-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/15 px-3 py-1 text-[11px] font-bold text-amber-300 pointer-events-none">
            <Lock className="w-3 h-3" />
            <span>{moveMode === "nmpz" ? "NMPZ (Camera Locked)" : "No Move"}</span>
          </div>
        )}
      </div>
    );
  }

  if (mapsKey) {
    const combinedNonce = reloadNonce + resetNonce + compassNonce;
    const paramOrder =
      combinedNonce % 2 === 0
        ? "heading=0&pitch=0&fov=100&language=en"
        : "language=en&fov=100&heading=0&pitch=0";
    const targetParam = resolvedPano
      ? `pano=${encodeURIComponent(resolvedPano)}`
      : `location=${lat},${lng}`;
    const src = `https://www.google.com/maps/embed/v1/streetview?${targetParam}&key=${encodeURIComponent(
      mapsKey
    )}&${paramOrder}`;
    return (
      <div className={`relative w-full h-full overflow-hidden bg-[#0b0c10] ${className}`}>
        {!panoResolving && (
          <iframe
            key={`${lat}-${lng}-${resolvedPano ?? "loc"}-${combinedNonce}`}
            title="Atlas Drop 360 Street View Camera"
            src={src}
            loading="eager"
            onLoad={() => setIframeLoaded(true)}
            referrerPolicy="no-referrer-when-downgrade"
            allow="accelerometer; gyroscope; autoplay; clipboard-write; encrypted-media; picture-in-picture"
            style={{
              width: "100%",
              height: "calc(100% + 76px)",
              transform: "translateY(-76px)",
            }}
            className={`border-0 transition-opacity duration-300 ${
              moveMode === "nmpz" ? "pointer-events-none" : ""
            } ${iframeLoaded ? "opacity-100" : "opacity-0"}`}
          />
        )}
        {(panoResolving || !iframeLoaded) && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#09150c]/95 pointer-events-none">
            <div className="relative flex items-center justify-center">
              <div className="absolute w-16 h-16 rounded-full border-2 border-[#4ade80]/30 animate-ping" />
              <Compass className="w-12 h-12 text-[#4ade80] animate-spin" style={{ animationDuration: "2.4s" }} />
            </div>
            <span className="text-xs font-bold tracking-wider uppercase text-white/80">
              Dropping into Street View...
            </span>
          </div>
        )}
        {moveMode !== "moving" && (
          <div className="absolute top-14 left-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/15 px-3 py-1 text-[11px] font-bold text-amber-300 pointer-events-none">
            <Lock className="w-3 h-3" />
            <span>{moveMode === "nmpz" ? "NMPZ (Camera Locked)" : "No Move"}</span>
          </div>
        )}
      </div>
    );
  }

  const currentPhoto = photos[photoIdx] ?? null;

  return (
    <div
      className={`relative w-full h-full overflow-hidden bg-[#0d0e12] select-none touch-none cursor-grab active:cursor-grabbing ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
    >
      {loading ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <Camera className="w-6 h-6 text-amber-400 animate-pulse" />
          <span>Connecting live recon camera...</span>
        </div>
      ) : currentPhoto ? (
        <img
          src={currentPhoto.url}
          alt="Recon camera feed"
          draggable={false}
          className="w-full h-full object-cover transition-transform duration-75 ease-out pointer-events-none"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-[var(--muted)] px-6 text-center">
          <Compass className="w-7 h-7 text-amber-400" />
          <span>No ground photo signal at this coordinate — use the Field Telemetry clues below!</span>
        </div>
      )}

      {/* Top HUD */}
      <div className="absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 px-3 py-1 text-[11px] font-semibold text-white pointer-events-none">
        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
        <span>Live Recon Camera · Drag to Pan</span>
      </div>

      {/* Camera Zoom & Angle Controls */}
      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setZoom((z) => Math.min(2.8, Number((z + 0.25).toFixed(2))));
          }}
          aria-label="Zoom in camera"
          className="kn-btn-glass rounded-full p-2 text-white"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))));
          }}
          aria-label="Zoom out camera"
          className="kn-btn-glass rounded-full p-2 text-white"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setZoom(1.12);
            setPan({ x: 0, y: 0 });
          }}
          aria-label="Reset camera"
          className="kn-btn-glass rounded-full p-2 text-white"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        {photos.length > 1 && (
          <div className="inline-flex items-center gap-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 px-2 py-1 text-[11px] text-white font-mono-tabular">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPhotoIdx((i) => (i - 1 + photos.length) % photos.length);
                setPan({ x: 0, y: 0 });
              }}
              aria-label="Previous camera angle"
              className="p-0.5 hover:text-amber-300"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span>
              Cam {photoIdx + 1}/{photos.length}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPhotoIdx((i) => (i + 1) % photos.length);
                setPan({ x: 0, y: 0 });
              }}
              aria-label="Next camera angle"
              className="p-0.5 hover:text-amber-300"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
