/**
 * The homepage hero: a dithered field of slow drifting waves with a face worked into it.
 *
 * Every cell gets a brightness between 0 and 1 and is drawn as a dot when it beats the
 * Bayer threshold (see dither.ts). Outside the face, brightness comes from the waves,
 * strongest on the right so the text on the left stays calm. Inside the face it comes
 * mostly from the portrait map, with a little of the waves left in so it moves with the
 * rest; a faint halo of quieter waves around the head lets the silhouette read.
 *
 * The portrait map (public/images/face.png, built by scripts/portrait/face.py --head) is the
 * head only, cut along the jawline. It stores a
 * region code per pixel (value / 30): skin, shadow, hair, feature lines and so on. The
 * dots are close in colour to the background (subtle by design), lighter than it in light
 * mode and darker in dark mode, so each theme picks the table that keeps the face a
 * positive image: light dots where the face is lit, dark dots where it's in shadow.
 *
 * Motion: the field resolves in on load and the face emerges just after; the pointer
 * brings out the face (and brightens the waves) around it. With reduced motion on, it
 * draws one still frame. Rendering pauses off screen and in hidden tabs.
 */
import { ditherInto, parseColor } from "./dither";

//                     out  skin  mid   dark  edge  hair  hairEdge  line  softShadow
const LIT_FACE = [0, 0.55, 0.18, 0.02, 0.7, 0.12, 0.5, 0.0, 0.34]; // light dots
const SHADED_FACE = [0, 0.1, 0.55, 0.95, 0.6, 0.55, 0.6, 0.85, 0.3]; // dark dots

interface Options {
  /** CSS pixels per dither cell. */
  cell?: number;
  /** CSS custom property holding the dot colour. */
  colorVar?: string;
  /** Portrait map URL and the element whose box the face is fitted into. */
  face?: {
    src: string;
    slot: HTMLElement;
    /** On wide screens the head is at most FACE_SCALE × this element's height (the hero
     * text) and is centred on it vertically. */
    match?: HTMLElement;
  };
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** Separable box blur of a w×h grid, used for the soft halo around the face. */
function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[y * w + Math.min(w - 1, Math.max(0, x + k))];
      tmp[y * w + x] = sum / (2 * r + 1);
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
      out[y * w + x] = sum / (2 * r + 1);
    }
  }
  return out;
}

export async function startHero(canvas: HTMLCanvasElement, { cell = 4, colorVar = "--hero-dot", face }: Options = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const map = face ? await loadImage(face.src) : null;

  const root = document.documentElement;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  let rgb = parseColor("#000");
  let image = ctx.createImageData(1, 1);
  let visible = true;
  let frame = 0;
  let last = 0;

  // Per-cell face data, rebuilt on resize (codes, halo) and on theme change (density).
  let codes = new Uint8Array(0);
  let faceValue = new Float32Array(0);
  let faceMask = new Float32Array(0); // 1 inside the head
  let halo = new Float32Array(0); // soft falloff around it

  const pointer = { x: -999, y: -999, tx: -999, ty: -999, strength: 0, target: 0 };

  const readTheme = () => {
    rgb = parseColor(getComputedStyle(canvas).getPropertyValue(colorVar).trim() || "#000");
    // Light mode's dots are lighter than the background, dark mode's are darker.
    const table = root.classList.contains("dark") ? SHADED_FACE : LIT_FACE;
    for (let i = 0; i < codes.length; i++) faceValue[i] = table[codes[i]] ?? 0;
  };

  const layout = () => {
    const w = Math.max(1, Math.ceil(canvas.clientWidth / cell));
    const h = Math.max(1, Math.ceil(canvas.clientHeight / cell));
    canvas.width = w;
    canvas.height = h;
    image = ctx.createImageData(w, h);
    codes = new Uint8Array(w * h);
    faceValue = new Float32Array(w * h);
    faceMask = new Float32Array(w * h);
    halo = new Float32Array(w * h);
    if (!map || !face) return;

    // Place the head, in cell coordinates. On wide screens it sits in the slot's column
    // (right of the text, allowed a little wider than the slot), at most FACE_SCALE times
    // the hero text's height and centred on it vertically, so it stays in proportion to
    // the text on big screens. On phones it fits inside the slot above the text.
    const c = canvas.getBoundingClientRect();
    const s = face.slot.getBoundingClientRect();
    const aspect = map.width / map.height;
    const wide = c.width >= 768;
    const MARGIN = 48; // minimum gap above and below the head on wide screens
    const FACE_SCALE = 1.33; // max head height relative to the hero text
    const m = face.match?.getBoundingClientRect();
    const roomH = c.height - 2 * MARGIN;
    const maxH = wide ? (m ? Math.min(m.height * FACE_SCALE, roomH) : roomH) : s.height;
    const centreY = m ? m.top - c.top + m.height / 2 : c.height / 2;
    const top = wide ? Math.min(Math.max(centreY - maxH / 2, MARGIN), c.height - MARGIN - maxH) : s.top - c.top;
    const maxW = wide ? s.width * 1.2 : s.width;
    const fh = Math.floor(Math.min(maxH, maxW / aspect) / cell);
    const fw = Math.round(fh * aspect);
    if (fh < 10) return;
    const x0 = Math.round((s.left - c.left + s.width / 2) / cell - fw / 2);
    const y0 = Math.round((top + (maxH - fh * cell) / 2) / cell);

    const sample = document.createElement("canvas");
    sample.width = fw;
    sample.height = fh;
    const sctx = sample.getContext("2d", { willReadFrequently: true })!;
    sctx.imageSmoothingEnabled = false;
    sctx.drawImage(map, 0, 0, fw, fh);
    const data = sctx.getImageData(0, 0, fw, fh).data;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const gx = x0 + x;
        const gy = y0 + y;
        if (gx < 0 || gy < 0 || gx >= w || gy >= h) continue;
        const code = Math.round(data[(y * fw + x) * 4] / 30);
        codes[gy * w + gx] = code;
        faceMask[gy * w + gx] = code ? 1 : 0;
      }
    }
    halo = boxBlur(faceMask, w, h, Math.max(2, Math.round(fh / 14)));
  };

  const draw = (now: number) => {
    const t = reducedMotion ? 0 : (now - start) / 1000;
    const { width: w, height: h } = canvas;
    const ease = (p: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);
    const fieldIn = reducedMotion ? 1 : ease(t / 1.2); // waves resolve in…
    const faceIn = reducedMotion ? 1 : ease((t - 0.5) / 1.2); // …then the face emerges

    pointer.x += (pointer.tx - pointer.x) * 0.12;
    pointer.y += (pointer.ty - pointer.y) * 0.12;
    pointer.strength += (pointer.target - pointer.strength) * 0.08;
    const radius = Math.max(w, h) * 0.12;

    ditherInto(image, rgb, (x, y) => {
      const i = y * w + x;
      const waves =
        Math.sin(x * 0.045 + t * 0.35) + Math.sin(y * 0.07 - t * 0.25) + Math.sin((x + y) * 0.03 + t * 0.2);
      const wave01 = (waves + 3) / 6;
      const u = x / w;
      const ramp = u * u * (3 - 2 * u); // calm on the left, busy on the right

      let bloom = 0;
      if (pointer.strength > 0.01) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        bloom = pointer.strength * Math.exp(-(dx * dx + dy * dy) / (radius * radius));
      }

      // Waves, quieter in a halo around the head so the silhouette reads.
      const field = wave01 * (0.15 + 0.75 * ramp) * (1 - 0.85 * halo[i]) + 0.55 * bloom * (1 - faceMask[i]);
      if (!faceMask[i]) return field * fieldIn;

      // Inside the face: mostly the portrait, a touch of the waves so it moves with them.
      // Near the pointer the portrait comes through fully.
      const mix = Math.min(1, (0.8 + 0.2 * bloom) * faceIn);
      const portrait = faceValue[i] * (0.85 + 0.3 * wave01);
      return (field * (1 - mix) + portrait * mix) * fieldIn;
    });
    ctx.putImageData(image, 0, 0);
  };

  const loop = (now: number) => {
    frame = 0;
    if (!visible || document.hidden) return;
    if (now - last > 33) {
      last = now;
      draw(now);
    }
    frame = requestAnimationFrame(loop);
  };
  const play = () => {
    if (!frame && !reducedMotion) frame = requestAnimationFrame(loop);
  };

  layout();
  readTheme();
  draw(performance.now());
  play();

  // Re-fit on resize, and when the hero text changes height (e.g. once the web fonts load).
  const refit = new ResizeObserver(() => {
    layout();
    readTheme();
    draw(performance.now());
  });
  refit.observe(canvas);
  if (face?.match) refit.observe(face.match);

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) play();
  }).observe(canvas);
  document.addEventListener("visibilitychange", play);

  new MutationObserver(() => {
    readTheme();
    draw(performance.now());
  }).observe(root, { attributes: true, attributeFilter: ["class"] });

  if (!reducedMotion) {
    const host = canvas.parentElement ?? canvas;
    host.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      pointer.tx = (e.clientX - rect.left) / cell;
      pointer.ty = (e.clientY - rect.top) / cell;
      if (pointer.target === 0) {
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
      }
      pointer.target = 1;
    });
    host.addEventListener("pointerleave", () => (pointer.target = 0));
  }
}
