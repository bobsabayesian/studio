// Copied from pdf-tools/src/vector/occlude.ts (kept in step by hand).
import type { XY } from './simplify';

/** A filled area: closed outlines and the rule that says which parts of them are inside. */
export interface Region { polys: XY[][]; evenOdd: boolean; box: [number, number, number, number] }

/** How close to an outline counts as on it, mm. */
const EPS = 0.005;

export function region(polys: XY[][], evenOdd: boolean): Region {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { polys, evenOdd, box: [x0, y0, x1, y1] };
}

/** Where a point is: strictly inside, strictly outside, or on an outline. */
export function locate(r: Region, x: number, y: number): 'in' | 'out' | 'on' {
  if (x < r.box[0] - EPS || x > r.box[2] + EPS || y < r.box[1] - EPS || y > r.box[3] + EPS) return 'out';
  let winding = 0, crossings = 0;
  for (const poly of r.polys) {
    for (let i = 0, n = poly.length; i < n; i++) {
      const [ax, ay] = poly[i]!, [bx, by] = poly[(i + 1) % n]!;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= EPS) return 'on';
      if ((ay <= y && y < by) || (by <= y && y < ay)) {
        if (ax + ((y - ay) / dy) * dx > x) { crossings++; winding += dy > 0 ? 1 : -1; }
      }
    }
  }
  return (r.evenOdd ? crossings % 2 === 1 : winding !== 0) ? 'in' : 'out';
}

/**
 * The parts of a line that are inside the region (`keep` 'in', for clipping) or outside it (`keep` 'out', for what a
 * later fill does not hide). A stretch running along the outline counts as kept either way: a clip includes its edge,
 * and a shape drawn against a fill's edge is not hidden by it.
 */
export function cut(line: XY[], r: Region, keep: 'in' | 'out'): XY[][] {
  let lx0 = Infinity, ly0 = Infinity, lx1 = -Infinity, ly1 = -Infinity;
  for (const [x, y] of line) { lx0 = Math.min(lx0, x); ly0 = Math.min(ly0, y); lx1 = Math.max(lx1, x); ly1 = Math.max(ly1, y); }
  if (lx1 < r.box[0] - EPS || lx0 > r.box[2] + EPS || ly1 < r.box[1] - EPS || ly0 > r.box[3] + EPS) return keep === 'out' ? [line] : [];

  const out: XY[][] = [];
  let cur: XY[] = [];
  const flush = () => { if (cur.length > 1) out.push(cur); cur = []; };
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!;
    const dx = bx - ax, dy = by - ay;
    const ts = [0, 1];
    if (!(Math.max(ax, bx) < r.box[0] || Math.min(ax, bx) > r.box[2] || Math.max(ay, by) < r.box[1] || Math.min(ay, by) > r.box[3])) {
      for (const poly of r.polys) {
        for (let k = 0, n = poly.length; k < n; k++) {
          const [px, py] = poly[k]!, [qx, qy] = poly[(k + 1) % n]!;
          const ex = qx - px, ey = qy - py, den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-12) continue;
          const t = ((px - ax) * ey - (py - ay) * ex) / den, u = ((px - ax) * dy - (py - ay) * dx) / den;
          if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
        }
      }
      ts.sort((a, b) => a - b);
    }
    for (let k = 1; k < ts.length; k++) {
      const t0 = ts[k - 1]!, t1 = ts[k]!;
      if (t1 - t0 < 1e-9) continue;
      const m = (t0 + t1) / 2;
      const where = locate(r, ax + dx * m, ay + dy * m);
      if (where === keep || where === 'on') {
        const from: XY = t0 === 0 ? [ax, ay] : [ax + dx * t0, ay + dy * t0];
        const to: XY = t1 === 1 ? [bx, by] : [ax + dx * t1, ay + dy * t1];
        if (!cur.length) cur.push(from);
        cur.push(to);
      } else flush();
    }
  }
  flush();
  return out;
}
