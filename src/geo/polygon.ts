/** Work on single polygons. */
import { joinPaths, type Bounds, type Path, type XY } from './paths';

/** Above 0 when the corners run clockwise on the page, below 0 the other way. */
export const area = (q: XY[]) => q.reduce((n, [x, y], i) => { const [u, v] = q[(i + 1) % q.length]!; return n + (x * v - u * y) / 2; }, 0);
/** The average of the corners. */
export const centroid = (q: XY[]): XY => { const n = q.length; return [q.reduce((s, v) => s + v[0], 0) / n, q.reduce((s, v) => s + v[1], 0) / n]; };

/** The part of a convex polygon on the side of a line where n·p <= d. */
export function halfPlane(poly: XY[], nx: number, ny: number, d: number): XY[] {
  const out: XY[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]!, da = a[0] * nx + a[1] * ny - d, db = b[0] * nx + b[1] * ny - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  });
  return out.length >= 3 ? out : [];
}
export const rect = (b: Bounds): XY[] => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];

/** The piece with `d` taken off all round; empty when nothing would be left. */
export function inset(poly: XY[], d: number): XY[] {
  if (d <= 0) return poly;
  const s = Math.sign(area(poly)) || 1, n = poly.length;
  const edges = poly.map((a, i) => { const b = poly[(i + 1) % n]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (s * -(b[1] - a[1])) / l, ny = (s * (b[0] - a[0])) / l; return { nx, ny, c: a[0] * nx + a[1] * ny + d }; });
  const out = edges.map((e, i): XY => { const p = edges[(i + n - 1) % n]!, det = p.nx * e.ny - p.ny * e.nx; return Math.abs(det) < 1e-9 ? [poly[i]![0] + e.nx * d, poly[i]![1] + e.ny * d] : [(p.c * e.ny - e.c * p.ny) / det, (p.nx * e.c - e.nx * p.c) / det]; });
  // turned inside out, or an edge running backwards: the piece was thinner than the gap
  const back = out.some((a, i) => { const b = out[(i + 1) % n]!, p = poly[i]!, q = poly[(i + 1) % n]!; return (b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]) < 0; });
  return back || Math.sign(area(out)) !== s ? [] : out;
}

/** Cells round the sites: everywhere nearer to one site than to any other. Larger `weight`s (mm) give larger cells. Sites left without any room give an empty cell. */
export function voronoiCells(b: Bounds, sites: XY[], weight?: number[]): XY[][] {
  const order = sites.map((_, i) => i), most = weight ? Math.max(0, ...weight) ** 2 : 0;
  return sites.map((s, i) => {
    let cell = rect(b);
    const far = (j: number) => (sites[j]![0] - s[0]) ** 2 + (sites[j]![1] - s[1]) ** 2, w = weight ? weight[i]! ** 2 : 0;
    // nearest first, stopping when a site is too far off to cut anything
    const dist = Float64Array.from(order, far), near = order.slice().sort((p, q) => dist[p]! - dist[q]!);
    let reach = Infinity;
    for (const j of near) {
      if (j === i) continue;
      if (dist[j]! - most > 2 * Math.sqrt(dist[j]!) * reach) break;
      const t = sites[j]!, d2 = dist[j]!;
      if (d2 < 1e-12) { if (j < i) return []; continue; }
      cell = halfPlane(cell, t[0] - s[0], t[1] - s[1], (t[0] ** 2 + t[1] ** 2 - s[0] ** 2 - s[1] ** 2 + w - (weight ? weight[j]! ** 2 : 0)) / 2);
      if (!cell.length) return [];
      reach = Math.sqrt(Math.max(...cell.map(([x, y]) => (x - s[0]) ** 2 + (y - s[1]) ** 2)));
    }
    return cell;
  });
}
/** The true middle of a polygon's area. */
export function middle(q: XY[]): XY {
  let n = 0, x = 0, y = 0;
  const [ox, oy] = q[0]!;
  q.forEach((p, i) => { const r = q[(i + 1) % q.length]!, k = (p[0] - ox) * (r[1] - oy) - (r[0] - ox) * (p[1] - oy); n += k; x += k * (p[0] + r[0] - 2 * ox); y += k * (p[1] + r[1] - 2 * oy); });
  return Math.abs(n) < 1e-12 ? centroid(q) : [ox + x / (3 * n), oy + y / (3 * n)];
}

/** The edges of polygons that fit together, each drawn once however many share it. Corners must meet corners. */
export function sharedEdges(polys: XY[][], pen: string, snap = 1e-4): Path[] {
  const ids = new Map<string, number>(), at: XY[] = [];
  const corner = ([x, y]: XY): number => {
    const i = Math.round(x / snap), j = Math.round(y / snap);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = ids.get(`${i + a},${j + b}`); if (k !== undefined) return k; }
    ids.set(`${i},${j}`, at.length); at.push([x, y]);
    return at.length - 1;
  };
  const seen = new Set<string>(), out: Path[] = [];
  for (const q of polys) {
    const k = q.map(corner);
    k.forEach((a, i) => { const b = k[(i + 1) % k.length]!, key = a < b ? `${a},${b}` : `${b},${a}`; if (a === b || seen.has(key)) return; seen.add(key); out.push({ pts: [at[a]!, at[b]!], closed: false, pen }); });
  }
  return joinPaths(out);
}
/** A convex polygon with `d` taken off all round; edges may vanish on the way, and it is empty when nothing is left. */
export function shrink(poly: XY[], d: number): XY[] {
  if (d <= 0) return poly;
  const s = Math.sign(area(poly)) || 1;
  return poly.reduce((cell, a, i) => {
    const b = poly[(i + 1) % poly.length]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!cell.length || l < 1e-9) return cell;
    const nx = (s * (b[1] - a[1])) / l, ny = (s * -(b[0] - a[0])) / l;
    return halfPlane(cell, nx, ny, a[0] * nx + a[1] * ny - d);
  }, poly);
}
