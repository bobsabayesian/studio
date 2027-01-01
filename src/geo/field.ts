/**
 * How far every place is from the nearest line: inside shapes counts below 0. The lines of equal distance are what
 * concentric rings, merged outlines and margins round a shape are made of.
 */
import { contours } from 'd3-contour';
import { drawn, ToolError, type Bounds, type Path, type XY } from './paths';
import { simplifyXY } from './simplify';

export interface Field { x0: number; y0: number; step: number; w: number; h: number; d: Float64Array; /** the shape nearest to each place */ near: Int32Array }
const MAX_NODES = 1_500_000;

/** The closed lines as shapes, each with its holes. */
export function shapesOf(paths: Path[]): XY[][][] {
  const by = new Map<string, XY[][]>();
  paths.forEach((p, i) => { if (!p.closed || p.pts.length < 3) return; const k = p.group === undefined ? `p${i}` : `g${p.group}`, at = by.get(k); if (at) at.push(p.pts); else by.set(k, [p.pts]); });
  return [...by.values()];
}
export const boundsOfShapes = (shapes: XY[][][], pad = 0): Bounds => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of shapes) for (const r of s) for (const [x, y] of r) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
};

/** Distances over a box, exact at the corners of a grid `step` mm apart. `lines` count as edges with no inside. */
export function distanceField(shapes: XY[][][], b: Bounds, step: number, lines: XY[][] = []): Field {
  const w = Math.ceil((b.x1 - b.x0) / step) + 1, h = Math.ceil((b.y1 - b.y0) / step) + 1;
  if (!(w * h <= MAX_NODES)) throw new ToolError('This is too fine for such a large drawing. Use wider spacing.');
  const { x0, y0 } = b, ax: number[] = [], ay: number[] = [], bx: number[] = [], by: number[] = [], own: number[] = [];
  const seg = (p: XY, q: XY, k: number) => { ax.push(p[0]); ay.push(p[1]); bx.push(q[0]); by.push(q[1]); own.push(k); };
  shapes.forEach((s, k) => s.forEach((r) => r.forEach((p, i) => seg(p, r[(i + 1) % r.length]!, k))));
  lines.forEach((l, k) => { for (let i = 1; i < l.length; i++) seg(l[i - 1]!, l[i]!, shapes.length + k); });
  const best = new Int32Array(w * h).fill(-1), d = new Float64Array(w * h).fill(Infinity);
  const far = (s: number, x: number, y: number) => { const dx = bx[s]! - ax[s]!, dy = by[s]! - ay[s]!, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax[s]!) * dx + (y - ay[s]!) * dy) / l)) : 0; return Math.hypot(x - ax[s]! - t * dx, y - ay[s]! - t * dy); };
  const offer = (i: number, j: number, s: number) => { const v = far(s, x0 + i * step, y0 + j * step), k = j * w + i; if (v < d[k]!) { d[k] = v; best[k] = s; } };
  // corners beside a line know it at once; the rest hear of it from their neighbours, sweeping both ways
  for (let s = 0; s < ax.length; s++) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx[s]! - ax[s]!, by[s]! - ay[s]!) / step));
    for (let k = 0; k <= n; k++) {
      const i = Math.floor((ax[s]! + ((bx[s]! - ax[s]!) * k) / n - x0) / step), j = Math.floor((ay[s]! + ((by[s]! - ay[s]!) * k) / n - y0) / step);
      for (let q = Math.max(0, j - 1); q <= Math.min(h - 1, j + 2); q++) for (let p = Math.max(0, i - 1); p <= Math.min(w - 1, i + 2); p++) offer(p, q, s);
    }
  }
  // a line far outside the box still counts inside it
  if (ax.length && !best.some((s) => s >= 0)) for (let s = 0; s < ax.length; s++) offer(0, 0, s);
  const hear = (i: number, j: number, di: number, dj: number) => { const p = i + di, q = j + dj; if (p < 0 || q < 0 || p >= w || q >= h) return; const s = best[q * w + p]!; if (s >= 0 && s !== best[j * w + i]) offer(i, j, s); };
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < h; j++) { for (let i = 0; i < w; i++) { hear(i, j, -1, 0); hear(i, j, 0, -1); hear(i, j, -1, -1); hear(i, j, 1, -1); } for (let i = w - 1; i >= 0; i--) hear(i, j, 1, 0); }
    for (let j = h - 1; j >= 0; j--) { for (let i = w - 1; i >= 0; i--) { hear(i, j, 1, 0); hear(i, j, 0, 1); hear(i, j, 1, 1); hear(i, j, -1, 1); } for (let i = 0; i < w; i++) hear(i, j, -1, 0); }
  }
  // inside any shape is below 0
  const inside = new Uint8Array(w * h);
  for (const s of shapes) {
    const rows = new Map<number, number[]>();
    for (const r of s) r.forEach((p, i) => {
      const q = r[(i + 1) % r.length]!, lo = Math.min(p[1], q[1]), hi = Math.max(p[1], q[1]);
      // asked of each row itself, never worked out by dividing: a corner lying on a row must count exactly once
      for (let j = Math.max(0, Math.floor((lo - y0) / step) - 1); j < h && y0 + j * step < hi; j++) { const y = y0 + j * step; if (y < lo) continue; const x = p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]), at = rows.get(j); if (at) at.push(x); else rows.set(j, [x]); }
    });
    for (const [j, xs] of rows) { xs.sort((p, q) => p - q); for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k]! - x0) / step)); i < w && x0 + i * step < xs[k + 1]!; i++) inside[j * w + i] = 1; }
  }
  const near = new Int32Array(w * h);
  for (let k = 0; k < d.length; k++) { near[k] = best[k]! < 0 ? -1 : own[best[k]!]!; if (inside[k]) d[k] = -d[k]!; }
  return { x0, y0, step, w, h, d, near };
}

/** The distance at any place, read between the grid's corners. */
export function distanceAt(f: Field, x: number, y: number): number {
  const u = Math.max(0, Math.min(f.w - 1.000001, (x - f.x0) / f.step)), v = Math.max(0, Math.min(f.h - 1.000001, (y - f.y0) / f.step)), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, k = j * f.w + i;
  return (f.d[k]! * (1 - s) + f.d[k + 1]! * s) * (1 - t) + (f.d[k + f.w]! * (1 - s) + f.d[k + f.w + 1]! * s) * t;
}

/** Outlines of everywhere nearer than `level`, as shapes with their holes. The box must reach past them. */
export function outlinesAt(f: Pick<Field, 'x0' | 'y0' | 'step' | 'w' | 'h'>, d: ArrayLike<number>, level: number, tolerance = 0.01): XY[][][] {
  const v = Array.from(d, (n) => -n);
  const found = contours().size([f.w, f.h]).thresholds([-level])(v)[0]!;
  return found.coordinates.map((poly) => poly.map((ring) => simplifyXY(ring.map(([x, y]): XY => [f.x0 + (x! - 0.5) * f.step, f.y0 + (y! - 0.5) * f.step]), tolerance).slice(0, -1)).filter((r) => r.length >= 3)).filter((s) => s.length);
}

/** A grid fine enough to look smooth, and not so fine that it is slow. */
export const gridStep = (b: Bounds, finest = 0.15, nodes = 260_000): number => Math.max(finest, Math.sqrt(((b.x1 - b.x0) * (b.y1 - b.y0)) / nodes));

/** Distances to a chosen layer: to the edges of its closed shapes, or to its lines when it has none. */
export function layerField(paths: Path[], b: Bounds): { field: Field; closed: boolean } {
  const shapes = shapesOf(paths);
  return { field: distanceField(shapes, b, gridStep(b), paths.filter((p) => !p.closed || p.pts.length < 3).map(drawn)), closed: shapes.length > 0 };
}
