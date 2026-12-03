/**
 * Portrait maps: images that store a region code per pixel (value / divisor), and how each
 * theme turns those codes into dot density. The dots are close in colour to the background
 * (subtle by design), lighter than it in light mode and darker in dark mode, so each theme
 * has its own table that keeps the faces positive images: light dots where a face is lit,
 * dark dots where it's in shadow.
 *   - Brayden: public/images/face.png, built by scripts/portrait/face.py --head; and
 *     face-open.png, the same with his eyes open (eyes taken from a second photo, then
 *     --open-eyes), shown until Cattama appears.
 *   - Cattama: public/images/cattama.png, built from a front-on reference; half Brayden's
 *     head height.
 */
import { GLASSES_LIT, GLASSES_SHADED, type Glasses } from "./glasses";

//                    out  skin  mid   dark  edge  hair  hairEdge  line  softShadow  (9–11 unused)
export const ME_LIT = [0, 0.55, 0.18, 0.02, 0.7, 0.12, 0.5, 0.0, 0.34, 0, 0, 0, ...GLASSES_LIT]; // light dots
export const ME_SHADED = [0, 0.1, 0.55, 0.95, 0.6, 0.55, 0.6, 0.85, 0.3, 0, 0, 0, ...GLASSES_SHADED]; // dark dots
// Cattama, shaded like Brayden: white fur like skin, black fur like hair (light fill,
// denser edge). Codes: 1 white fur, 2 mid, 3 black fur, 4 head edge, 6 fur edge,
// 9 whisker, 10 iris, 11 pupil.
//                            0  1     2     3     4    5  6    7  8  9     10    11
export const CAT_LIT = [0, 0.55, 0.18, 0.12, 0.7, 0, 0.5, 0, 0, 0.6, 0.3, 0.02, ...GLASSES_LIT];
export const CAT_SHADED = [0, 0.1, 0.55, 0.55, 0.6, 0, 0.6, 0, 0, 0.12, 0.75, 0.95, ...GLASSES_SHADED];

// A nod squashes the head towards a pivot in the neck, NOD_PIVOT head-heights below the
// chin, by NOD_DEPTH: the whole face dips, the top of the head most.
const NOD_DEPTH = 0.08;
const NOD_PIVOT = 0.35;

/** A portrait placed in the grid. Positions are in cells; the map is sampled per frame
 * (so it can be rotated), nearest neighbour. */
export interface Head {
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
  glasses?: Glasses;
  /** Glasses overlay offset this frame, in map rows (negative = lifted). */
  shift?: number;
  /** Nod this frame, 0–1: the head tips forward by squashing towards its chin. */
  nod?: number;
}

export const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** Decode a map image into region codes. */
export function readCodes(img: HTMLImageElement, divisor: number) {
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

/** Share of the map above the head's first row (ignoring `skip` codes, e.g. whiskers). */
export function headTop(codes: Uint8Array, mw: number, mh: number, skip: number[] = []) {
  for (let v = 0; v < mh; v++) {
    for (let u = 0; u < mw; u++) {
      const c = codes[v * mw + u];
      if (c && !skip.includes(c)) return v / mh;
    }
  }
  return 0;
}

/** Rasterise a head into a w×h grid, rotated by `angle` (radians) about its bottom centre.
 * Writes 1s into `mask`, the value from `table` for each cell into `value` (if given), and
 * `owner` into `owners` (if non-zero), so clicks can find the head. */
export function stamp(
  head: Head,
  w: number,
  h: number,
  table: number[],
  mask: Float32Array,
  value: Float32Array | null,
  angle: number,
  owner: number,
  owners: Uint8Array,
) {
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
      // A nod tips the head forward: rows squash down towards the neck, so the face dips.
      const ny = py + NOD_PIVOT * head.fh;
      const sy = ny - (ny - (-sin * dx + cos * dy + py)) / (1 - NOD_DEPTH * (head.nod ?? 0));
      const u = Math.floor((sx - head.x0) * su);
      const v = Math.floor((sy - head.y0) * sv);
      if (u < 0 || v < 0 || u >= head.mw || v >= head.mh) continue;
      let code = head.codes[v * head.mw + u];
      if (!code) continue;
      if (head.glasses && head.shift !== undefined) {
        const gv = v - Math.round(head.shift);
        const g = gv >= 0 && gv < head.mh ? head.glasses.map[gv * head.mw + u] : 0;
        if (g) code = g;
      }
      const i = y * w + x;
      mask[i] = 1;
      if (owner) owners[i] = owner;
      if (value) value[i] = table[code] ?? 0;
    }
  }
}

/** Separable box blur of a w×h grid, used for the soft halos around the heads and labels. */
export function boxBlur(src: Float32Array, w: number, h: number, r: number) {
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
