/**
 * The handwritten labels, "ME" and "CATTAMA" (handwriting.ts), placed above their heads and
 * drawn as dots in the hero's grid, stroke by stroke in writing order.
 */
import type { Word } from "./handwriting";
import type { Head } from "./portrait";

/** A word placed in the grid: its strokes in cell coordinates, and when each one draws in. */
export interface PlacedWord {
  strokes: [number, number][][];
  lengths: number[]; // in word units, for timing
}

/** Place a word above a head (resting at x0), letters `letterCells` tall, in a grid
 * `gridW` cells wide: centred, but not back past minX. With `curve`, if the word runs past
 * the head's right edge, it bends down around the right side of the head instead of
 * sticking straight out: the baseline runs straight to above the head's centre, then
 * curves gently down, turning CURVE_TURN by the end of the word (a tighter curve crushes
 * the letters together). */
export function placeWord(word: Word, head: Head, x0: number, letterCells: number, gridW: number, minX = -Infinity, curve = false): PlacedWord {
  const s = letterCells / word.height;
  // Handwriting spacing is too tight once drawn in dots (neighbouring letters merge), so
  // each letter is nudged right by LETTER_GAP letter-heights per letter before it.
  const LETTER_GAP = 0.15;
  const gap = LETTER_GAP * word.height;
  const width = (word.width + gap * (Math.max(...word.letters) || 0)) * s;
  const cx = x0 + head.fw / 2;
  let ox = Math.max(minX, cx - width / 2);
  const bend = curve && ox + width > x0 + head.fw;
  if (!bend) ox = Math.min(ox, gridW - width - 2); // stay inside the hero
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
}

/** Mark the cells along a polyline, up to `progress` (0–1) of its length. */
export function rasterStroke(pts: [number, number][], progress: number, mask: Uint8Array, w: number, h: number) {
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
