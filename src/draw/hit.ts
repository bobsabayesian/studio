/** What is under the pointer. */
import { boundsOf, drawn, type Bounds, type Path, type XY } from '../geo/paths';
import { linesOf, type Shape } from './shapes';

export function farFromLine(pts: XY[], [x, y]: XY): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!, dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0, ex = ax + t * dx - x, ey = ay + t * dy - y, d = ex * ex + ey * ey;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
/** The shape whose line is nearest within `reach`; of equals, the one drawn last. Words are picked anywhere on them. */
export function shapeAt(shapes: Shape[], p: XY, reach: number): Shape | null {
  let best: Shape | null = null, least = reach;
  for (const s of shapes) {
    const lines = linesOf(s, 0.05), b = boundsOf(lines);
    if (!b || p[0] < b.x0 - reach || p[0] > b.x1 + reach || p[1] < b.y0 - reach || p[1] > b.y1 + reach) continue;
    const d = s.kind === 'text' ? 0 : Math.min(...lines.map((l) => farFromLine(drawn(l), p)));
    if (d <= least) { least = d; best = s; }
  }
  return best;
}
/** The layer whose line is nearest within `reach`; of equals, the upper one. */
export function layerAt(parts: { id: string; paths: Path[] }[], p: XY, reach: number): string | null {
  let best: string | null = null, least = reach;
  for (const { id, paths } of parts) for (const l of paths) { const d = farFromLine(drawn(l), p); if (d <= least) { least = d; best = id; } }
  return best;
}
export const inside = (b: Bounds, [x, y]: XY, by = 0) => x >= b.x0 - by && x <= b.x1 + by && y >= b.y0 - by && y <= b.y1 + by;
/** Shapes that lie wholly in a box. */
export const shapesIn = (shapes: Shape[], b: Bounds): Shape[] => shapes.filter((s) => { const q = boundsOf(linesOf(s, 0.05)); return !!q && q.x0 >= b.x0 && q.x1 <= b.x1 && q.y0 >= b.y0 && q.y1 <= b.y1; });
