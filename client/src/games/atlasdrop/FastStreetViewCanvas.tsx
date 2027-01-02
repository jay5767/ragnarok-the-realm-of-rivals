import { useEffect, useRef, useState } from "react";
import { Compass } from "lucide-react";
import {
  fetchPanoMeta,
  getDecodedTileFromMemory,
  loadAndCacheTileImage,
  preloadRoadNeighbors,
  prefetchPanoBaseTiles,
  resolvePanoId,
  streetViewTileUrl,
  type PanoMetadata,
  type RoadLink,
  type TilePatch,
} from "./atlasPreload";

interface FastStreetViewCanvasProps {
  lat: number;
  lng: number;
  round: number;
  moveMode: "moving" | "no_move" | "nmpz";
  compassNonce: number;
  resetNonce: number;
  onFallbackToEmbed: () => void;
  className?: string;
}

interface TextureRec {
  tex: WebGLTexture;
  patch: TilePatch;
  lastUse: number;
}

interface LivePano {
  meta: PanoMetadata;
  headingRad: number;
  tiles: Array<Map<string, TextureRec>>;
  inflight: Set<string>;
}

const PI = Math.PI;
const TAU = 2 * PI;
const D2R = PI / 180;
const PITCH_LIMIT = 1.48;
const FOV_MIN = 0.24;
const FOV_MAX = 1.48;
const DEFAULT_FOV = 1.12;
const MOVE_TRANSITION_MS = 340;

function wrapPi(a: number): number {
  return (((a + PI) % TAU) + TAU) % TAU - PI;
}

function clampPitch(p: number): number {
  return Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, p));
}

function isTypingTarget(el: EventTarget | null): boolean {
  const t = el as HTMLElement | null;
  if (!t) return false;
  return (
    t.tagName === "INPUT" ||
    t.tagName === "TEXTAREA" ||
    t.tagName === "SELECT" ||
    t.isContentEditable
  );
}

const VS_SRC = `
attribute vec2 a;
uniform vec4 uAng;
uniform vec2 uUV;
uniform mat4 uVP;
uniform float uYawOff;
varying vec2 vUV;
void main() {
  float th = mix(uAng.x, uAng.y, a.x);
  float ph = mix(uAng.z, uAng.w, a.y);
  float tw = th + uYawOff;
  vec3 dir = vec3(cos(ph) * sin(tw), sin(ph), -cos(ph) * cos(tw));
  vUV = a * uUV;
  gl_Position = uVP * vec4(dir, 1.0);
}
`;

const FS_SRC = `
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
varying vec2 vUV;
void main() {
  gl_FragColor = vec4(texture2D(uTex, vUV).rgb, uAlpha);
}
`;

export function FastStreetViewCanvas({
  lat,
  lng,
  round,
  moveMode,
  compassNonce,
  resetNonce,
  onFallbackToEmbed,
  className = "",
}: FastStreetViewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  const [movingStep, setMovingStep] = useState(false);
  const [navLinks, setNavLinks] = useState<Array<{ link: RoadLink; relDeg: number }>>([]);
  const [roadTapFx, setRoadTapFx] = useState<{ x: number; y: number; key: number } | null>(null);

  const moveModeRef = useRef(moveMode);
  moveModeRef.current = moveMode;
  const fallbackRef = useRef(onFallbackToEmbed);
  fallbackRef.current = onFallbackToEmbed;

  const engineApiRef = useRef<{
    faceNorth: () => void;
    resetOrigin: () => void;
    stepToPano: (panoId: string, preferredHeadingDeg?: number) => void;
    stepDirection: (backwards: boolean) => void;
  } | null>(null);

  useEffect(() => {
    if (compassNonce > 0) {
      engineApiRef.current?.faceNorth();
    }
  }, [compassNonce]);

  useEffect(() => {
    if (resetNonce > 0) {
      engineApiRef.current?.resetOrigin();
    }
  }, [resetNonce]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) {
      fallbackRef.current();
      return;
    }

    let destroyed = false;
    let rafId = 0;

    function compile(type: number, src: string): WebGLShader {
      const s = gl!.createShader(type)!;
      gl!.shaderSource(s, src);
      gl!.compileShader(s);
      if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) {
        throw new Error(gl!.getShaderInfoLog(s) || "shader compile error");
      }
      return s;
    }

    let prog: WebGLProgram;
    try {
      const vs = compile(gl.VERTEX_SHADER, VS_SRC);
      const fs = compile(gl.FRAGMENT_SHADER, FS_SRC);
      prog = gl.createProgram()!;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(prog) || "program link error");
      }
      gl.detachShader(prog, vs);
      gl.deleteShader(vs);
      gl.detachShader(prog, fs);
      gl.deleteShader(fs);
    } catch {
      fallbackRef.current();
      return;
    }

    gl.useProgram(prog);
    const locA = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(locA);
    const uAng = gl.getUniformLocation(prog, "uAng");
    const uUV = gl.getUniformLocation(prog, "uUV");
    const uVP = gl.getUniformLocation(prog, "uVP");
    const uYawOff = gl.getUniformLocation(prog, "uYawOff");
    const uTex = gl.getUniformLocation(prog, "uTex");
    const uAlpha = gl.getUniformLocation(prog, "uAlpha");
    gl.uniform1i(uTex, 0);
    gl.uniform1f(uAlpha, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(0.035, 0.082, 0.047, 1);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const aniso =
      gl.getExtension("EXT_texture_filter_anisotropic") ||
      gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic");
    const anisoMax = aniso ? Math.min(8, Number(gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4)) : 0;

    // Shared sphere-patch grid meshes
    const meshes = new Map<number, { vb: WebGLBuffer; ib: WebGLBuffer; count: number }>();
    function meshForZoom(z: number) {
      const n = z <= 1 ? 24 : z === 2 ? 14 : 8;
      const existing = meshes.get(n);
      if (existing) return existing;
      const verts = new Float32Array((n + 1) * (n + 1) * 2);
      let vi = 0;
      for (let j = 0; j <= n; j++) {
        for (let i = 0; i <= n; i++) {
          verts[vi++] = i / n;
          verts[vi++] = j / n;
        }
      }
      const idx = new Uint16Array(n * n * 6);
      let ii = 0;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const p = j * (n + 1) + i;
          idx[ii++] = p;
          idx[ii++] = p + 1;
          idx[ii++] = p + n + 1;
          idx[ii++] = p + 1;
          idx[ii++] = p + n + 2;
          idx[ii++] = p + n + 1;
        }
      }
      const vb = gl!.createBuffer()!;
      gl!.bindBuffer(gl!.ARRAY_BUFFER, vb);
      gl!.bufferData(gl!.ARRAY_BUFFER, verts, gl!.STATIC_DRAW);
      const ib = gl!.createBuffer()!;
      gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, ib);
      gl!.bufferData(gl!.ELEMENT_ARRAY_BUFFER, idx, gl!.STATIC_DRAW);
      const created = { vb, ib, count: idx.length };
      meshes.set(n, created);
      return created;
    }

    // View state
    let cssW = 1;
    let cssH = 1;
    let aspect = 1;
    let yaw = 0;
    let pitch = 0;
    let fov = DEFAULT_FOV;
    let fovTarget = DEFAULT_FOV;
    let vYaw = 0;
    let vPitch = 0;
    let dirty = true;
    let drawCounter = 0;
    let lastPublishedYaw = NaN;

    const livePanos = new Map<string, LivePano>();
    let currentPano: LivePano | null = null;
    let transitionState: {
      outgoing: LivePano;
      incoming: LivePano;
      startAt: number;
      startFov: number;
    } | null = null;
    let originMeta: PanoMetadata | null = null;
    let isStepping = false;
    let notifiedReady = false;

    const vpMat = new Float32Array(16);

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = Math.max(1, canvas!.clientWidth || window.innerWidth);
      cssH = Math.max(1, canvas!.clientHeight || window.innerHeight);
      const w = Math.round(cssW * dpr);
      const h = Math.round(cssH * dpr);
      if (canvas!.width !== w) canvas!.width = w;
      if (canvas!.height !== h) canvas!.height = h;
      aspect = w / h;
      gl!.viewport(0, 0, w, h);
      dirty = true;
    }

    function updateMatrices(renderFov: number) {
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const R0 = cy, R1 = 0, R2 = sy;
      const U0 = -sp * sy, U1 = cp, U2 = sp * cy;
      const F0 = cp * sy, F1 = sp, F2 = -cp * cy;

      const f = 1 / Math.tan(renderFov / 2);
      const sx = f / Math.max(0.25, aspect);
      const syProj = f;
      const near = 0.05;
      const far = 10;
      const nf = near - far;
      const pz = (far + near) / nf;
      const pw = (2 * far * near) / nf;

      vpMat[0] = R0 * sx; vpMat[4] = R1 * sx; vpMat[8] = R2 * sx; vpMat[12] = 0;
      vpMat[1] = U0 * syProj; vpMat[5] = U1 * syProj; vpMat[9] = U2 * syProj; vpMat[13] = 0;
      vpMat[2] = -F0 * pz; vpMat[6] = -F1 * pz; vpMat[10] = -F2 * pz; vpMat[14] = pw;
      vpMat[3] = F0; vpMat[7] = F1; vpMat[11] = F2; vpMat[15] = 0;
    }

    function camForwardInImageFrame(p: LivePano): [number, number, number] {
      const wYaw = yaw - p.headingRad;
      const cp = Math.cos(pitch);
      return [cp * Math.sin(wYaw), Math.sin(pitch), -cp * Math.cos(wYaw)];
    }

    function isPatchVisible(patch: TilePatch, fwd: [number, number, number]): boolean {
      const halfCone = Math.atan(Math.tan(fov / 2) * Math.hypot(aspect, 1));
      const dot = patch.dir[0] * fwd[0] + patch.dir[1] * fwd[1] + patch.dir[2] * fwd[2];
      return dot >= Math.cos(Math.min(PI, halfCone + patch.rad));
    }

    function ensureLivePano(meta: PanoMetadata): LivePano {
      const existing = livePanos.get(meta.pano);
      if (existing) return existing;
      const lp: LivePano = {
        meta,
        headingRad: meta.headingDeg * D2R,
        tiles: Array.from({ length: meta.layout.maxZ + 1 }, () => new Map()),
        inflight: new Set(),
      };
      livePanos.set(meta.pano, lp);
      return lp;
    }

    function uploadTileTexture(lp: LivePano, patch: TilePatch, img: HTMLImageElement) {
      if (destroyed) return;
      if (lp.tiles[patch.z]?.has(patch.key)) return;
      const tex = gl!.createTexture();
      if (!tex) return;
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR_MIPMAP_LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
      if (aniso && anisoMax > 1) {
        gl!.texParameterf(gl!.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisoMax);
      }
      try {
        gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, img);
        gl!.generateMipmap(gl!.TEXTURE_2D);
      } catch {
        gl!.deleteTexture(tex);
        return;
      }
      lp.tiles[patch.z]?.set(patch.key, { tex, patch, lastUse: drawCounter });
      dirty = true;
    }

    function schedulePanoTiles(lp: LivePano) {
      const maxDesiredZ = Math.min(
        lp.meta.layout.maxZ,
        fov < 0.72 ? 4 : 3
      );
      const fwd = camForwardInImageFrame(lp);

      for (let z = 0; z <= maxDesiredZ; z++) {
        const patches = lp.meta.layout.meta[z] || [];
        for (const patch of patches) {
          if (z >= 3 && !isPatchVisible(patch, fwd)) continue;
          if (lp.tiles[z]?.has(patch.key) || lp.inflight.has(patch.key)) continue;

          const url = streetViewTileUrl(lp.meta.pano, patch.z, patch.x, patch.y);
          const memImg = getDecodedTileFromMemory(url);
          if (memImg) {
            uploadTileTexture(lp, patch, memImg);
            continue;
          }

          lp.inflight.add(patch.key);
          void loadAndCacheTileImage(url).then((img) => {
            lp.inflight.delete(patch.key);
            if (img && !destroyed) {
              uploadTileTexture(lp, patch, img);
            }
          });
        }
      }
    }

    function syncRoadUi(meta: PanoMetadata) {
      if (destroyed) return;
      const yawDeg = (((yaw / D2R) % 360) + 360) % 360;
      const items = meta.links.map((link) => {
        const rel = (((link.heading - yawDeg + 540) % 360) - 180);
        return { link, relDeg: rel };
      });
      setNavLinks(items);
    }

    function drawPano(lp: LivePano, alpha: number) {
      gl!.uniform1f(uYawOff, lp.headingRad);
      gl!.uniform1f(uAlpha, alpha);
      for (let z = 0; z < lp.tiles.length; z++) {
        const mapAtZ = lp.tiles[z];
        if (!mapAtZ || mapAtZ.size === 0) continue;
        const mesh = meshForZoom(z);
        gl!.bindBuffer(gl!.ARRAY_BUFFER, mesh.vb);
        gl!.vertexAttribPointer(locA, 2, gl!.FLOAT, false, 0, 0);
        gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, mesh.ib);
        for (const rec of mapAtZ.values()) {
          rec.lastUse = drawCounter;
          gl!.bindTexture(gl!.TEXTURE_2D, rec.tex);
          gl!.uniform4fv(uAng, rec.patch.ang);
          gl!.uniform2fv(uUV, rec.patch.uv);
          gl!.drawElements(gl!.TRIANGLES, mesh.count, gl!.UNSIGNED_SHORT, 0);
        }
      }
    }

    function trimUnusedPanos(keepId: string) {
      if (livePanos.size <= 10) return;
      for (const [id, lp] of livePanos.entries()) {
        if (id === keepId || id === originMeta?.pano) continue;
        for (const lvl of lp.tiles) {
          for (const rec of lvl.values()) gl!.deleteTexture(rec.tex);
          lvl.clear();
        }
        livePanos.delete(id);
        if (livePanos.size <= 8) break;
      }
    }

    async function activatePano(meta: PanoMetadata, keepYaw = false) {
      if (destroyed) return;
      const incoming = ensureLivePano(meta);
      if (!keepYaw) {
        yaw = meta.headingDeg * D2R;
        pitch = 0;
        fov = DEFAULT_FOV;
        fovTarget = DEFAULT_FOV;
      }

      // Immediately hydrate z=0/1 base tiles from memory or network before transition
      const z0Patch = meta.layout.meta[0]?.[0];
      if (z0Patch && !incoming.tiles[0]?.has(z0Patch.key)) {
        const z0Url = streetViewTileUrl(meta.pano, 0, 0, 0);
        const cachedZ0 = getDecodedTileFromMemory(z0Url);
        if (cachedZ0) {
          uploadTileTexture(incoming, z0Patch, cachedZ0);
        } else {
          const loaded = await loadAndCacheTileImage(z0Url);
          if (loaded && !destroyed) uploadTileTexture(incoming, z0Patch, loaded);
        }
      }
      if (destroyed) return;

      if (currentPano && currentPano.meta.pano !== meta.pano) {
        transitionState = {
          outgoing: currentPano,
          incoming,
          startAt: performance.now(),
          startFov: fov,
        };
      }
      currentPano = incoming;
      schedulePanoTiles(incoming);
      syncRoadUi(meta);
      dirty = true;
      trimUnusedPanos(meta.pano);

      if (!notifiedReady && (incoming.tiles[0]?.size ?? 0) > 0) {
        notifiedReady = true;
        setReady(true);
      }

      // Preload next 2 hops along connected road links into storage!
      if (moveModeRef.current === "moving") {
        void preloadRoadNeighbors(meta, yaw);
      }
    }

    async function stepToPano(targetPanoId: string, preferredHeadingDeg?: number) {
      if (destroyed || moveModeRef.current !== "moving" || isStepping) return;
      isStepping = true;
      setMovingStep(true);
      try {
        const [meta] = await Promise.all([
          fetchPanoMeta(targetPanoId),
          prefetchPanoBaseTiles(targetPanoId, 1),
        ]);
        if (!meta || destroyed) return;
        if (typeof preferredHeadingDeg === "number" && Number.isFinite(preferredHeadingDeg)) {
          // Gently align towards travel heading while keeping user orientation mostly steady
          const diff = wrapPi(preferredHeadingDeg * D2R - yaw);
          if (Math.abs(diff) > 1.2) {
            yaw = preferredHeadingDeg * D2R;
          }
        }
        await activatePano(meta, true);
      } finally {
        isStepping = false;
        if (!destroyed) setMovingStep(false);
      }
    }

    function pickBestLink(targetHeadingDeg: number, maxAngleDiffDeg = 85): RoadLink | null {
      const links = currentPano?.meta.links ?? [];
      let best: RoadLink | null = null;
      let bestDiff = maxAngleDiffDeg;
      for (const link of links) {
        const diff = Math.abs((((link.heading - targetHeadingDeg + 540) % 360) - 180));
        if (diff <= bestDiff) {
          bestDiff = diff;
          best = link;
        }
      }
      return best;
    }

    function stepDirection(backwards: boolean) {
      if (!currentPano || moveModeRef.current !== "moving") return;
      const yawDeg = (((yaw / D2R) % 360) + 360) % 360;
      const targetDeg = backwards ? (yawDeg + 180) % 360 : yawDeg;
      const best = pickBestLink(targetDeg, 90);
      if (best) {
        void stepToPano(best.pano, backwards ? undefined : best.heading);
      }
    }

    engineApiRef.current = {
      faceNorth: () => {
        yaw = 0;
        pitch = 0;
        vYaw = 0;
        vPitch = 0;
        dirty = true;
        if (currentPano) syncRoadUi(currentPano.meta);
      },
      resetOrigin: () => {
        if (!originMeta) return;
        yaw = originMeta.headingDeg * D2R;
        pitch = 0;
        fov = DEFAULT_FOV;
        fovTarget = DEFAULT_FOV;
        vYaw = 0;
        vPitch = 0;
        void activatePano(originMeta, false);
      },
      stepToPano: (id, hd) => void stepToPano(id, hd),
      stepDirection,
    };

    // Initial location resolution
    let fallbackTimer = window.setTimeout(() => {
      if (!notifiedReady && !destroyed) {
        fallbackRef.current();
      }
    }, 6500);

    (async () => {
      const pano = await resolvePanoId(lat, lng);
      if (!pano || destroyed) {
        if (!destroyed) fallbackRef.current();
        return;
      }
      const meta = await fetchPanoMeta(pano);
      if (!meta || destroyed) {
        if (!destroyed) fallbackRef.current();
        return;
      }
      originMeta = meta;
      await activatePano(meta, false);
      if (!notifiedReady && !destroyed) {
        fallbackRef.current();
      }
    })().catch(() => {
      if (!destroyed) fallbackRef.current();
    });

    // Pointer drag & wheel interactions
    let dragActive = false;
    let pointerDownPos = { x: 0, y: 0, time: 0 };
    let lastPos = { x: 0, y: 0 };
    let didPan = false;
    const activeTouches = new Map<number, { x: number; y: number }>();
    let pinchPrevDist: number | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (moveModeRef.current === "nmpz") return;
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouches.size === 2) {
        const pts = Array.from(activeTouches.values());
        pinchPrevDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        dragActive = false;
        return;
      }
      dragActive = true;
      didPan = false;
      vYaw = 0;
      vPitch = 0;
      pointerDownPos = { x: e.clientX, y: e.clientY, time: performance.now() };
      lastPos = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture?.(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (moveModeRef.current === "nmpz") return;
      if (activeTouches.has(e.pointerId)) {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (activeTouches.size === 2) {
        const pts = Array.from(activeTouches.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (pinchPrevDist && dist > 0) {
          fovTarget = Math.max(FOV_MIN, Math.min(FOV_MAX, fovTarget * (pinchPrevDist / dist)));
          dirty = true;
        }
        pinchPrevDist = dist;
        return;
      }
      if (!dragActive) return;
      const dx = e.clientX - lastPos.x;
      const dy = e.clientY - lastPos.y;
      lastPos = { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) {
        didPan = true;
      }
      const radPerPx = (fov / Math.max(300, cssH)) * 1.15;
      yaw = wrapPi(yaw - dx * radPerPx);
      pitch = clampPitch(pitch + dy * radPerPx);
      vYaw = -dx * radPerPx * 0.45;
      vPitch = dy * radPerPx * 0.45;
      dirty = true;
    };

    const onPointerUp = (e: PointerEvent) => {
      activeTouches.delete(e.pointerId);
      if (activeTouches.size < 2) pinchPrevDist = null;
      if (!dragActive) return;
      dragActive = false;

      // Single quick click/touch on bottom road half -> glide along nearest link in that direction
      if (
        !didPan &&
        moveModeRef.current === "moving" &&
        currentPano &&
        performance.now() - pointerDownPos.time < 380
      ) {
        const rect = canvas.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
        if (relY > 0.44) {
          const clickYawDeg =
            ((((yaw + relX * fov * aspect) / D2R) % 360) + 360) % 360;
          const link = pickBestLink(clickYawDeg, 85);
          if (link) {
            setRoadTapFx({
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
              key: Date.now(),
            });
            window.setTimeout(() => setRoadTapFx(null), 380);
            void stepToPano(link.pano, link.heading);
          }
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (moveModeRef.current === "nmpz") return;
      e.preventDefault();
      const step = Math.sign(e.deltaY) * 0.14;
      fovTarget = Math.max(FOV_MIN, Math.min(FOV_MAX, fovTarget + step));
      dirty = true;
    };

    const heldKeys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === "w" || k === "arrowup") {
        if (moveModeRef.current === "moving") {
          e.preventDefault();
          stepDirection(false);
        }
      } else if (k === "s" || k === "arrowdown") {
        if (moveModeRef.current === "moving") {
          e.preventDefault();
          stepDirection(true);
        }
      } else if (k === "a" || k === "d" || k === "arrowleft" || k === "arrowright") {
        if (moveModeRef.current !== "nmpz") {
          heldKeys.add(k);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys.delete(e.key.toLowerCase());
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", resize);
    resize();

    const frame = () => {
      if (destroyed) return;

      if (moveModeRef.current !== "nmpz") {
        if (heldKeys.has("a") || heldKeys.has("arrowleft")) {
          yaw = wrapPi(yaw - 0.036);
          dirty = true;
        }
        if (heldKeys.has("d") || heldKeys.has("arrowright")) {
          yaw = wrapPi(yaw + 0.036);
          dirty = true;
        }
        if (!dragActive && (Math.abs(vYaw) > 0.0004 || Math.abs(vPitch) > 0.0004)) {
          yaw = wrapPi(yaw + vYaw);
          pitch = clampPitch(pitch + vPitch);
          vYaw *= 0.86;
          vPitch *= 0.86;
          dirty = true;
        }
        if (Math.abs(fovTarget - fov) > 0.001) {
          fov += (fovTarget - fov) * 0.25;
          dirty = true;
        }
      }

      let eased = 1;
      let fadeAlpha = 1;
      if (transitionState) {
        const elapsed = performance.now() - transitionState.startAt;
        const t = Math.min(1, elapsed / MOVE_TRANSITION_MS);
        eased = 1 - Math.pow(1 - t, 3);
        fadeAlpha = eased;
        dirty = true;
        if (t >= 1) {
          transitionState = null;
        }
      }

      if (dirty && currentPano) {
        drawCounter++;
        gl!.clear(gl!.COLOR_BUFFER_BIT);

        if (transitionState) {
          const outFov = Math.max(FOV_MIN, transitionState.startFov * (1 - 0.24 * eased));
          updateMatrices(outFov);
          gl!.uniformMatrix4fv(uVP, false, vpMat);
          gl!.disable(gl!.BLEND);
          drawPano(transitionState.outgoing, 1);

          const inFov = Math.min(FOV_MAX, fov * (1 + 0.1 * (1 - eased)));
          updateMatrices(inFov);
          gl!.uniformMatrix4fv(uVP, false, vpMat);
          gl!.enable(gl!.BLEND);
          gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA);
          drawPano(transitionState.incoming, fadeAlpha);
          gl!.disable(gl!.BLEND);
          gl!.uniform1f(uAlpha, 1);
        } else {
          updateMatrices(fov);
          gl!.uniformMatrix4fv(uVP, false, vpMat);
          gl!.disable(gl!.BLEND);
          drawPano(currentPano, 1);
        }

        schedulePanoTiles(currentPano);

        const deg = Math.round((((yaw / D2R) % 360) + 360) % 360);
        if (deg !== lastPublishedYaw) {
          lastPublishedYaw = deg;
          syncRoadUi(currentPano.meta);
        }

        if (!notifiedReady && (currentPano.tiles[0]?.size ?? 0) > 0) {
          notifiedReady = true;
          setReady(true);
        }
        dirty = false;
      }

      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);

    return () => {
      destroyed = true;
      window.clearTimeout(fallbackTimer);
      cancelAnimationFrame(rafId);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", resize);
      for (const lp of livePanos.values()) {
        for (const lvl of lp.tiles) {
          for (const rec of lvl.values()) gl.deleteTexture(rec.tex);
          lvl.clear();
        }
      }
      livePanos.clear();
      for (const m of meshes.values()) {
        gl.deleteBuffer(m.vb);
        gl.deleteBuffer(m.ib);
      }
      meshes.clear();
      gl.deleteProgram(prog);
      const lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      engineApiRef.current = null;
    };
  }, [lat, lng, round]);

  return (
    <div className={`relative w-full h-full overflow-hidden bg-[#09150c] ${className}`}>
      <canvas
        ref={canvasRef}
        className={`block w-full h-full touch-none ${
          moveMode === "nmpz" ? "pointer-events-none cursor-default" : "cursor-grab active:cursor-grabbing"
        }`}
      />

      {roadTapFx && (
        <div
          key={roadTapFx.key}
          aria-hidden="true"
          style={{ left: roadTapFx.x, top: roadTapFx.y }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20"
        >
          <span className="block w-12 h-6 rounded-full border-2 border-[#4ade80] bg-[#4ade80]/25 animate-ping shadow-[0_0_16px_rgba(74,222,128,0.75)]" />
        </div>
      )}

      {!ready && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#09150c]/95 pointer-events-none">
          <div className="relative flex items-center justify-center">
            <div className="absolute w-16 h-16 rounded-full border-2 border-[#4ade80]/30 animate-ping" />
            <Compass className="w-12 h-12 text-[#4ade80] animate-spin" style={{ animationDuration: "2.2s" }} />
          </div>
          <span className="text-xs font-bold tracking-wider uppercase text-white/80">
            Pre-caching Street View & Roads...
          </span>
        </div>
      )}

      {/* WorldGuessr / Google Street View Flat Perspective Road Chevrons */}
      {ready && moveMode === "moving" && navLinks.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-20 sm:bottom-10 z-20 flex items-center justify-center">
          <div className="relative w-52 h-24 sm:w-72 sm:h-32">
            {navLinks.map(({ link, relDeg }) => {
              const rad = (relDeg - 90) * D2R;
              const rx = Math.cos(rad) * 42 + 50;
              const ry = Math.sin(rad) * 34 + 54;
              return (
                <button
                  key={link.pano}
                  type="button"
                  disabled={movingStep}
                  onMouseDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    engineApiRef.current?.stepToPano(link.pano, link.heading);
                  }}
                  title="Travel along road (or press W / Up Arrow)"
                  aria-label={`Travel direction ${Math.round(link.heading)} degrees`}
                  style={{
                    left: `${rx}%`,
                    top: `${ry}%`,
                    transform: `translate(-50%, -50%) perspective(240px) rotateX(56deg) rotate(${Math.round(relDeg)}deg)`,
                  }}
                  className="pointer-events-auto absolute w-12 h-12 flex items-center justify-center text-white/90 hover:text-white transition-transform duration-150 hover:scale-125 active:scale-95 cursor-pointer drop-shadow-[0_4px_8px_rgba(0,0,0,0.85)]"
                >
                  <svg viewBox="0 0 36 36" className="w-10 h-10" aria-hidden="true">
                    <path
                      d="M7 23 L18 11 L29 23"
                      fill="none"
                      stroke="rgba(0,0,0,0.55)"
                      strokeWidth="7.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M7 23 L18 11 L29 23"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
