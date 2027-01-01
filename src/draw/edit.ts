/** Changes to hand-drawn shapes. Each returns a new shape and leaves the old one alone. */
import { cubicAt, fitCurves, type Cubic } from '../geo/fitcurve';
import { lengthOf, translate, type XY } from '../geo/paths';
import { boxOf, moved, type Knot, type PathShape, type Shape } from './shapes';

const add = (a: XY, b: XY): XY => [a[0] + b[0], a[1] + b[1]], sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]], mul = (a: XY, k: number): XY => [a[0] * k, a[1] * k], len = (a: XY) => Math.hypot(a[0], a[1]), mix = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** How many sides a path has. Side `i` runs from point `i` to the next. */
export const sides = (p: PathShape) => (p.closed ? p.knots.length : p.knots.length - 1);
/** One side as a cubic; `null` handles on both ends make it straight. */
export function cubicOf(p: PathShape, i: number): { c: Cubic; straight: boolean } {
  const a = p.knots[i]!, b = p.knots[(i + 1) % p.knots.length]!, straight = !a.out && !b.in;
  return { c: straight ? [a.at, mix(a.at, b.at, 1 / 3), mix(a.at, b.at, 2 / 3), b.at] : [a.at, add(a.at, a.out ?? [0, 0]), add(b.at, b.in ?? [0, 0]), b.at], straight };
}
/** The place on a path nearest to `q`. */
export function nearestOn(p: PathShape, q: XY): { side: number; t: number; d: number; at: XY } {
  let best = { side: 0, t: 0, d: Infinity, at: p.knots[0]!.at };
  for (let i = 0; i < sides(p); i++) {
    const { c, straight } = cubicOf(p, i), look = (t: number) => { const at = cubicAt(c, t), d = len(sub(at, q)); if (d < best.d) best = { side: i, t, d, at }; return d; };
    if (straight) { const v = sub(c[3], c[0]), l = v[0] * v[0] + v[1] * v[1]; look(l ? Math.max(0, Math.min(1, ((q[0] - c[0][0]) * v[0] + (q[1] - c[0][1]) * v[1]) / l)) : 0); continue; }
    let t = 0, least = Infinity;
    for (let k = 0; k <= 24; k++) { const d = look(k / 24); if (d < least) { least = d; t = k / 24; } }
    for (let w = 1 / 24; w > 1e-7; w /= 2) for (const u of [t - w, t + w]) if (u >= 0 && u <= 1) { const d = look(u); if (d < least) { least = d; t = u; } }
  }
  return best;
}
/** A point more on a side, without changing its line. */
export function addKnot(p: PathShape, i: number, t: number): PathShape {
  const { c, straight } = cubicOf(p, i), j = (i + 1) % p.knots.length, ks = p.knots.map((k) => ({ ...k }));
  let knot: Knot = { at: mix(c[0], c[3], t) };
  if (!straight) {
    const a = mix(c[0], c[1], t), m = mix(c[1], c[2], t), b = mix(c[2], c[3], t), d = mix(a, m, t), e = mix(m, b, t), at = mix(d, e, t);
    ks[i]!.out = sub(a, c[0]); ks[j]!.in = sub(b, c[3]);
    knot = { at, in: sub(d, at), out: sub(e, at), smooth: true };
  }
  ks.splice(i + 1, 0, knot);
  return { ...p, knots: ks };
}
/** Without some of its points; null when too few are left to draw. */
export function dropKnots(p: PathShape, which: number[]): PathShape | null {
  const knots = p.knots.filter((_, i) => !which.includes(i));
  return knots.length < 2 ? null : { ...p, knots, closed: p.closed && knots.length > 2 };
}
/** Move some points. Their handles go with them. */
export const shiftKnots = (p: PathShape, which: number[], by: XY): PathShape => ({ ...p, knots: p.knots.map((k, i) => (which.includes(i) ? { ...k, at: add(k.at, by) } : k)) });
/** Pull one handle to a place. On a smooth point the other handle swings round to stay in line. */
export function pullHandle(p: PathShape, i: number, which: 'in' | 'out', to: XY): PathShape {
  return { ...p, knots: p.knots.map((k, j) => {
    if (j !== i) return k;
    const v = sub(to, k.at), other = which === 'in' ? 'out' : 'in', o = k[other], l = len(v), { round: _, ...rest } = k;
    return { ...rest, [which]: v, ...(k.smooth && o && l > 1e-9 ? { [other]: mul(v, -len(o) / l) } : {}) };
  }) };
}
/** Make a corner smooth, with handles along the line between its neighbours, or a smooth point a plain corner. */
export function setSmooth(p: PathShape, i: number, on: boolean): PathShape {
  if (!p.knots[i]) return p;
  const n = p.knots.length, k = p.knots[i]!, before = p.knots[i - 1] ?? (p.closed ? p.knots[n - 1] : undefined), after = p.knots[i + 1] ?? (p.closed ? p.knots[0] : undefined);
  let knot: Knot = { at: k.at };
  if (on) {
    const way = sub((after ?? k).at, (before ?? k).at), l = len(way) || 1, d = mul(way, 1 / l);
    knot = { at: k.at, ...(before ? { in: mul(d, -len(sub(k.at, before.at)) / 3) } : {}), ...(after ? { out: mul(d, len(sub(after.at, k.at)) / 3) } : {}), smooth: true };
  }
  return { ...p, knots: p.knots.map((q, j) => (j === i ? knot : q)) };
}
export const reversed = (p: PathShape): PathShape => ({ ...p, knots: [...p.knots].reverse().map(({ in: a, out: b, ...k }) => ({ ...k, ...(b ? { in: b } : {}), ...(a ? { out: a } : {}) })) });

// ---- making paths

/** Curves that follow one another as the points of a path. */
export function knotsOf(cs: Cubic[], closed = false): Knot[] {
  if (!cs.length) return [];
  const out: Knot[] = [{ at: cs[0]![0] }];
  for (const c of cs) { out[out.length - 1]!.out = sub(c[1], c[0]); out.push({ at: c[3], in: sub(c[2], c[3]) }); }
  if (closed && out.length > 2) { const end = out.pop()!; out[0]!.in = end.in!; }
  for (const k of out) { if (!k.in || !k.out) continue; const a = len(k.in), b = len(k.out); if (a > 1e-6 && b > 1e-6 && (k.in[0] * k.out[0] + k.in[1] * k.out[1]) / (a * b) < -0.995) k.smooth = true; }
  return out;
}
/** A freehand stroke as a few smooth curves. `loose` is how far they may stray from it, mm. */
export function tidyStroke(raw: XY[], loose: number, closed: boolean): Knot[] {
  const pts: XY[] = [];
  for (const p of raw) if (!pts.length || len(sub(p, pts[pts.length - 1]!)) >= loose) pts.push(p);
  const last = raw[raw.length - 1];
  if (last && pts.length > 1 && len(sub(last, pts[pts.length - 1]!)) > 1e-6) pts.push(last);
  if (pts.length < 2) return [];
  if (closed) pts.push(pts[0]!);
  // the hand's small shake, and the steps between pixels, are evened out
  const calm = pts.map((p, i): XY => (i === 0 || i === pts.length - 1 ? p : mix(p, mix(pts[i - 1]!, pts[i + 1]!, 0.5), 0.5)));
  return knotsOf(fitCurves(calm, loose, 60), closed);
}
function arcKnots(c: XY, r: number, a0: number, sweep: number): Knot[] {
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)), s = sweep / n, k = (4 / 3) * Math.tan(s / 4) * r;
  return Array.from({ length: n + 1 }, (_, i): Knot => { const a = a0 + i * s, u: XY = [Math.cos(a), Math.sin(a)], v: XY = [-u[1] * k, u[0] * k]; return { at: add(c, mul(u, r)), ...(i ? { in: mul(v, -1) } : {}), ...(i < n ? { out: v } : {}), ...(i && i < n ? { smooth: true as const } : {}) }; });
}
const TURN = 2 * Math.PI, wrap = (a: number) => ((a % TURN) + TURN) % TURN;
/** The arc from `a` to `b` by way of `q`. In a line, it is a straight line. */
export function arcThrough(a: XY, q: XY, b: XY): Knot[] {
  const d = 2 * (a[0] * (q[1] - b[1]) + q[0] * (b[1] - a[1]) + b[0] * (a[1] - q[1])), s = (p: XY) => p[0] * p[0] + p[1] * p[1];
  if (Math.abs(d) < 1e-6 * (1 + len(sub(a, b)) ** 2)) return [{ at: a }, { at: b }];
  const c: XY = [(s(a) * (q[1] - b[1]) + s(q) * (b[1] - a[1]) + s(b) * (a[1] - q[1])) / d, (s(a) * (b[0] - q[0]) + s(q) * (a[0] - b[0]) + s(b) * (q[0] - a[0])) / d], r = len(sub(a, c));
  const at = (p: XY) => Math.atan2(p[1] - c[1], p[0] - c[0]), a0 = at(a), toB = wrap(at(b) - a0), toQ = wrap(at(q) - a0), ks = arcKnots(c, r, a0, toQ <= toB ? toB : toB - TURN);
  ks[0]!.at = a; ks[ks.length - 1]!.at = b;
  return ks;
}
/** The arc from `a` to `b` that sets off in direction `dir`, so it runs on smoothly from a line that ends at `a`. */
export function arcTangent(a: XY, dir: XY, b: XY): Knot[] {
  const v = sub(b, a), l = len(v), cross = dir[0] * v[1] - dir[1] * v[0];
  if (l < 1e-9 || Math.abs(cross) < 1e-6 * l * len(dir)) return [{ at: a }, { at: b }];
  const u = mul(dir, 1 / len(dir)), n: XY = [-u[1], u[0]], r = (l * l) / (2 * (v[0] * n[0] + v[1] * n[1])), c = add(a, mul(n, r)), a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), a1 = Math.atan2(b[1] - c[1], b[0] - c[0]), turn = wrap(a1 - a0), ks = arcKnots(c, Math.abs(r), a0, r > 0 ? turn : turn - TURN);
  ks[0]!.at = a; ks[ks.length - 1]!.at = b;
  return ks;
}
/** The way an open path is heading where it ends (or starts, seen from outside). */
export function heading(p: PathShape, end: 'start' | 'end'): XY {
  const q = end === 'end' ? p : reversed(p), n = q.knots.length, k = q.knots[n - 1]!, { c } = cubicOf(q, n - 2);
  const v = k.in && len(k.in) > 1e-6 ? mul(k.in, -1) : sub(k.at, c[2]);
  return len(v) > 1e-6 ? v : sub(k.at, c[0]);
}

// ---- arranging

export type Edge = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
/** Shapes that are grouped move as one. */
export function units(shapes: Shape[]): Shape[][] {
  const by = new Map<string, Shape[]>();
  for (const s of shapes) { const k = s.group ?? s.join ?? `#${s.id}`; by.set(k, [...(by.get(k) ?? []), s]); }
  return [...by.values()];
}
export function align(shapes: Shape[], to: Edge): Shape[] {
  const all = boxOf(shapes);
  if (!all) return shapes;
  return units(shapes).flatMap((u) => { const b = boxOf(u); if (!b) return u; const by: XY = [to === 'left' ? all.x0 - b.x0 : to === 'right' ? all.x1 - b.x1 : to === 'centre' ? (all.x0 + all.x1 - b.x0 - b.x1) / 2 : 0, to === 'top' ? all.y0 - b.y0 : to === 'bottom' ? all.y1 - b.y1 : to === 'middle' ? (all.y0 + all.y1 - b.y0 - b.y1) / 2 : 0]; return u.map((s) => moved(s, translate(...by))); });
}
/** The same space between each and the next. The outer two stay where they are. */
export function distribute(shapes: Shape[], way: 'across' | 'down'): Shape[] {
  const list = units(shapes).flatMap((u) => { const b = boxOf(u); return b ? [{ u, a: way === 'across' ? b.x0 : b.y0, b: way === 'across' ? b.x1 : b.y1 }] : []; }).sort((p, q) => p.a + p.b - q.a - q.b);
  if (list.length < 3) return shapes;
  const gap = (list[list.length - 1]!.b - list[0]!.a - list.reduce((n, l) => n + l.b - l.a, 0)) / (list.length - 1);
  let at = list[0]!.a;
  return list.flatMap((l) => { const by = at - l.a; at += l.b - l.a + gap; return l.u.map((s) => moved(s, way === 'across' ? translate(by, 0) : translate(0, by))); });
}
export const longEnough = (pts: XY[], least: number) => lengthOf(pts) >= least;
