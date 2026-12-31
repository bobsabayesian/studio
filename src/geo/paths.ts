import { cut, region, type Region } from './region';
import { simplifyXY, type XY } from './simplify';

export type { XY };

/** One pen stroke, in mm on the page (top-left origin). */
export interface Path {
  pts: XY[];
  /** the pen goes back to the first point, which is not repeated at the end of `pts` */
  closed: boolean;
  /** the id of a pen of the document */
  pen: string;
  /** closed paths with the same number make up one shape, so a ring inside another is a hole */
  group?: number;
}

export interface Bounds { x0: number; y0: number; x1: number; y1: number }

/** A mistake in the settings that the person can put right: shown beside the layer. */
export class ToolError extends Error {}

/** More points than this in one layer would freeze the page and never be plotted. */
export const MAX_POINTS = 2_000_000;
export function assertSize(points: number): void {
  if (points > MAX_POINTS) throw new ToolError(`This would make ${Math.round(points / 1e6)} million points. Use fewer copies or wider spacing.`);
}
export const countPoints = (paths: Path[]): number => paths.reduce((n, p) => n + p.pts.length, 0);

export function boundsOf(paths: Path[]): Bounds | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (const [x, y] of p.pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return x0 <= x1 ? { x0, y0, x1, y1 } : null;
}

/** The points as the pen visits them: a closed path comes back to its start. */
export const drawn = (p: Path): XY[] => (p.closed && p.pts.length ? [...p.pts, p.pts[0]!] : p.pts);

export function lengthOf(pts: XY[]): number {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return n;
}
export const totalLength = (paths: Path[]): number => paths.reduce((n, p) => n + lengthOf(drawn(p)), 0);

/** A path from the points a pen visits: closed when it ends where it began. */
export function fromLine(pts: XY[], pen: string, group?: number): Path {
  const a = pts[0], b = pts[pts.length - 1];
  const closed = pts.length > 3 && !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
  return { pts: closed ? pts.slice(0, -1) : pts, closed, pen, ...(group !== undefined ? { group } : {}) };
}

/** x' = a x + c y + e, y' = b x + d y + f (as in SVG). */
export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const apply = (m: Matrix, [x, y]: XY): XY => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
/** A turn of `deg` (clockwise on the page) and a scaling, about a point. */
export function turnAbout([cx, cy]: XY, deg: number, scale = 1): Matrix {
  // quarter turns are exact, so symmetric things stay symmetric
  const q = ((deg % 360) + 360) % 360;
  const exact: Record<number, [number, number]> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };
  const [c, s] = exact[q] ?? [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const a = c * scale, b = s * scale;
  return [a, b, -b, a, cx - a * cx + b * cy, cy - b * cx - a * cy];
}
/** The mirror image across the line through `c` in direction `deg`. */
export function reflectAcross([cx, cy]: XY, deg: number): Matrix {
  const t = (2 * deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return [c, s, s, -c, cx - c * cx - s * cy, cy - s * cx + c * cy];
}
export const transformPaths = (paths: Path[], m: Matrix): Path[] =>
  m.every((v, i) => v === IDENTITY[i]) ? paths : paths.map((p) => ({ ...p, pts: p.pts.map((q) => apply(m, q)) }));

/** Several copies in one list: each copy's shapes stay shapes of their own. */
export function copies(paths: Path[], matrices: Matrix[]): Path[] {
  assertSize(countPoints(paths) * matrices.length);
  const span = paths.reduce((m, p) => Math.max(m, p.group ?? -1), -1) + 1;
  return matrices.flatMap((m, k) => transformPaths(paths, m).map((p) => (p.group === undefined || !k ? p : { ...p, group: p.group + span * k })));
}

/** The parts of a path inside (or outside) a region. A closed path that is not cut stays closed. */
export function clipPath(p: Path, r: Region, keep: 'in' | 'out' = 'in'): Path[] {
  const line = drawn(p);
  const parts = cut(line, r, keep);
  if (!p.closed) return parts.map((pts) => ({ pts, closed: false, pen: p.pen }));
  if (!parts.length) return [];
  const start = line[0]!;
  const same = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1];
  const first = parts[0]!, last = parts[parts.length - 1]!;
  if (parts.length === 1 && same(first[0]!, start) && same(first[first.length - 1]!, start) && first.length >= line.length) return [p];
  // the start of a closed path is not a cut: join the piece before it to the piece after it
  if (parts.length > 1 && same(first[0]!, start) && same(last[last.length - 1]!, start)) {
    parts.shift();
    parts[parts.length - 1] = [...last, ...first.slice(1)];
  }
  return parts.map((pts) => ({ pts, closed: false, pen: p.pen }));
}
export const clipPaths = (paths: Path[], r: Region, keep: 'in' | 'out' = 'in'): Path[] => paths.flatMap((p) => clipPath(p, r, keep));

export const boxRegion = (x0: number, y0: number, x1: number, y1: number): Region => region([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]], false);

/** Clip to an upright box, exactly: every point that is left lies in it. Quicker than a region for a whole page. */
export function clipToBox(paths: Path[], b: Bounds): Path[] {
  const inside = ([x, y]: XY) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
  const pin = ([x, y]: XY): XY => [Math.min(b.x1, Math.max(b.x0, x)), Math.min(b.y1, Math.max(b.y0, y))];
  const r = boxRegion(b.x0, b.y0, b.x1, b.y1);
  return paths.flatMap((p) => (p.pts.every(inside) ? [p] : clipPath(p, r).map((q) => ({ ...q, pts: q.pts.map(pin) })))).filter((p) => p.pts.length > 1);
}

/** Cut long steps up so that no step is longer than `step`; the shape does not change. */
export function subdivide(pts: XY[], step: number): XY[] {
  const out: XY[] = pts.length ? [pts[0]!] : [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
    const n = Math.min(100_000, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
    out.push([bx, by]);
  }
  return out;
}

/** Bend paths through `f`, adding points so straight lines can curve, then dropping the ones that make no difference. */
export function bend(paths: Path[], f: (p: XY) => XY, step = 0.5, tolerance = 0.01): Path[] {
  assertSize(totalLength(paths) / step);
  return paths.map((p) => {
    const line = simplifyXY(subdivide(drawn(p), step).map(f), tolerance);
    return { ...p, pts: p.closed ? line.slice(0, -1) : line };
  }).filter((p) => p.pts.length > 1);
}

/** Points at even steps along a line, with the direction there and how far along they are. */
export function walkLine(pts: XY[], step: number): { p: XY; dir: XY; at: number }[] {
  const total = lengthOf(pts);
  if (!(total > 0)) return [];
  const n = Math.max(1, Math.ceil(total / step));
  assertSize(n);
  const out: { p: XY; dir: XY; at: number }[] = [];
  let seg = 1, before = 0;
  const len = (i: number) => Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  let here = len(1);
  for (let k = 0; k <= n; k++) {
    const at = (total * k) / n;
    while (seg < pts.length - 1 && (before + here < at || here === 0)) { before += here; seg++; here = len(seg); }
    const a = pts[seg - 1]!, b = pts[seg]!;
    const t = here ? Math.min(1, Math.max(0, (at - before) / here)) : 0;
    const dir: XY = here ? [(b[0] - a[0]) / here, (b[1] - a[1]) / here] : [1, 0];
    out.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], dir, at });
  }
  return out;
}

/**
 * Join lines that meet end to end, so the pen is not lifted between them. Where more than two ends meet, they are
 * paired as they come. Lines of different pens are never joined.
 */
export function joinPaths(paths: Path[], tolerance = 1e-3): Path[] {
  const open = paths.filter((p) => !p.closed && p.pts.length > 1);
  const done = paths.filter((p) => p.closed);
  // ends are filed by grid cell, and looked up in the neighbouring cells too so rounding cannot part a pair
  const cells = new Map<string, { path: number; end: 0 | 1 }[]>();
  const cell = ([x, y]: XY): [number, number] => [Math.round(x / tolerance), Math.round(y / tolerance)];
  const endOf = (i: number, end: 0 | 1): XY => (end ? open[i]!.pts[open[i]!.pts.length - 1]! : open[i]!.pts[0]!);
  open.forEach((_, i) => ([0, 1] as const).forEach((end) => {
    const [cx, cy] = cell(endOf(i, end)), k = `${cx},${cy}`;
    const at = cells.get(k);
    if (at) at.push({ path: i, end }); else cells.set(k, [{ path: i, end }]);
  }));
  const used = new Uint8Array(open.length);
  const take = (at: XY, pen: string): { path: number; end: 0 | 1 } | null => {
    const [cx, cy] = cell(at);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const e of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
        if (used[e.path] || open[e.path]!.pen !== pen) continue;
        const q = endOf(e.path, e.end);
        if (Math.hypot(q[0] - at[0], q[1] - at[1]) <= tolerance) return e;
      }
    }
    return null;
  };
  const grow = (pts: XY[], pen: string): XY[] => {
    for (;;) {
      const next = take(pts[pts.length - 1]!, pen);
      if (!next) return pts;
      used[next.path] = 1;
      const more = open[next.path]!.pts;
      const add = next.end ? [...more].reverse() : more;
      for (let i = 1; i < add.length; i++) pts.push(add[i]!);
    }
  };
  const out: Path[] = [];
  open.forEach((p, i) => {
    if (used[i]) return;
    used[i] = 1;
    const forward = grow([...p.pts], p.pen);
    const pts = grow(forward.reverse(), p.pen).reverse();
    const a = pts[0]!, b = pts[pts.length - 1]!;
    const loop = pts.length > 3 && Math.hypot(a[0] - b[0], a[1] - b[1]) <= tolerance;
    out.push({ pts: loop ? pts.slice(0, -1) : pts, closed: loop, pen: p.pen });
  });
  return [...done, ...out];
}

/** A circle with just enough points to look round (within 0.02 mm). */
export function circlePts(cx: number, cy: number, r: number, tolerance = 0.02): XY[] {
  const n = Math.max(8, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - tolerance / Math.max(r, tolerance * 2)))));
  return Array.from({ length: n }, (_, i): XY => [cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI)]);
}
/** An arc from angle a0 to a1 (radians), ends included. */
export function arcPts(cx: number, cy: number, r: number, a0: number, a1: number, tolerance = 0.02): XY[] {
  const step = 2 * Math.acos(Math.max(0, 1 - tolerance / Math.max(r, tolerance * 2)));
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step));
  return Array.from({ length: n + 1 }, (_, i): XY => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
}
