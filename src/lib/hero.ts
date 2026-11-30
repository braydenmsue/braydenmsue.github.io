/**
 * The homepage hero: a dithered field of slow drifting waves with faces worked into it.
 *
 * Every cell gets a brightness between 0 and 1 and is drawn as a dot when it beats the
 * Bayer threshold (see dither.ts). Outside the heads, brightness comes from the waves,
 * strongest on the right so the text on the left stays calm. Inside a head it comes mostly
 * from that head's portrait map, with a little of the waves left in so it moves with the
 * rest; a faint halo of quieter waves around each head lets the silhouette read.
 *
 * Portrait maps store a region code per pixel (value / divisor): skin, shadow, hair,
 * feature lines and so on. The dots are close in colour to the background (subtle by
 * design), lighter than it in light mode and darker in dark mode, so each theme has its
 * own table that keeps the faces positive images: light dots where a face is lit, dark
 * dots where it's in shadow.
 *   - Brayden: public/images/face.png, built by scripts/portrait/face.py --head; and
 *     face-open.png, the same with his eyes open (eyes taken from a second photo, then
 *     --open-eyes), shown until Cattama appears.
 *   - Cattama: public/images/cattama.png, built from a front-on reference; half Brayden's
 *     head height.
 *
 * The Cattama easter egg: once a visitor has been to /interests/ (which sets UNLOCKED),
 * the homepage shows Cattama too. The first time, he slides out from behind Brayden, the
 * handwritten "ME" and "CATTAMA" labels draw themselves in above their heads (as dots in
 * the same grid, stroke by stroke in writing order), and both
 * heads start swaying from their bottom centres. After that (REVEALED) both are simply
 * there, swaying. Coming back with the Back button restores the page from the browser's
 * cache without re-running scripts, so `pageshow` triggers the reveal in that case.
 *
 * Motion: the field resolves in on load and the face emerges just after, then sways
 * gently (more once Cattama is there) and, while his eyes are open, blinks. The pointer
 * brings out the faces (and brightens the waves) around it. With reduced motion on, it
 * draws one still frame (with Cattama and the labels if unlocked). Rendering pauses off
 * screen and in hidden tabs.
 */
import { ditherInto, parseColor } from "./dither";
import { CATTAMA, ME, type Word } from "./labels";

export const UNLOCKED = "cattama-unlocked";
const REVEALED = "cattama-revealed";

//                    out  skin  mid   dark  edge  hair  hairEdge  line  softShadow
const ME_LIT = [0, 0.55, 0.18, 0.02, 0.7, 0.12, 0.5, 0.0, 0.34]; // light dots
const ME_SHADED = [0, 0.1, 0.55, 0.95, 0.6, 0.55, 0.6, 0.85, 0.3]; // dark dots
// Cattama, shaded like Brayden: white fur like skin, black fur like hair (light fill,
// denser edge). Codes: 1 white fur, 2 mid, 3 black fur, 4 head edge, 6 fur edge,
// 9 whisker, 10 iris, 11 pupil.
//                     0  1     2     3     4    5  6    7  8  9     10    11
const CAT_LIT = [0, 0.55, 0.18, 0.12, 0.7, 0, 0.5, 0, 0, 0.6, 0.3, 0.02];
const CAT_SHADED = [0, 0.1, 0.55, 0.55, 0.6, 0, 0.6, 0, 0, 0.12, 0.75, 0.95];

const CAT_SCALE = 0.5; // Cattama's head height ÷ Brayden's
const CAT_HEAD_ROWS = 60 / 65; // share of his map that is head (his whiskers reach lower)
const SWAY_DEG = 4; // peak sway angle
const IDLE_SWAY = 0.45; // Brayden's sway on his own, as a share of SWAY_DEG
const IDLE_FROM_MS = 1700; // after load, once the face has formed
const BLINK_MS = 140;
const SLIDE_MS = 900;
const REVEAL_DELAY_MS = 1800; // after load, once Brayden's face has formed

interface Options {
  /** CSS pixels per dither cell. */
  cell?: number;
  /** CSS custom property holding the dot colour. */
  colorVar?: string;
  /** Portrait map URLs and the element whose box the heads are fitted into. */
  face?: {
    src: string;
    /** Brayden with his eyes open (same size and outline as `src`), shown until Cattama
     * appears; when he starts sliding out, Brayden's eyes close (switches to `src`). */
    openSrc?: string;
    catSrc?: string;
    slot: HTMLElement;
    /** On wide screens Brayden's head is at most FACE_SCALE × this element's height (the
     * hero text) and is centred on it vertically. */
    match?: HTMLElement;
  };
}

/** A portrait placed in the grid. Positions are in cells; the map is sampled per frame
 * (so it can be rotated), nearest neighbour. */
interface Head {
  codes: Uint8Array;
  mw: number;
  mh: number;
  lit: number[];
  shaded: number[];
  x0: number;
  y0: number;
  fw: number;
  fh: number;
  /** First map row that's part of the head itself (not whiskers), as a share of the map. */
  top: number;
}

/** Share of the map above the head's first row (ignoring `skip` codes, e.g. whiskers). */
function headTop(codes: Uint8Array, mw: number, mh: number, skip: number[] = []) {
  for (let v = 0; v < mh; v++) {
    for (let u = 0; u < mw; u++) {
      const c = codes[v * mw + u];
      if (c && !skip.includes(c)) return v / mh;
    }
  }
  return 0;
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** Decode a map image into region codes. */
function readCodes(img: HTMLImageElement, divisor: number) {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const cx = c.getContext("2d", { willReadFrequently: true })!;
  cx.drawImage(img, 0, 0);
  const data = cx.getImageData(0, 0, img.width, img.height).data;
  const codes = new Uint8Array(img.width * img.height);
  for (let i = 0; i < codes.length; i++) codes[i] = Math.round(data[i * 4] / divisor);
  return codes;
}

/** Separable box blur of a w×h grid, used for the soft halo around the heads. */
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

// Both flags live in sessionStorage, so they last only for the visit: closing the tab or
// window clears them, and the next visit starts with just Brayden again.
const storage = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      sessionStorage.setItem(k, v);
    } catch {}
  },
};

/** A word placed in the grid: its strokes in cell coordinates, and when each one draws in. */
interface PlacedWord {
  strokes: [number, number][][];
  lengths: number[]; // in word units, for timing
}

/** Mark the cells along a polyline, up to `progress` (0–1) of its length. */
function rasterStroke(pts: [number, number][], progress: number, mask: Uint8Array, w: number, h: number) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let budget = total * progress;
  for (let i = 1; i < pts.length && budget > 0; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const len = Math.hypot(bx - ax, by - ay);
    const upto = Math.min(len, budget);
    budget -= len;
    // A 1-dot line that runs straight along a row or column comes out much fainter than a
    // diagonal one (which steps across two dots at a time), so near-vertical and
    // near-horizontal segments get a second line one dot over.
    const ang = Math.abs(Math.atan2(by - ay, bx - ax)) % (Math.PI / 2);
    const straight = ang < 0.35 || ang > Math.PI / 2 - 0.35;
    const vertical = Math.abs(bx - ax) < Math.abs(by - ay);
    const ox = straight && vertical ? 1 : 0;
    const oy = straight && !vertical ? 1 : 0;
    for (let d = 0; d <= upto; d += 0.3) {
      const x = Math.floor(ax + ((bx - ax) * d) / (len || 1));
      const y = Math.floor(ay + ((by - ay) * d) / (len || 1));
      if (x >= 0 && y >= 0 && x < w && y < h) mask[y * w + x] = 1;
      if (straight && x + ox < w && y + oy < h) mask[(y + oy) * w + x + ox] = 1;
    }
  }
}

export async function startHero(canvas: HTMLCanvasElement, { cell = 4, colorVar = "--hero-dot", face }: Options = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const meMap = face ? await loadImage(face.src) : null;
  const openMap = face?.openSrc ? await loadImage(face.openSrc) : null;
  let catMap: HTMLImageElement | null = null;

  const root = document.documentElement;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  let rgb = parseColor("#000");
  let image = ctx.createImageData(1, 1);
  let visible = true;
  let frame = 0;
  let last = 0;
  let dark = false;

  // Easter-egg state. revealAt: when Cattama starts sliding out (null = no reveal running).
  let showCat = false;
  let revealAt: number | null = null;
  let swayFrom = Infinity; // when the full (with Cattama) sway starts ramping in
  // Blinks while his eyes are open: every 2.5–6 s, sometimes twice in a row.
  let blinkAt = start + IDLE_FROM_MS + 1200;
  const nextBlink = (now: number) => {
    blinkAt = now + (Math.random() < 0.2 ? 250 : 2500 + Math.random() * 3500);
  };

  const meCodes = meMap ? readCodes(meMap, 30) : null;
  const openCodes = openMap && meMap && openMap.width === meMap.width && openMap.height === meMap.height ? readCodes(openMap, 30) : null;
  const me: Head | null =
    meMap && meCodes
      ? { codes: meCodes, mw: meMap.width, mh: meMap.height, lit: ME_LIT, shaded: ME_SHADED, x0: 0, y0: 0, fw: 0, fh: 0, top: headTop(meCodes, meMap.width, meMap.height) }
      : null;
  let cat: Head | null = null;
  let catHome = 0; // Cattama's resting x0, and where he starts (behind Brayden)
  let catHidden = 0;

  // Per-cell data, rebuilt on resize (halo) and every frame (heads).
  let headValue = new Float32Array(0);
  let headMask = new Float32Array(0);
  let haloMe = new Float32Array(0);
  let haloCat = new Float32Array(0);


  // Labels: "ME" and "CATTAMA" in Brayden's handwriting, drawn as dots in the same grid,
  // just above each head. labelsFrom: when they start drawing in (0 = already drawn).
  const host = canvas.parentElement ?? canvas;
  let labelsOn = false;
  let labelsFrom = 0;
  let placed: PlacedWord[] = [];
  let labelMask = new Uint8Array(0);
  // Quiet waves behind each word, so it reads; each fades in as its word is written.
  let haloWords: Float32Array[] = [];
  let wordIn: number[] = []; // per word, 0–1: how far the halo has faded in
  const LABEL_LIT = 0.8; // light dots in light mode…
  const LABEL_SHADED = 0.85; // …dark dots in dark mode, like the faces

  const pointer = { x: -999, y: -999, tx: -999, ty: -999, strength: 0, target: 0 };

  const readTheme = () => {
    rgb = parseColor(getComputedStyle(canvas).getPropertyValue(colorVar).trim() || "#000");
    dark = root.classList.contains("dark");
  };

  /** Centre a word above a head (resting at x0), letters `letterCells` tall. */
  /** Place a word above a head (resting at x0), letters `letterCells` tall: centred, but
   * not back past minX. With `curve`, if the word runs past the head's right edge, it
   * bends down around the right side of the head instead of sticking straight out: the
   * baseline runs straight to above the head's centre, then curves gently down, turning
   * CURVE_TURN by the end of the word (a tighter curve crushes the letters together). */
  const placeWord = (word: Word, head: Head, x0: number, letterCells: number, minX = -Infinity, curve = false): PlacedWord => {
    const s = letterCells / word.height;
    // Handwriting spacing is too tight once drawn in dots (neighbouring letters merge), so
    // each letter is nudged right by LETTER_GAP letter-heights per letter before it.
    const LETTER_GAP = 0.15;
    const gap = LETTER_GAP * word.height;
    const width = (word.width + gap * (Math.max(...word.letters) || 0)) * s;
    const cx = x0 + head.fw / 2;
    let ox = Math.max(minX, cx - width / 2);
    const bend = curve && ox + width > x0 + head.fw;
    if (!bend) ox = Math.min(ox, canvas.width - width - 2); // stay inside the hero
    const baseY = head.y0 + head.top * head.fh - letterCells * 0.3; // bottom of the letters
    const CURVE_TURN = (22 * Math.PI) / 180;
    const u0 = Math.max(0, cx - ox); // where the baseline starts to bend: above the head's centre
    const R = Math.max(head.fh * 0.6, (width - u0) / CURVE_TURN);
    const bx = ox + u0; // the bend's start, with the circle's centre straight below it
    const by = baseY + R;

    // Word units (x along the word, y down from the top of the letters) to cells.
    const place = (x: number, y: number): [number, number] => {
      const u = x * s;
      const v = (word.height - y) * s; // height above the baseline
      if (!bend || u <= u0) return [ox + u, baseY - v];
      const th = (u - u0) / R;
      return [bx + (R + v) * Math.sin(th), by - (R + v) * Math.cos(th)];
    };

    return {
      strokes: word.strokes.map((st, i) => {
        const dx = word.letters[i] * gap;
        // Subdivide so straight strokes bend with the curve.
        const out: [number, number][] = [];
        st.forEach(([x, y], k) => {
          if (k) {
            const [px, py] = st[k - 1];
            const n = Math.max(1, Math.ceil((Math.hypot(x - px, y - py) * s) / 1.5));
            for (let t = 1; t < n; t++) out.push(place(px + ((x - px) * t) / n + dx, py + ((y - py) * t) / n));
          }
          out.push(place(x + dx, y));
        });
        return out;
      }),
      lengths: word.strokes.map((st) => st.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - st[i - 1][0], p[1] - st[i - 1][1]) : 0), 0) / word.height),
    };
  };

  const layout = () => {
    const w = Math.max(1, Math.ceil(canvas.clientWidth / cell));
    const h = Math.max(1, Math.ceil(canvas.clientHeight / cell));
    canvas.width = w;
    canvas.height = h;
    image = ctx.createImageData(w, h);
    headValue = new Float32Array(w * h);
    headMask = new Float32Array(w * h);
    haloMe = new Float32Array(w * h);
    haloCat = new Float32Array(w * h);
    labelMask = new Uint8Array(w * h);
    haloWords = [];
    placed = [];
    if (!me || !face) return;

    // Place the heads, in cell coordinates. On wide screens they sit in the slot's column
    // (right of the text, allowed a little wider than the slot); Brayden's head is at most
    // FACE_SCALE times the hero text's height and centred on it vertically, so it stays in
    // proportion to the text on big screens. On phones they fit inside the slot above the
    // text. With Cattama, the pair is centred instead, him to Brayden's right with their
    // bottoms level, both scaled down if they don't fit.
    const c = canvas.getBoundingClientRect();
    const s = face.slot.getBoundingClientRect();
    const wide = c.width >= 768;
    const MARGIN = 48; // minimum gap above and below the head on wide screens
    const FACE_SCALE = 1.33; // max head height relative to the hero text
    const m = face.match?.getBoundingClientRect();
    const roomH = c.height - 2 * MARGIN;
    const maxH = wide ? (m ? Math.min(m.height * FACE_SCALE, roomH) : roomH) : s.height;
    const centreY = m ? m.top - c.top + m.height / 2 : c.height / 2;
    const top = wide ? Math.min(Math.max(centreY - maxH / 2, MARGIN), c.height - MARGIN - maxH) : s.top - c.top;
    const maxW = wide ? s.width * 1.2 : s.width;

    const meAspect = me.mw / me.mh;
    const catAspect = cat ? cat.mw / cat.mh : 0;
    // Cattama's map height for a given Brayden head height (his head is CAT_SCALE of it).
    const catH = (fh: number) => (fh * CAT_SCALE) / CAT_HEAD_ROWS;
    const groupW = (fh: number) => fh * meAspect + (showCat && cat ? catH(fh) * catAspect : 0);
    const fhPx = Math.min(maxH, maxW / (groupW(1) || meAspect));
    const fh = Math.floor(fhPx / cell);
    if (fh < 10) return;
    me.fh = fh;
    me.fw = Math.round(fh * meAspect);
    const total = showCat && cat ? me.fw + Math.round(catH(fh) * catAspect) : me.fw;
    me.x0 = Math.round((s.left - c.left + s.width / 2) / cell - total / 2);
    me.y0 = Math.round((top + (maxH - fh * cell) / 2) / cell);

    const meMask = new Float32Array(w * h);
    stamp(me, meMask, null, 0);
    haloMe = boxBlur(meMask, w, h, Math.max(2, Math.round(fh / 14)));

    if (cat) {
      cat.fh = Math.round(catH(fh));
      cat.fw = Math.round(cat.fh * catAspect);
      cat.y0 = me.y0 + me.fh - cat.fh + Math.round(cat.fh * (1 - CAT_HEAD_ROWS)); // chins level
      catHome = me.x0 + me.fw;
      catHidden = me.x0 + Math.round((me.fw - cat.fw) / 2);
      cat.x0 = catHome;
      const catMask = new Float32Array(w * h);
      stamp(cat, catMask, null, 0);
      haloCat = boxBlur(catMask, w, h, Math.max(2, Math.round(cat.fh / 10)));
    }

    // Labels: letters about an eighth of Brayden's head height, 12–16 dots tall (any smaller
    // and the handwriting stops reading as letters), over a halo of quieter waves.
    if (cat) {
      const letterCells = Math.min(16, Math.max(12, Math.round(fh * 0.12)));
      // CATTAMA is wider than his head; keep it from reaching back over Brayden's.
      placed = [placeWord(ME, me, me.x0, letterCells), placeWord(CATTAMA, cat, catHome, letterCells, me.x0 + me.fw + 1, true)];
      haloWords = placed.map((word) => {
        const full = new Uint8Array(w * h);
        for (const st of word.strokes) rasterStroke(st, 1, full, w, h);
        const halo = boxBlur(Float32Array.from(full), w, h, Math.max(2, Math.round(letterCells / 3)));
        for (let i = 0; i < halo.length; i++) halo[i] = Math.min(1, halo[i] * 4);
        return halo;
      });
    }
  };

  /** Draw the labels into labelMask: stroke by stroke in writing order while drawing in. */
  const drawLabels = (now: number) => {
    labelMask.fill(0);
    if (!labelsOn) return;
    const { width: w, height: h } = canvas;
    let t = labelsFrom;
    wordIn = placed.map((word, wi) => {
      if (wi) t += 60; // a beat between the words
      const wordStart = t;
      word.strokes.forEach((st, i) => {
        const ms = 48 + word.lengths[i] * 64; // longer strokes take longer
        const p = labelsFrom ? Math.min(1, Math.max(0, (now - t) / ms)) : 1;
        if (p > 0) rasterStroke(st, p * p * (3 - 2 * p), labelMask, w, h);
        t += ms + 16;
      });
      // The word's halo fades in over the time it takes to write it.
      return labelsFrom ? Math.min(1, Math.max(0, (now - wordStart) / (t - wordStart))) : 1;
    });
  };

  /** Rasterise a head into the grid, rotated by `angle` (radians) about its bottom centre.
   * Writes 1s into `mask` and, if given, the theme's value for each cell into `value`. */
  function stamp(head: Head, mask: Float32Array, value: Float32Array | null, angle: number) {
    const { width: w, height: h } = canvas;
    const table = dark ? head.shaded : head.lit;
    const px = head.x0 + head.fw / 2;
    const py = head.y0 + head.fh;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pad = Math.ceil(head.fh * Math.abs(sin)) + 1;
    const xa = Math.max(0, Math.floor(head.x0 - pad));
    const xb = Math.min(w, Math.ceil(head.x0 + head.fw + pad));
    const ya = Math.max(0, Math.floor(head.y0 - pad));
    const yb = Math.min(h, Math.ceil(head.y0 + head.fh + 1));
    const su = head.mw / head.fw;
    const sv = head.mh / head.fh;
    for (let y = ya; y < yb; y++) {
      for (let x = xa; x < xb; x++) {
        const dx = x + 0.5 - px;
        const dy = y + 0.5 - py;
        const sx = cos * dx + sin * dy + px;
        const sy = -sin * dx + cos * dy + py;
        const u = Math.floor((sx - head.x0) * su);
        const v = Math.floor((sy - head.y0) * sv);
        if (u < 0 || v < 0 || u >= head.mw || v >= head.mh) continue;
        const code = head.codes[v * head.mw + u];
        if (!code) continue;
        const i = y * w + x;
        mask[i] = 1;
        if (value) value[i] = table[code] ?? 0;
      }
    }
  }

  // --- The reveal --------------------------------------------------------------------

  /** Bring Cattama in: animated the first time after unlocking, otherwise just there. */
  const enableCat = async (animate: boolean, at: number) => {
    if (!face?.catSrc || cat) return;
    const img = await loadImage(face.catSrc);
    if (!img) return;
    catMap = img;
    const catCodes = readCodes(catMap, 20);
    cat = {
      codes: catCodes,
      mw: catMap.width,
      mh: catMap.height,
      lit: CAT_LIT,
      shaded: CAT_SHADED,
      x0: 0,
      y0: 0,
      fw: 0,
      fh: 0,
      top: headTop(catCodes, catMap.width, catMap.height, [9]), // his ears, not the whiskers above them
    };
    showCat = true;
    labelsOn = true;
    layout();
    if (animate) {
      revealAt = at;
      swayFrom = at + SLIDE_MS;
      labelsFrom = at + SLIDE_MS + 100;
      storage.set(REVEALED, "1");
    } else {
      revealAt = null;
      labelsFrom = 0;
      swayFrom = start + IDLE_FROM_MS;
    }
    play();
  };

  const checkUnlock = (fromCache: boolean) => {
    if (showCat || storage.get(UNLOCKED) !== "1") return;
    const animate = !reducedMotion && storage.get(REVEALED) !== "1";
    const now = performance.now();
    enableCat(animate, fromCache ? now + 300 : Math.max(now, start + REVEAL_DELAY_MS));
  };

  // --- Drawing -------------------------------------------------------------------------
  const easeOutBack = (p: number) => {
    const c1 = 1.4;
    const q = p - 1;
    return 1 + (c1 + 1) * q * q * q + c1 * q * q;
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

    // Cattama's slide, and the sway (which ramps in over a second).
    let catIn = showCat ? 1 : 0;
    if (cat) {
      if (revealAt !== null) {
        const p = Math.min(1, Math.max(0, (now - revealAt) / SLIDE_MS));
        catIn = p > 0 ? 1 : 0;
        cat.x0 = Math.round(catHidden + (catHome - catHidden) * easeOutBack(p));
      } else cat.x0 = catHome;
    }
    // Sway: a gentle idle sway from load, ramping up to the full one once Cattama is out.
    const ramp = (ms: number) => Math.min(1, Math.max(0, ms / 1000));
    const idle = ramp(now - start - IDLE_FROM_MS) * IDLE_SWAY;
    const sway = reducedMotion ? 0 : (idle + (1 - idle) * ramp(now - swayFrom)) * ((SWAY_DEG * Math.PI) / 180);
    const ts = now / 1000;

    headMask.fill(0);
    headValue.fill(0);
    if (cat && catIn) stamp(cat, headMask, headValue, sway * 1.15 * Math.sin(ts * 2.4 + 1.3));
    if (me && me.fh) {
      // Eyes open until Cattama shows up (or straight away if he's already there).
      const eyesOpen = !showCat || (revealAt !== null && now < revealAt);
      if (now > blinkAt + BLINK_MS) nextBlink(now);
      const blinking = !reducedMotion && now >= blinkAt;
      me.codes = eyesOpen && !blinking && openCodes ? openCodes : meCodes!;
      stamp(me, headMask, headValue, sway * Math.sin(ts * 1.9)); // in front
    }
    drawLabels(now);
    const label = dark ? LABEL_SHADED : LABEL_LIT;

    ditherInto(image, rgb, (x, y) => {
      const i = y * w + x;
      if (labelMask[i]) return label * fieldIn;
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

      // Waves, quieter in a halo around the heads so the silhouettes read.
      let halo = Math.max(haloMe[i], haloCat[i] * catIn);
      for (let k = 0; k < haloWords.length; k++) halo = Math.max(halo, haloWords[k][i] * (wordIn[k] ?? 0));
      const field = wave01 * (0.15 + 0.75 * ramp) * (1 - 0.85 * halo) + 0.55 * bloom * (1 - headMask[i]);
      if (!headMask[i]) return field * fieldIn;

      // Inside a head: mostly the portrait, a touch of the waves so it moves with them.
      // Near the pointer the portrait comes through fully.
      const mix = Math.min(1, (0.8 + 0.2 * bloom) * faceIn);
      const portrait = headValue[i] * (0.85 + 0.3 * wave01);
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
  function play() {
    if (!frame && !reducedMotion) frame = requestAnimationFrame(loop);
    else if (reducedMotion) draw(performance.now());
  }

  readTheme();
  layout();
  draw(performance.now());
  play();
  checkUnlock(false);

  // Back button: the page comes back from the browser's cache without re-running this.
  addEventListener("pageshow", (e) => {
    if (e.persisted) checkUnlock(true);
  });

  // Re-fit on resize, and when the hero text changes height (e.g. once the web fonts load).
  const refit = new ResizeObserver(() => {
    layout();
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
