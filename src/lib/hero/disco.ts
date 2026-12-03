/**
 * How the disco ball looks: a mirror ball on a string, its tiles catching the light as it
 * spins, and beams sweeping round the field with the odd sparkle. The ball's movement
 * (dropping in, hanging, being pulled up) is in index.ts; this only shades cells.
 */

/** The ball this frame, in cells: centre, radius, spin angle and beam strength (0–1). */
export interface Ball {
  x: number;
  y: number;
  r: number;
  spin: number;
  beams: number;
}

const BEAMS = 7;
const SPARKLE_RATE = 8; // new sparkles per second

// The beams' sparkles only change SPARKLE_RATE times a second, so the per-cell pattern is
// kept between frames rather than hashed for every cell every frame.
let sparkles = { seed: NaN, w: 0, h: 0, cells: new Uint8Array(0) };
function sparklesFor(seed: number, w: number, h: number) {
  if (sparkles.seed !== seed || sparkles.w !== w || sparkles.h !== h) {
    const cells = sparkles.cells.length === w * h ? sparkles.cells : new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells[y * w + x] = hash(x, y, seed) > 0.9985 ? 1 : 0;
    sparkles = { seed, w, h, cells };
  }
  return sparkles.cells;
}

const hash = (a: number, b: number, c: number) => {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

/** Shaders for one frame at time `ts` (seconds), for a w×h grid. Values are brightness,
 * flipped in dark mode.
 *  - `ball(x, y)`: the ball and its string (opaque), or null outside them.
 *  - `light(x, y)`: how much the beams and sparkles light a cell, 0–1. */
export function discoShaders(ball: Ball, dark: boolean, ts: number, w: number, h: number) {
  const lum = (v: number) => (dark ? 1 - v : v);
  const sparkleSeed = Math.floor(ts * SPARKLE_RATE);
  const sparkle = ball.beams > 0 ? sparklesFor(sparkleSeed, w, h) : null;
  // Each beam's direction this frame, as a unit vector. A cell's distance across the beam
  // nearest it is then a cross product, with no trigonometry per cell.
  const beamCos = new Float64Array(BEAMS);
  const beamSin = new Float64Array(BEAMS);
  for (let k = 0; k < BEAMS; k++) {
    const angle = ts * 0.35 + Math.PI / BEAMS + (k * 2 * Math.PI) / BEAMS;
    beamCos[k] = Math.cos(angle);
    beamSin[k] = Math.sin(angle);
  }

  const shadeBall = (x: number, y: number) => {
    const dx = x + 0.5 - ball.x;
    const dy = y + 0.5 - ball.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > ball.r * ball.r) {
      // The string.
      if (Math.abs(dx) < 0.6 && dy < 0) return lum(0.5);
      return null;
    }
    const nx = dx / ball.r;
    const ny = dy / ball.r;
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    if (nx * nx + ny * ny > 0.86) return lum(0.08); // rim
    // Mirror tiles: a grid in longitude (turning with the spin) and latitude.
    const TILE = 0.32;
    const lon = Math.atan2(nx, nz) + ball.spin;
    const lat = Math.asin(ny);
    const ti = Math.floor(lon / TILE);
    const tj = Math.floor(lat / TILE);
    const fu = lon / TILE - ti;
    const fv = lat / TILE - tj;
    if (fu < 0.16 || fv < 0.16) return lum(0.1); // grout
    // Each tile catches the light differently, flickering as it turns; brighter up and to the left.
    const shade = 0.3 + 0.4 * hash(ti, tj, 0) + 0.45 * Math.max(0, -nx * 0.5 - ny * 0.6 + nz * 0.4);
    const glint = hash(ti, tj, sparkleSeed) > 0.88 ? 0.5 : 0;
    return lum(Math.min(1, shade + glint));
  };

  const light = (x: number, y: number) => {
    if (!sparkle) return 0;
    const dx = x + 0.5 - ball.x;
    const dy = y + 0.5 - ball.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < ball.r) return 0;
    // The nearest beam is the one pointing most nearly at the cell (largest dot product).
    let best = 0;
    let bestDot = -Infinity;
    for (let k = 0; k < BEAMS; k++) {
      const dot = dx * beamCos[k] + dy * beamSin[k];
      if (dot > bestDot) {
        bestDot = dot;
        best = k;
      }
    }
    const across = Math.abs(dy * beamCos[best] - dx * beamSin[best]); // cells from the beam's centre line
    const width = 2 + dist * 0.07; // a narrow cone
    const beam = across < width ? Math.min(1, 1.6 * (1 - across / width)) * Math.exp(-dist / (ball.r * 9)) : 0;
    return ball.beams * Math.max(beam, sparkle[y * w + x]);
  };

  return { ball: shadeBall, light };
}
