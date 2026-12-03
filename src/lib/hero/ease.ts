/** Eases out past 1 and settles back: Cattama's slide, the sunglasses' drop. */
export const easeOutBack = (p: number) => {
  const c1 = 1.4;
  const q = p - 1;
  return 1 + (c1 + 1) * q * q * q + c1 * q * q;
};

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
