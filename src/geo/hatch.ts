// Copied from pdf-tools/src/vector/hatch.ts (kept in step by hand).
import type { XY } from './simplify';

/**
 * Fill a shape with parallel lines, since a pen can only draw lines. After city-plot's export/hatch.ts, taking
 * polygons rather than SVG path data, and either of the two rules for what is inside.
 */
export function hatch(polys: XY[][], evenOdd: boolean, spacing: number, angleDeg = 45): XY[][] {
  if (!(spacing > 0)) return [];
  const a = (angleDeg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  // work in a frame where the hatch lines are horizontal
  const local = polys.filter((p) => p.length >= 3).map((p) => p.map(([x, y]): XY => [x * cos + y * sin, -x * sin + y * cos]));
  const world = (x: number, y: number): XY => [x * cos - y * sin, x * sin + y * cos];
  let minY = Infinity, maxY = -Infinity;
  for (const p of local) for (const [, y] of p) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const out: XY[][] = [];
  // half a spacing in, so lines do not run along a flat top or bottom edge
  for (let y = minY + spacing / 2; y < maxY; y += spacing) {
    const xs: { x: number; dir: number }[] = [];
    for (const poly of local) {
      for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i]!, [x2, y2] = poly[(i + 1) % poly.length]!;
        if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) xs.push({ x: x1 + ((y - y1) / (y2 - y1)) * (x2 - x1), dir: y2 > y1 ? 1 : -1 });
      }
    }
    xs.sort((p, q) => p.x - q.x);
    let winding = 0, start = 0;
    for (let i = 0; i < xs.length; i++) {
      const was = evenOdd ? i % 2 === 1 : winding !== 0;
      winding += xs[i]!.dir;
      const is = evenOdd ? i % 2 === 0 : winding !== 0;
      if (!was && is) start = xs[i]!.x;
      else if (was && !is && xs[i]!.x - start > 0.02) out.push([world(start, y), world(xs[i]!.x, y)]);
    }
  }
  return out;
}
