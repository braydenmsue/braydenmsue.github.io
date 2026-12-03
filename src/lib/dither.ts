/**
 * Ordered (Bayer) dithering on a <canvas>, used by the homepage hero (hero/) and the top
 * bar's dissolve (topbar.ts).
 *
 * A field function gives a brightness between 0 and 1 for every cell; a cell is drawn
 * as a dot when its brightness beats the matching entry of an 8×8 Bayer matrix. The
 * canvas is rendered at one pixel per cell and scaled up with `image-rendering:
 * pixelated`, so the work per frame stays small.
 */

/** 8×8 Bayer threshold matrix, flattened, with values spread evenly over (0, 1). */
export const BAYER_8: Float32Array = (() => {
  let m = [[0]];
  for (let n = 1; n < 8; n *= 2) {
    const next: number[][] = [];
    for (let y = 0; y < n * 2; y++) {
      const row: number[] = [];
      for (let x = 0; x < n * 2; x++) {
        const q = [0, 2, 3, 1][(y >= n ? 2 : 0) + (x >= n ? 1 : 0)];
        row.push(m[y % n][x % n] * 4 + q);
      }
      next.push(row);
    }
    m = next;
  }
  return Float32Array.from(m.flat(), (v) => (v + 0.5) / 64);
})();

/** Writes dots of `rgb` into `image` wherever `value(x, y)` beats the Bayer threshold. */
export function ditherInto(
  image: ImageData,
  rgb: [number, number, number],
  value: (x: number, y: number) => number,
) {
  const { width, height, data } = image;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const on = value(x, y) > BAYER_8[(y & 7) * 8 + (x & 7)];
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = on ? 255 : 0;
    }
  }
}

/** Size of a dither cell in CSS pixels: a quarter of the root font size, so 4px by default,
 * and in step with the reader's font setting if they've changed it. On phones (under 480px
 * wide) it's three-quarters of that, 3px, so the hero has room for its labels (the
 * "CATTAMA" label doesn't fit beside the heads at 4px). */
export function cellSize() {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const narrow = innerWidth < 480;
  return Math.max(1, Math.round((narrow ? rem * 0.75 : rem) / 4));
}

/** Resolves any CSS colour (hex, rgb(), named, …) to [r, g, b]. */
export function parseColor(color: string): [number, number, number] {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}
