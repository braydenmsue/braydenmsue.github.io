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

const hash = (a: number, b: number, c: number) => {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

/** Shaders for one frame at time `ts` (seconds). Values are brightness, flipped in dark mode.
 *  - `ball(x, y)`: the ball and its string (opaque), or null outside them.
 *  - `light(x, y)`: how much the beams and sparkles light a cell, 0–1. */
export function discoShaders(ball: Ball, dark: boolean, ts: number) {
  const lum = (v: number) => (dark ? 1 - v : v);
  const beamTurn = ts * 0.35;
  const sparkleSeed = Math.floor(ts * 8);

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
    if (ball.beams <= 0) return 0;
    const dx = x + 0.5 - ball.x;
    const dy = y + 0.5 - ball.y;
    const dist = Math.hypot(dx, dy);
    if (dist < ball.r) return 0;
    let a = Math.atan2(dy, dx) - beamTurn;
    a = ((a % ((2 * Math.PI) / BEAMS)) + (2 * Math.PI) / BEAMS) % ((2 * Math.PI) / BEAMS) - Math.PI / BEAMS;
    const across = Math.abs(dist * Math.sin(a)); // cells from the beam's centre line
    const width = 2 + dist * 0.07; // a narrow cone
    const beam = across < width ? Math.min(1, 1.6 * (1 - across / width)) * Math.exp(-dist / (ball.r * 9)) : 0;
    const sparkle = hash(x, y, sparkleSeed) > 0.9985 ? 1 : 0;
    return ball.beams * Math.max(beam, sparkle);
  };

  return { ball: shadeBall, light };
}
