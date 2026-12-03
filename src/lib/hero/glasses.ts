/**
 * The sunglasses: white-framed wraparound sport sunglasses that drop onto a head on its
 * third nod. Each head has its own pair, drawn as an overlay of region codes on its
 * portrait map, so they sway and nod with the head.
 */
import { easeOutBack } from "./ease";

/** Region codes 12–14 (frame, lens, glint) and their brightness in each theme. */
export const GLASSES_LIT = [0.95, 0.03, 0.7];
export const GLASSES_SHADED = [0.02, 0.95, 0.3];

/** Where the sunglasses sit on a map, in map pixels: each lens's left and right edge, the
 * top of the frame, how deep the lenses are, and the frame's thickness on top and around
 * the lenses. */
export interface GlassesSpec {
  lenses: [number, number][];
  top: number;
  depth: number;
  bar: number;
  rim: number;
}

// Found from the eyes in the maps. The frame is thicker on Brayden's map, which has about
// two pixels per dot; Cattama's has under one.
export const ME_GLASSES: GlassesSpec = { lenses: [[24, 77], [83, 133]], top: 118, depth: 25, bar: 3.5, rim: 3 };
export const CAT_GLASSES: GlassesSpec = { lenses: [[10, 28], [33, 51]], top: 31, depth: 12, bar: 1.5, rim: 1 };

const GLASSES_MS = 380; // dropping on

/** A head's sunglasses: the overlay, whether they're on, and when that last changed. */
export interface Glasses {
  map: Uint8Array;
  on: boolean;
  at: number;
  /** Map rows the overlay is lifted by when fully off (clear of the head's top). */
  lift: number;
  /** When the last nod started, and how many nods so far (the third puts the glasses on). */
  nodAt: number;
  nods: number;
}

/** A pair for a map `mw` × `mh`, off. */
export const glassesFor = (mw: number, mh: number, spec: GlassesSpec): Glasses => ({
  map: makeGlasses(mw, mh, spec),
  on: false,
  at: -Infinity,
  nodAt: -Infinity,
  nods: 0,
  lift: spec.top + spec.depth + 2,
});

/** Where a pair is at `now`, in map rows: 0 = on, -lift = off. They drop on with a small
 * bounce and lift off smoothly. */
export function glassesShift(g: Glasses, now: number, reducedMotion: boolean) {
  const p = reducedMotion ? 1 : Math.min(1, Math.max(0, (now - g.at) / GLASSES_MS));
  if (!g.on) return -g.lift * p * p * (3 - 2 * p);
  return -g.lift * (1 - easeOutBack(p));
}

/** Wraparound sport sunglasses as an overlay for a map (0 = none, else codes 12–14): a
 * straight, level brow line whose frame rounds down at each lens's ends, joined by a bridge;
 * lenses that are shallow at the nose, deepest just outside the middle, and wrap round to
 * the side of the head, with a diagonal glint across each. */
function makeGlasses(mw: number, mh: number, g: GlassesSpec) {
  const out = new Uint8Array(mw * mh);
  const [FRAME, LENS, GLINT] = [12, 13, 14];
  const set = (u: number, v: number, c: number) => {
    if (u >= 0 && v >= 0 && u < mw && v < mh) out[v * mw + u] = c;
  };
  const ROUND = 0.35; // how far a lens's top corners drop, as a share of its depth
  g.lenses.forEach(([xa, xb], k) => {
    const w = xb - xa;
    const innerLeft = k > 0; // the right-hand lens has the nose on its left
    const bottom = (u: number) => {
      const t = innerLeft ? (u - xa) / w : (xb - u) / w; // 0 at the nose, 1 at the temple
      return g.top + g.depth * (0.62 + 0.38 * Math.sin(Math.PI * Math.min(1, t * 1.15)));
    };
    // The top edge: level across the middle, rounding down into the ends.
    const topAt = (u: number) => g.top + ROUND * g.depth * Math.pow(Math.abs((2 * (u - xa)) / w - 1), 2.2);
    const inside = (u: number, v: number) => u >= xa && u <= xb && v >= topAt(u) && v <= bottom(u);
    for (let v = g.top; v <= g.top + g.depth + 1; v++) {
      for (let u = xa; u <= xb; u++) {
        if (!inside(u, v)) continue;
        // Frame: within `bar` of the top edge, or `rim` of the other edges.
        let rim = v < topAt(u) + g.bar;
        for (let d = 1; d <= g.rim && !rim; d++) rim = !inside(u - d, v) || !inside(u + d, v) || !inside(u, v + d);
        if (rim) {
          set(u, v, FRAME);
          continue;
        }
        // Glint: a slanted band across the upper half, nearer the nose.
        const along = (innerLeft ? u - xa : xb - u) / w + ((v - g.top) / g.depth) * 0.55;
        set(u, v, along > 0.28 && along < 0.28 + Math.max(0.13, 2.5 / w) ? GLINT : LENS);
      }
    }
  });
  // The bridge, level with the brow line, a little below its top so it meets the rounded
  // inner corners.
  const bridgeTop = Math.round(g.top + ROUND * g.depth * 0.35);
  for (let i = 0; i + 1 < g.lenses.length; i++)
    for (let u = g.lenses[i][1] - g.rim; u <= g.lenses[i + 1][0] + g.rim; u++)
      for (let v = bridgeTop; v < bridgeTop + g.bar; v++) if (!out[v * mw + u] || out[v * mw + u] !== LENS) set(u, v, FRAME);
  return out;
}
