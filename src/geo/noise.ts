// Copied from moire/src/hatch/noise.ts (kept in step by hand).
/** A repeatable number in [0, 1) for a lattice point and a seed. */
export function hash2(i: number, j: number, seed = 0): number {
  let h = (Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul((seed | 0) + 1, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Smooth value noise in [-1, 1]: lattice values one unit apart, eased between. */
function valueNoise(x: number, y: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  const u = smooth(x - i), v = smooth(y - j);
  const a = hash2(i, j, seed), b = hash2(i + 1, j, seed), c = hash2(i, j + 1, seed), d = hash2(i + 1, j + 1, seed);
  return (a + (b - a) * u + (c + (d - c) * u - (a + (b - a) * u)) * v) * 2 - 1;
}

/**
 * A slow, smooth wander in [-1, 1] over the page, for turning a direction field into swirls: two layers of value
 * noise, the second at twice the detail and half the strength. `scaleMm` is about how far apart its turns are.
 */
export function swirl(x: number, y: number, scaleMm: number, seed = 0): number {
  const s = Math.max(0.5, scaleMm);
  return (valueNoise(x / s, y / s, seed) + 0.5 * valueNoise((2 * x) / s + 17.3, (2 * y) / s - 9.1, seed + 101)) / 1.5;
}
