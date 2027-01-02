/** Pulling a point being placed to something nearby. Everything is in mm on the page. */
import type { XY } from '../geo/paths';
import { anchorsOf, linesOf, type Shape, type Tie } from './shapes';

export type Mark = 'point' | 'middle' | 'crossing' | 'centre' | 'page' | 'grid';
export interface Targets { points: { at: XY; kind: Mark; tie?: Tie }[]; /** every line, for finding crossings near the pointer */ lines: XY[][]; /** upright and level lines: the page's edges, margins and middle */ xs: number[]; ys: number[]; grid: number | null }
export interface Snapped { at: XY; kind: Mark | null; /** the upright and level lines it was pulled to */ x?: number; y?: number; /** the point of a shape it is on */ tie?: Tie }

export function targetsOf(shapes: Shape[], page: { widthMm: number; heightMm: number; marginMm: number } | null, grid: number | null, objects = true): Targets {
  const points: Targets['points'] = [], lines: XY[][] = [];
  if (objects) for (const s of shapes) {
    // a measured length is not itself something to draw from
    if (s.kind === 'dimension') continue;
    for (const l of linesOf(s, 0.02)) lines.push(l.closed ? [...l.pts, l.pts[0]!] : l.pts);
    for (const { at, knot } of anchorsOf(s)) points.push({ at, kind: knot < 0 ? 'centre' : Number.isInteger(knot) ? 'point' : 'middle', tie: { shape: s.id, knot } });
  }
  if (!page) return { points, lines, xs: [], ys: [], grid };
  const { widthMm: w, heightMm: h, marginMm: m } = page;
  return { points, lines, xs: [0, m, w / 2, w - m, w], ys: [0, m, h / 2, h - m, h], grid };
}
/** Where lines cross within `reach` of a place. */
function crossings(lines: XY[][], [x, y]: XY, reach: number): XY[] {
  const near: [XY, XY][] = [];
  for (const l of lines) for (let i = 1; i < l.length; i++) { const a = l[i - 1]!, b = l[i]!; if (Math.min(a[0], b[0]) <= x + reach && Math.max(a[0], b[0]) >= x - reach && Math.min(a[1], b[1]) <= y + reach && Math.max(a[1], b[1]) >= y - reach) near.push([a, b]); if (near.length > 400) return []; }
  const out: XY[] = [];
  near.forEach(([a, b], i) => near.slice(i + 1).forEach(([c, d]) => {
    const r: XY = [b[0] - a[0], b[1] - a[1]], s: XY = [d[0] - c[0], d[1] - c[1]], k = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(k) < 1e-12) return;
    const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / k, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / k;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push([a[0] + t * r[0], a[1] + t * r[1]]);
  }));
  return out;
}
const closest = (list: number[], v: number, reach: number): number | undefined => list.reduce<number | undefined>((m, q) => (Math.abs(q - v) <= reach && (m === undefined || Math.abs(q - v) < Math.abs(m - v)) ? q : m), undefined);

/** A point of a shape comes first, then the page's lines, then the grid. */
export function snap(p: XY, t: Targets, reach: number): Snapped {
  let best: Snapped | null = null, least = reach;
  // at the same distance a real point beats a crossing
  for (const q of [...t.points, ...crossings(t.lines, p, reach).map((at): Targets['points'][number] => ({ at, kind: 'crossing' }))]) { const d = Math.hypot(q.at[0] - p[0], q.at[1] - p[1]); if (d < least - 1e-6) { least = d; best = { at: q.at, kind: q.kind, ...(q.tie ? { tie: q.tie } : {}) }; } }
  if (best) return best;
  const x = closest(t.xs, p[0], reach), y = closest(t.ys, p[1], reach), g = t.grid, on = (v: number) => (g ? Math.round(v / g) * g : v);
  return { at: [x ?? on(p[0]), y ?? on(p[1])], kind: x !== undefined || y !== undefined ? 'page' : g ? 'grid' : null, ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}) };
}
/** How far to move something, when its own points (`anchors`) may be pulled. `box` is its middle and edges. */
export function snapMove(by: XY, anchors: XY[], box: { x0: number; y0: number; x1: number; y1: number }, t: Targets, reach: number): { by: XY; mark: Snapped | null } {
  let best: { by: XY; mark: Snapped } | null = null, least = reach;
  for (const a of anchors) for (const q of t.points) { const d = Math.hypot(a[0] + by[0] - q.at[0], a[1] + by[1] - q.at[1]); if (d < least) { least = d; best = { by: [q.at[0] - a[0], q.at[1] - a[1]], mark: { at: q.at, kind: q.kind } }; } }
  if (best) return best;
  const axis = (k: 0 | 1, lo: number, hi: number, lines: number[]): { v: number; line?: number } => {
    let m: { v: number; line?: number } | null = null, near = reach;
    for (const e of [lo, (lo + hi) / 2, hi]) { const q = closest(lines, e + by[k], near); if (q !== undefined && Math.abs(q - e - by[k]) < near) { near = Math.abs(q - e - by[k]); m = { v: q - e, line: q }; } }
    return m ?? { v: t.grid ? Math.round((lo + by[k]) / t.grid) * t.grid - lo : by[k] };
  };
  const x = axis(0, box.x0, box.x1, t.xs), y = axis(1, box.y0, box.y1, t.ys);
  return { by: [x.v, y.v], mark: x.line !== undefined || y.line !== undefined ? { at: [box.x0 + x.v, box.y0 + y.v], kind: 'page', ...(x.line !== undefined ? { x: x.line } : {}), ...(y.line !== undefined ? { y: y.line } : {}) } : null };
}
