// Copied from moire/src/vector/fitcurve.ts (kept in step by hand).
import type { XY } from './simplify';

/** One cubic Bezier: start, two control points, end. */
export type Cubic = [XY, XY, XY, XY];

const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const add = (a: XY, b: XY): XY => [a[0] + b[0], a[1] + b[1]];
const mul = (a: XY, k: number): XY => [a[0] * k, a[1] * k];
const dot = (a: XY, b: XY) => a[0] * b[0] + a[1] * b[1];
const len = (a: XY) => Math.hypot(a[0], a[1]);
const unit = (a: XY): XY => { const l = len(a); return l < 1e-12 ? [0, 0] : [a[0] / l, a[1] / l]; };

const b0 = (u: number) => (1 - u) ** 3;
const b1 = (u: number) => 3 * u * (1 - u) ** 2;
const b2 = (u: number) => 3 * u * u * (1 - u);
const b3 = (u: number) => u ** 3;

/** A point on a cubic. */
export function cubicAt(c: Cubic, u: number): XY {
  return [b0(u) * c[0][0] + b1(u) * c[1][0] + b2(u) * c[2][0] + b3(u) * c[3][0], b0(u) * c[0][1] + b1(u) * c[1][1] + b2(u) * c[2][1] + b3(u) * c[3][1]];
}

/** The first derivative of a cubic at u. */
function d1(c: Cubic, u: number): XY {
  const a = mul(sub(c[1], c[0]), 3), b = mul(sub(c[2], c[1]), 3), e = mul(sub(c[3], c[2]), 3);
  const v = 1 - u;
  return add(add(mul(a, v * v), mul(b, 2 * v * u)), mul(e, u * u));
}

/** The second derivative of a cubic at u. */
function d2(c: Cubic, u: number): XY {
  const a = mul(add(sub(c[2], mul(c[1], 2)), c[0]), 6), b = mul(add(sub(c[3], mul(c[2], 2)), c[1]), 6);
  return add(mul(a, 1 - u), mul(b, u));
}

/** Where along the points (0 to 1, by distance) each one lies. */
function chordParams(pts: XY[], first: number, last: number): number[] {
  const u = [0];
  for (let i = first + 1; i <= last; i++) u.push(u[u.length - 1]! + len(sub(pts[i]!, pts[i - 1]!)));
  const total = u[u.length - 1]! || 1;
  return u.map((v) => v / total);
}

/** The least-squares cubic through pts[first..last] that leaves along t1 and arrives along t2, with each point at its parameter. */
function leastSquares(pts: XY[], first: number, last: number, u: number[], t1: XY, t2: XY): Cubic {
  const p0 = pts[first]!, p3 = pts[last]!;
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i <= last - first; i++) {
    const a1 = mul(t1, b1(u[i]!)), a2 = mul(t2, b2(u[i]!));
    c00 += dot(a1, a1); c01 += dot(a1, a2); c11 += dot(a2, a2);
    const tmp = sub(pts[first + i]!, add(mul(p0, b0(u[i]!) + b1(u[i]!)), mul(p3, b2(u[i]!) + b3(u[i]!))));
    x0 += dot(a1, tmp); x1 += dot(a2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  const segLength = len(sub(p3, p0));
  let alphaL = 0, alphaR = 0;
  if (Math.abs(det) > 1e-12) { alphaL = (x0 * c11 - x1 * c01) / det; alphaR = (c00 * x1 - c01 * x0) / det; }
  const eps = 1e-6 * segLength;
  // a control point behind its end, or absurdly far, means the fit failed: fall back to a third of the chord
  if (!(alphaL > eps) || !(alphaR > eps) || alphaL > 3 * segLength || alphaR > 3 * segLength) alphaL = alphaR = segLength / 3;
  return [p0, add(p0, mul(t1, alphaL)), add(p3, mul(t2, alphaR)), p3];
}

/** The largest distance of a point from the curve at its parameter, and which point it is. */
function maxError(pts: XY[], first: number, last: number, c: Cubic, u: number[]): { err: number; at: number } {
  let err = 0, at = Math.floor((first + last) / 2);
  for (let i = first + 1; i < last; i++) {
    const d = len(sub(cubicAt(c, u[i - first]!), pts[i]!));
    if (d > err) { err = d; at = i; }
  }
  return { err, at };
}

/** One Newton step on each point's parameter, towards the nearest place on the curve. */
function reparameterize(pts: XY[], first: number, last: number, c: Cubic, u: number[]): number[] {
  return u.map((v, k) => {
    const d = sub(cubicAt(c, v), pts[first + k]!);
    const q1 = d1(c, v), q2 = d2(c, v);
    const num = dot(d, q1), den = dot(q1, q1) + dot(d, q2);
    return Math.abs(den) < 1e-12 ? v : Math.min(1, Math.max(0, v - num / den));
  });
}

/** Cubics through one smooth run of points (no corners), each within `tol` of the points. */
function fitRun(pts: XY[], tol: number): Cubic[] {
  const n = pts.length;
  if (n < 2) return [];
  if (n === 2) { const [a, b] = [pts[0]!, pts[1]!]; return [[a, add(a, mul(sub(b, a), 1 / 3)), add(a, mul(sub(b, a), 2 / 3)), b]]; }
  const out: Cubic[] = [];
  // explicit stack, so a long run cannot overflow the call stack; the left half is pushed last so it comes out first
  const stack: { first: number; last: number; t1: XY; t2: XY }[] = [{ first: 0, last: n - 1, t1: unit(sub(pts[1]!, pts[0]!)), t2: unit(sub(pts[n - 2]!, pts[n - 1]!)) }];
  while (stack.length) {
    const { first, last, t1, t2 } = stack.pop()!;
    if (last - first === 1) {
      const a = pts[first]!, b = pts[last]!, third = len(sub(b, a)) / 3;
      out.push([a, add(a, mul(t1, third)), add(b, mul(t2, third)), b]);
      continue;
    }
    let u = chordParams(pts, first, last);
    let c = leastSquares(pts, first, last, u, t1, t2);
    let { err, at } = maxError(pts, first, last, c, u);
    for (let it = 0; it < 4 && err >= tol && err < tol * 6; it++) {
      u = reparameterize(pts, first, last, c, u);
      c = leastSquares(pts, first, last, u, t1, t2);
      ({ err, at } = maxError(pts, first, last, c, u));
    }
    if (err < tol) { out.push(c); continue; }
    at = Math.min(last - 1, Math.max(first + 1, at));
    const centre = unit(sub(pts[at - 1]!, pts[at + 1]!));
    stack.push({ first: at, last, t1: mul(centre, -1), t2 });
    stack.push({ first, last: at, t1, t2: centre });
  }
  return out;
}

/**
 * A polyline as cubic Beziers, each within `tol` of the points (Schneider's least-squares fit: a cubic through a run of points that
 * leaves and arrives along the line's own direction, refined by moving each point to its nearest place on the curve, and split where it
 * does not fit). The line is cut at its corners, where it turns by more than `cornerDeg` in one step, so a corner stays sharp.
 * The curves are in order and each starts where the last ended. A line of fewer than two distinct points gives none.
 */
export function fitCurves(line: XY[], tol: number, cornerDeg = 55): Cubic[] {
  const pts: XY[] = [];
  for (const p of line) if (!pts.length || len(sub(p, pts[pts.length - 1]!)) > 1e-6) pts.push(p);
  if (pts.length < 2) return [];
  const cos = Math.cos((cornerDeg * Math.PI) / 180);
  const out: Cubic[] = [];
  let start = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = sub(pts[i]!, pts[i - 1]!), b = sub(pts[i + 1]!, pts[i]!);
    const la = len(a), lb = len(b);
    if (la > 0 && lb > 0 && dot(a, b) / (la * lb) < cos) { out.push(...fitRun(pts.slice(start, i + 1), tol)); start = i; }
  }
  out.push(...fitRun(pts.slice(start), tol));
  return out;
}
