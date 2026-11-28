export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Khoảng cách có dấu từ pos tới phần tử i trên vòng n phần tử (trong [-n/2, n/2)). */
export const ringOffset = (i: number, pos: number, n: number, wrap = true) =>
  wrap ? ((((i - pos + n / 2) % n) + n) % n) - n / 2 : i - pos;
