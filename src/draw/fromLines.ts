/** Finished lines made into shapes whose points can be edited. */
import { newId } from '../doc/types';
import { fitCurves, type Cubic } from '../geo/fitcurve';
import { countPoints, drawn, ToolError, type Path, type XY } from '../geo/paths';
import { simplifyXY } from '../geo/simplify';
import { MAX_KNOTS, MAX_SHAPES, type Knot, type Shape } from './shapes';

/** how far a shape may be from the line it was made from, mm */
const TOLERANCE = 0.02;
const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]], len = (a: XY) => Math.hypot(a[0], a[1]);
function isStraight([a, b, c, d]: Cubic): boolean { const v = sub(d, a), l = len(v); return l > 1e-9 && [b, c].every((q) => { const w = sub(q, a), t = (w[0] * v[0] + w[1] * v[1]) / l; return Math.abs(w[0] * v[1] - w[1] * v[0]) / l < 0.003 && t > -1e-6 && t < l + 1e-6; }); }

/** A line as few points as it needs: corners with straight sides where that does it, and curves elsewhere. */
export function knotsFrom(p: Path): Knot[] {
  const line = drawn(p), corners = simplifyXY(line, 0.005), curves = corners.length > 4 ? fitCurves(line, TOLERANCE, 40) : [];
  let out: Knot[];
  if (!curves.length || corners.length <= curves.length + 1) out = corners.map((at) => ({ at }));
  else {
    out = [{ at: curves[0]![0] }];
    for (const c of curves) { const end: Knot = { at: c[3] }; if (!isStraight(c)) { out[out.length - 1]!.out = sub(c[1], c[0]); end.in = sub(c[2], c[3]); } out.push(end); }
  }
  if (p.closed && out.length > 2) { const end = out.pop()!; if (end.in) out[0]!.in = end.in; }
  return out.map((k) => { if (!k.in || !k.out) return k; const a = len(k.in), b = len(k.out); return a > 1e-6 && b > 1e-6 && (k.in[0] * k.out[0] + k.in[1] * k.out[1]) / (a * b) < -0.999 ? { ...k, smooth: true as const } : k; });
}
/** All of a layer's lines as shapes. Outlines that belong together stay so, with their holes. */
export function shapesFrom(paths: Path[]): Shape[] {
  const no = (n: number, what: string, most: number) => new ToolError(`This is too much to edit by hand: ${n.toLocaleString('en')} ${what}, and a drawing holds ${most.toLocaleString('en')}. Simplify it first, or turn one of the layers under it into a drawing.`);
  const list = paths.filter((p) => p.pts.length > 1);
  if (list.length > MAX_SHAPES) throw no(list.length, 'lines', MAX_SHAPES);
  // curves need far fewer points than the lines they came from, but not this much fewer
  if (countPoints(list) > MAX_KNOTS * 60) throw no(countPoints(list), 'points', MAX_KNOTS);
  const joins = new Map<number, string>(), sizes = new Map<number, number>();
  for (const p of list) if (p.closed && p.group !== undefined) sizes.set(p.group, (sizes.get(p.group) ?? 0) + 1);
  let count = 0;
  return list.flatMap((p): Shape[] => {
    const knots = knotsFrom(p);
    if (knots.length < 2) return [];
    if ((count += knots.length) > MAX_KNOTS) throw no(count, 'points or more', MAX_KNOTS);
    const g = p.closed && (sizes.get(p.group!) ?? 0) > 1 ? p.group! : null;
    if (g !== null && !joins.has(g)) joins.set(g, newId());
    return [{ id: newId(), kind: 'path', pen: p.pen, closed: p.closed && knots.length > 2, knots, ...(g !== null ? { join: joins.get(g)! } : {}) }];
  });
}
/** The smooth line through points that `throughPoints` draws, as a path with the same points and their handles. */
export function knotsThrough(p: XY[]): Knot[] {
  if (p.length < 3) return p.map((at) => ({ at }));
  const n = p.length, at = (i: number): XY => (i < 0 ? [2 * p[0]![0] - p[1]![0], 2 * p[0]![1] - p[1]![1]] : i >= n ? [2 * p[n - 1]![0] - p[n - 2]![0], 2 * p[n - 1]![1] - p[n - 2]![1]] : p[i]!), gap = (q: XY, r: XY) => Math.max(1e-4, Math.sqrt(len(sub(q, r))));
  const ks: Knot[] = p.map((q) => ({ at: q }));
  for (let i = 0; i < n - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], x = gap(a, b), y = gap(b, c), z = gap(c, d);
    const first = (k: 0 | 1) => (x * x * c[k] - y * y * a[k] + (2 * x * x + 3 * x * y + y * y) * b[k]) / (3 * x * (x + y)), second = (k: 0 | 1) => (z * z * b[k] - y * y * d[k] + (2 * z * z + 3 * z * y + y * y) * c[k]) / (3 * z * (z + y));
    ks[i]!.out = [first(0) - b[0], first(1) - b[1]]; ks[i + 1]!.in = [second(0) - c[0], second(1) - c[1]];
  }
  return ks.map((k) => (k.in && k.out ? { ...k, smooth: true as const } : k));
}
