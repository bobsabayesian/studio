/** Cutting, trimming, joining and calming drawn paths. Places along a path are counted in sides: 2.5 is halfway along the third. */
import { cubicAt, fitCurves, type Cubic } from '../geo/fitcurve';
import { lengthOf, type XY } from '../geo/paths';
import { resample } from '../geo/pieces';
import { newId } from '../doc/types';
import { cubicOf, knotsOf, nearestOn, reversed, sides } from './edit';
import { canRound, linesOf, subOf, toPath, type Knot, type PathShape, type Shape } from './shapes';

const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]], mix = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], len = (a: XY) => Math.hypot(a[0], a[1]);
/** ends nearer than this meet, mm */
const MEET = 0.01;
const inLine = (k: Knot) => { if (!k.in || !k.out) return false; const a = len(k.in), b = len(k.out); return a > 1e-6 && b > 1e-6 && (k.in[0] * k.out[0] + k.in[1] * k.out[1]) / (a * b) < -0.9999; };
const plain = ({ round: _, ...k }: Knot): Knot => k;

/** The same line with its rounded corners made into curves of their own, so that a cut elsewhere cannot change them. */
export function baked(p: PathShape): PathShape {
  if (!p.knots.some((k, i) => k.round && canRound(p, i))) return { ...p, knots: p.knots.map(plain) };
  const s = subOf(p), out: Knot[] = [{ at: s.start }];
  for (const g of s.segs) {
    const last = out[out.length - 1]!, end = g[g.length - 1]!;
    if (g.length === 1) { if (len(sub(end, last.at)) > 1e-6) out.push({ at: end }); continue; }
    last.out = sub(g[0], last.at); out.push({ at: end, in: sub(g[1]!, end) });
  }
  if (p.closed && out.length > 2 && len(sub(out[out.length - 1]!.at, out[0]!.at)) < 1e-6) { const end = out.pop()!; if (end.in) out[0]!.in = end.in; }
  return { ...p, knots: out.map((k) => (inLine(k) ? { ...k, smooth: true as const } : k)) };
}
function part(c: Cubic, t0: number, t1: number): Cubic {
  const right = ([a, b, d, e]: Cubic, t: number): Cubic => { const q = mix(a, b, t), m = mix(b, d, t), r = mix(d, e, t), u = mix(q, m, t), v = mix(m, r, t); return [mix(u, v, t), v, r, e]; };
  const back = ([a, b, d, e]: Cubic): Cubic => [e, d, b, a], from = t0 > 0 ? right(c, t0) : c, k = t1 < 1 ? (t1 - t0) / (1 - t0) : 1;
  return k < 1 ? back(right(back(from), 1 - k)) : from;
}
/** The stretch of a path between two places along it, open. On a closed path the second may lie past the start. */
export function between(p: PathShape, a: number, b: number): Knot[] {
  const n = sides(p), out: Knot[] = [], set = (k: Knot, w: 'in' | 'out', v: XY) => { if (len(v) > 1e-9) k[w] = v; };
  for (let i = Math.floor(a); i < b; i++) {
    const t0 = Math.max(0, a - i), t1 = Math.min(1, b - i);
    if (t1 - t0 < 1e-9) continue;
    const { c, straight } = cubicOf(p, i % n), q = part(c, t0, t1);
    if (!out.length) out.push({ at: q[0] }); else if (p.knots[i % n]!.smooth) out[out.length - 1]!.smooth = true;
    const end: Knot = { at: q[3] };
    if (!straight) { set(out[out.length - 1]!, 'out', sub(q[1], q[0])); set(end, 'in', sub(q[2], q[3])); }
    out.push(end);
  }
  return out;
}
const real = (ks: Knot[]) => ks.length > 1 && lengthOf(linesOf({ id: '', kind: 'path', pen: '', closed: false, knots: ks })[0]?.pts ?? []) > 1e-3;
/** What is left of a path as shapes: the first keeps its name, so what refers to it still does. */
const pieces = (p: PathShape, list: Knot[][]): PathShape[] => { const { join: _, ...base } = p; return list.filter(real).map((knots, i) => ({ ...base, id: i ? newId() : p.id, knots, closed: false })); };

/** Cut a path at the place nearest to `at`. A closed one opens there; an open one becomes two. */
export function cutAt(shape: PathShape, at: XY): PathShape[] {
  const p = baked(shape), on = nearestOn(p, at), s = on.side + on.t, n = sides(p);
  return pieces(p, p.closed ? [between(p, s, s + n)] : [between(p, 0, s), between(p, s, n)]);
}

// ---- crossings

interface Bit { c: Cubic; straight: boolean; box: [number, number, number, number] }
const bit = (c: Cubic, straight: boolean): Bit => ({ c, straight, box: [Math.min(...c.map((q) => q[0])), Math.min(...c.map((q) => q[1])), Math.max(...c.map((q) => q[0])), Math.max(...c.map((q) => q[1]))] });
const line = (a: XY, b: XY) => bit([a, mix(a, b, 1 / 3), mix(a, b, 2 / 3), b], true);
const bitsOfPath = (p: PathShape): Bit[] => Array.from({ length: sides(p) }, (_, i) => { const { c, straight } = cubicOf(p, i); return bit(c, straight); });
function bitsOf(s: Shape): Bit[] {
  const p = toPath(s);
  return p ? bitsOfPath(baked(p)) : linesOf(s).flatMap((l) => l.pts.slice(1).map((q, i) => line(l.pts[i]!, q)));
}
const slope = ([a, b, c, d]: Cubic, t: number): XY => { const u = 1 - t, k = (i: 0 | 1) => 3 * (u * u * (b[i] - a[i]) + 2 * u * t * (c[i] - b[i]) + t * t * (d[i] - c[i])); return [k(0), k(1)]; };
/** Where two sides cross, as places along each. Ends that stop just short of a line count as reaching it. */
function meet(a: Bit, b: Bit): [number, number][] {
  if (a.box[0] > b.box[2] + MEET || b.box[0] > a.box[2] + MEET || a.box[1] > b.box[3] + MEET || b.box[1] > a.box[3] + MEET) return [];
  const steps = (q: Bit) => (q.straight ? 1 : 24), na = steps(a), nb = steps(b), pa = Array.from({ length: na + 1 }, (_, i) => cubicAt(a.c, i / na)), pb = Array.from({ length: nb + 1 }, (_, i) => cubicAt(b.c, i / nb)), out: [number, number][] = [];
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
    const r = sub(pa[i + 1]!, pa[i]!), s = sub(pb[j + 1]!, pb[j]!), o = sub(pb[j]!, pa[i]!), k = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(k) < 1e-12) continue;
    let t = (o[0] * s[1] - o[1] * s[0]) / k, u = (o[0] * r[1] - o[1] * r[0]) / k;
    const st = MEET / (len(r) || 1), su = MEET / (len(s) || 1);
    if (t < -st || t > 1 + st || u < -su || u > 1 + su) continue;
    t = (i + t) / na; u = (j + u) / nb;
    // the sides themselves, not the steps they were drawn with
    for (let n = 0; n < 8 && !(a.straight && b.straight); n++) { const d = sub(cubicAt(b.c, u), cubicAt(a.c, t)), va = slope(a.c, t), vb = slope(b.c, u), m = va[0] * vb[1] - va[1] * vb[0]; if (Math.abs(m) < 1e-12) break; t += (d[0] * vb[1] - d[1] * vb[0]) / m; u += (d[0] * va[1] - d[1] * va[0]) / m; }
    t = Math.max(0, Math.min(1, t)); u = Math.max(0, Math.min(1, u));
    if (len(sub(cubicAt(a.c, t), cubicAt(b.c, u))) < MEET * 2) out.push([t, u]);
  }
  return out;
}
/** The places along a path where other shapes, or the path itself, cross it, in order. */
export function crossingsOn(p: PathShape, others: Shape[]): number[] {
  const mine = bitsOfPath(p), n = mine.length, all: number[] = [], rest = others.flatMap(bitsOf);
  mine.forEach((a, i) => {
    for (const b of rest) for (const [t] of meet(a, b)) all.push(i + t);
    for (let j = i + 1; j < n; j++) for (const [t, u] of meet(a, mine[j]!)) {
      // where one side runs into the next is not a crossing
      if ((j === i + 1 && t > 1 - 1e-4 && u < 1e-4) || (p.closed && i === 0 && j === n - 1 && t < 1e-4 && u > 1 - 1e-4)) continue;
      all.push(i + t, j + u);
    }
  });
  return [...new Set(all.map((s) => (p.closed && s > n - 1e-6 ? 0 : s)))].sort((a, b) => a - b).filter((s, i, l) => !i || s - l[i - 1]! > 1e-5);
}
/** The stretch under `at`, from the crossing before it to the one after, and what is left of the path without it. */
export function trimAt(shape: PathShape, others: Shape[], at: XY): { gone: PathShape; left: PathShape[] } {
  const p = baked(shape), on = nearestOn(p, at), s = on.side + on.t, n = sides(p), xs = crossingsOn(p, others), { join: _, ...base } = p;
  const gone = (a: number, b: number): PathShape => ({ ...base, knots: between(p, a, b), closed: false });
  const before = xs.filter((x) => x <= s).at(-1), after = xs.find((x) => x > s);
  if (!p.closed) { const a = before ?? 0, b = after ?? n; return { gone: gone(a, b), left: pieces(p, [between(p, 0, a), between(p, b, n)]) }; }
  if (xs.length < 2) return { gone: p, left: [] };
  const a = before ?? xs[xs.length - 1]! - n, b = after ?? xs[0]! + n, from = a < 0 ? a + n : a, to = a < 0 ? b + n : b;
  return { gone: gone(from, to), left: pieces(p, [between(p, to % n, (to % n) + n - (to - from))]) };
}

// ---- joining and calming

type End = 'start' | 'end';
const endOf = (p: PathShape, e: End) => p.knots[e === 'end' ? p.knots.length - 1 : 0]!.at;
const merged = (a: Knot, b: Knot): Knot => { const k: Knot = { at: a.at, ...(a.in ? { in: a.in } : {}), ...(b.out ? { out: b.out } : {}) }; return inLine(k) ? { ...k, smooth: true } : k; };
/** Two open paths as one, by way of the ends named. Ends that do not meet get a straight side between them. */
export function joinEnds(a: PathShape, ea: End, b: PathShape, eb: End): PathShape {
  const A = (ea === 'end' ? a : reversed(a)).knots, B = (eb === 'start' ? b : reversed(b)).knots, x = plain(A[A.length - 1]!), y = plain(B[0]!);
  return { ...a, knots: [...A.slice(0, -1), ...(len(sub(x.at, y.at)) < MEET ? [merged(x, y)] : [x, y]), ...B.slice(1)] };
}
/** An open path closed: its ends become one point where they meet, and otherwise get a straight side between them. */
export function closeEnds(p: PathShape): PathShape {
  const ks = p.knots, x = plain(ks[ks.length - 1]!), y = plain(ks[0]!);
  if (ks.length < 3) return p;
  return { ...p, closed: true, knots: len(sub(x.at, y.at)) < MEET ? (ks.length > 3 || x.in || y.out ? [merged(x, y), ...ks.slice(1, -1)] : ks) : [y, ...ks.slice(1, -1), x] };
}
/** Open paths joined into one, nearest ends first. Where the last two ends meet, it is closed; so is a path given by itself. */
export function joinAll(paths: PathShape[]): PathShape | null {
  let list = paths.filter((p) => !p.closed);
  if (!list.length) return null;
  if (list.length === 1) return closeEnds(list[0]!);
  const ends = ['start', 'end'] as const;
  while (list.length > 1) {
    let best = { d: Infinity, i: 0, j: 1, a: 'end' as End, b: 'start' as End };
    list.forEach((p, i) => list.slice(i + 1).forEach((q, k) => { for (const a of ends) for (const b of ends) { const d = len(sub(endOf(p, a), endOf(q, b))); if (d < best.d) best = { d, i, j: i + 1 + k, a, b }; } }));
    const one = joinEnds(list[best.i]!, best.a, list[best.j]!, best.b);
    list = list.map((p, i) => (i === best.i ? one : p)).filter((_, i) => i !== best.j);
  }
  const p = list[0]!;
  return len(sub(endOf(p, 'start'), endOf(p, 'end'))) < MEET ? closeEnds(p) : p;
}
/** A calmer version of a wobbly line. Each use smooths away wobbles up to about a fiftieth of its length; its ends stay. */
export function calmer(shape: PathShape): PathShape {
  const p = baked(shape), path = linesOf(p)[0], total = path ? lengthOf(path.closed ? [...path.pts, path.pts[0]!] : path.pts) : 0;
  if (!path || total < 1 || path.pts.length < 3) return shape;
  const n = 400, step = total / n, wide = Math.max(0.6, total * 0.015), turns = Math.min(1500, Math.ceil(2 * (wide / step) ** 2));
  let pts = resample(path, n);
  for (let k = 0; k < turns; k++) pts = pts.map((q, i): XY => { if (!p.closed && (i === 0 || i === n - 1)) return q; const a = pts[(i + n - 1) % n]!, b = pts[(i + 1) % n]!; return [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4]; });
  return { ...p, knots: knotsOf(fitCurves(p.closed ? [...pts, pts[0]!] : pts, Math.max(0.03, total * 0.0004), 170), p.closed) };
}
