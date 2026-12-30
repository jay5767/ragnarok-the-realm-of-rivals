import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { Camera, ChevronLeft, ChevronRight, Compass, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";

interface LiveStreetCameraProps {
  lat: number;
  lng: number;
  round: number;
  className?: string;
}

interface ReconPhoto {
  url: string;
}

const BAKED_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined)?.trim() || "";

export function LiveStreetCamera({ lat, lng, round, className = "" }: LiveStreetCameraProps) {
  const [mapsKey, setMapsKey] = useState(BAKED_MAPS_KEY);
  const [photos, setPhotos] = useState<ReconPhoto[]>([]);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [loading, setLoading] = useState(!BAKED_MAPS_KEY);
  const [zoom, setZoom] = useState(1.12);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [reloadNonce, setReloadNonce] = useState(0);
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    if (BAKED_MAPS_KEY) return;
    let cancelled = false;
    fetch("/api/public-config")
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { googleMapsKey?: string } | null) => {
        if (!cancelled && cfg?.googleMapsKey) {
          setMapsKey(cfg.googleMapsKey.trim());
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setZoom(1.12);
    setPan({ x: 0, y: 0 });
    setPhotoIdx(0);
  }, [lat, lng, round]);

  useEffect(() => {
    if (mapsKey) return;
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

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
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

  if (mapsKey) {
    const paramOrder = reloadNonce % 2 === 0 ? "fov=100&language=en" : "language=en&fov=100";
    const src = `https://www.google.com/maps/embed/v1/streetview?location=${lat},${lng}&key=${encodeURIComponent(
      mapsKey
    )}&${paramOrder}`;
    return (
      <div className={`relative w-full h-full overflow-hidden bg-[#0b0c10] ${className}`}>
        <iframe
          key={`${lat}-${lng}-${reloadNonce}`}
          title="Atlas Drop 360 Street View Camera"
          src={src}
          referrerPolicy="no-referrer-when-downgrade"
          allow="accelerometer; gyroscope; autoplay; clipboard-write; encrypted-media; picture-in-picture"
          className="w-full border-0"
          style={{
            height: "calc(100% + 90px)",
            transform: "translateY(-72px)",
          }}
        />
        <div className="absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 px-3 py-1 text-[11px] font-semibold text-white">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>360° Live Street Camera</span>
        </div>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          title="Reload Street View Camera"
          className="kn-btn-glass absolute top-3 right-3 z-10 rounded-full px-3 py-1.5 text-[11px] font-semibold text-white inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reload Cam</span>
        </button>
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
