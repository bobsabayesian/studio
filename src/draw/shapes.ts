/** Shapes drawn by hand, kept as what they are (corners, curves, words) and turned into lines only when drawn. */
import { flattenSub, type Sub } from '../geo/pathdata';
import { apply, boundsOf, multiply, translate, turnAbout, type Bounds, type Matrix, type Path, type XY } from '../geo/paths';
import { FACES, write, type Face } from '../geo/strokefont';

/** One point of a path. `in` and `out` are its curve handles, measured from it; a side without handles is straight. */
export interface Knot { at: XY; in?: XY; out?: XY; /** the radius a corner between two straight sides is rounded to */ round?: number; /** the handles stay in line with each other */ smooth?: true }
interface Base { id: string; pen: string; /** shapes picked together */ group?: string; /** closed shapes that make up one, so an inner outline is a hole */ join?: string }
export interface PathShape extends Base { kind: 'path'; knots: Knot[]; closed: boolean }
export interface OvalShape extends Base { kind: 'oval'; at: XY; rx: number; ry: number; turn: number }
/** A polygon, or a star when `depth` is over 0 (how far its inner corners are drawn in, 0 to 1). */
export interface RegularShape extends Base { kind: 'regular'; at: XY; r: number; sides: number; depth: number; turn: number; round: number }
export interface TextShape extends Base { kind: 'text'; at: XY; text: string; size: number; face: Face; align: 'left' | 'middle' | 'right'; turn: number }
export type Shape = PathShape | OvalShape | RegularShape | TextShape;

export const MAX_SHAPES = 3000, MAX_KNOTS = 15_000, MAX_TEXT = 2000;
const K = 0.5522847498307936;
const r4 = (n: number) => Math.round(n * 1e4) / 1e4 || 0;
const xy = (p: XY): XY => [r4(p[0]), r4(p[1])];

// ---- shape to curves to lines

const unit = (a: XY, b: XY): { d: XY; l: number } => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { d: l ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : [0, 0], l }; };
const side = (n: number, i: number, closed: boolean): number | null => (i >= 0 && i < n ? i : closed ? (i + n) % n : null);
const straight = (a: Knot, b: Knot) => !a.out && !b.in;
/** Whether the corner lies between two straight sides, which is where it can be rounded. */
export function canRound(p: Pick<PathShape, 'knots' | 'closed'>, i: number): boolean {
  const n = p.knots.length, a = side(n, i - 1, p.closed), b = side(n, i + 1, p.closed);
  return n > 2 && a !== null && b !== null && straight(p.knots[a]!, p.knots[i]!) && straight(p.knots[i]!, p.knots[b]!);
}
/** Part of a circle as cubics, each a quarter turn or less. */
function arcSegs([cx, cy]: XY, r: number, a0: number, sweep: number): [XY, XY, XY][] {
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)), s = sweep / n, k = (4 / 3) * Math.tan(s / 4) * r;
  return Array.from({ length: n }, (_, i): [XY, XY, XY] => { const a = a0 + i * s, b = a + s, [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]; return [[cx + r * ca - k * sa, cy + r * sa + k * ca], [cx + r * cb + k * sb, cy + r * sb - k * cb], [cx + r * cb, cy + r * sb]]; });
}
/** A path's true outline, with its corners rounded. */
export function subOf(p: Pick<PathShape, 'knots' | 'closed'>): Sub {
  const { knots: ks, closed } = p, n = ks.length;
  const ends = ks.map((k, i): { enter: XY; leave: XY; arc: [XY, XY, XY][] } => {
    const plain = { enter: k.at, leave: k.at, arc: [] };
    if (!k.round || !canRound(p, i)) return plain;
    const pi = side(n, i - 1, closed)!, ni = side(n, i + 1, closed)!, a = unit(k.at, ks[pi]!.at), b = unit(k.at, ks[ni]!.at), dot = a.d[0] * b.d[0] + a.d[1] * b.d[1], angle = Math.acos(Math.max(-1, Math.min(1, dot)));
    if (!a.l || !b.l || angle < 1e-4 || angle > Math.PI - 1e-4) return plain;
    // two rounded corners share the side between them
    const most = Math.min(a.l * (ks[pi]!.round && canRound(p, pi) ? 0.5 : 1), b.l * (ks[ni]!.round && canRound(p, ni) ? 0.5 : 1)), t = Math.min(most, k.round / Math.tan(angle / 2)), r = t * Math.tan(angle / 2);
    const enter: XY = [k.at[0] + a.d[0] * t, k.at[1] + a.d[1] * t], leave: XY = [k.at[0] + b.d[0] * t, k.at[1] + b.d[1] * t], m: XY = [a.d[0] + b.d[0], a.d[1] + b.d[1]], far = r / Math.sin(angle / 2) / Math.hypot(...m), c: XY = [k.at[0] + m[0] * far, k.at[1] + m[1] * far];
    const a0 = Math.atan2(enter[1] - c[1], enter[0] - c[0]), turn = Math.PI - angle, way = a.d[0] * b.d[1] - a.d[1] * b.d[0] > 0 ? -1 : 1;
    const arc = arcSegs(c, r, a0, way * turn); arc[arc.length - 1]![2] = leave;
    return { enter, leave, arc };
  });
  const segs: Sub['segs'] = [];
  for (let i = 1; i < (closed ? n + 1 : n); i++) {
    const a = ks[i - 1]!, b = ks[i % n]!, e = ends[i % n]!;
    if (straight(a, b)) segs.push([e.enter]);
    else segs.push([[a.at[0] + (a.out?.[0] ?? 0), a.at[1] + (a.out?.[1] ?? 0)], [b.at[0] + (b.in?.[0] ?? 0), b.at[1] + (b.in?.[1] ?? 0)], b.at]);
    segs.push(...e.arc);
  }
  return { start: closed ? ends[0]!.leave : ks[0]!.at, segs, closed };
}
/** A shape as a path, which is what it becomes when one of its points is edited. Words stay words. */
export function toPath(s: Shape): PathShape | null {
  const { id, pen, group, join } = s, base = { id, pen, ...(group ? { group } : {}), ...(join ? { join } : {}) };
  if (s.kind === 'path') return s;
  if (s.kind === 'text') return null;
  const c = Math.cos((s.turn * Math.PI) / 180), q = Math.sin((s.turn * Math.PI) / 180), spin = ([x, y]: XY): XY => xy([x * c - y * q, x * q + y * c]), put = (p: XY): XY => { const [x, y] = spin(p); return [r4(s.at[0] + x), r4(s.at[1] + y)]; };
  if (s.kind === 'oval') { const { rx, ry } = s; return { ...base, kind: 'path', closed: true, knots: ([[[rx, 0], [0, ry]], [[0, ry], [-rx, 0]], [[-rx, 0], [0, -ry]], [[0, -ry], [rx, 0]]] as [XY, XY][]).map(([at, to]) => ({ at: put(at), in: spin([-to[0] * K, -to[1] * K]), out: spin([to[0] * K, to[1] * K]), smooth: true })) }; }
  const n = s.depth > 0 ? s.sides * 2 : s.sides;
  return { ...base, kind: 'path', closed: true, knots: Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2, r = s.depth > 0 && i % 2 ? s.r * (1 - s.depth) : s.r; return { at: put([r * Math.cos(a), r * Math.sin(a)]), ...(s.round ? { round: s.round } : {}) }; }) };
}
/** What the pen draws for a shape, within `tolerance` of its true curve. */
export function linesOf(s: Shape, tolerance = 0.02): Path[] {
  if (s.kind === 'text') { const a = (s.turn * Math.PI) / 180; return s.text.split('\n').flatMap((line, i) => write(line, [s.at[0] - Math.sin(a) * i * s.size * 1.7, s.at[1] + Math.cos(a) * i * s.size * 1.7], { size: s.size, pen: s.pen, face: s.face, align: s.align, turn: s.turn })); }
  const p = toPath(s)!;
  if (p.knots.length < 2) return [];
  const pts = flattenSub(subOf(p), tolerance);
  return [{ pts, closed: p.closed && pts.length > 2, pen: s.pen }];
}
/** All of a layer's shapes as lines. Joined ones share a group, so tools that fill see their holes. */
export function drawShapes(shapes: Shape[], tolerance = 0.02): Path[] {
  const joins = new Map<string, number>();
  return shapes.flatMap((s) => {
    const lines = linesOf(s, tolerance);
    if (!s.join) return lines;
    if (!joins.has(s.join)) joins.set(s.join, joins.size + 1);
    return lines.map((l) => (l.closed ? { ...l, group: joins.get(s.join!)! } : l));
  });
}
export const boxOf = (shapes: Shape[]): Bounds | null => boundsOf(shapes.flatMap((s) => linesOf(s, 0.05)));

// ---- moving, turning and scaling

/** From a drawing's own measure (mm from its middle) to the page. */
export const toPage = (place: { x: number; y: number; turn: number; scale: number }, w: number, h: number): Matrix => multiply(translate(place.x, place.y), multiply(turnAbout([w / 2, h / 2], place.turn, place.scale), translate(w / 2, h / 2)));
export function inverse([a, b, c, d, e, f]: Matrix): Matrix { const k = a * d - b * c; return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]; }
export const scaleAbout = ([x, y]: XY, sx: number, sy: number): Matrix => [sx, 0, 0, sy, x - sx * x, y - sy * y];

/** A shape moved by any matrix. What the matrix would spoil (an oval leaned over, say) becomes a path. */
export function moved(s: Shape, m: Matrix): Shape {
  const [a, b, c, d] = m, size = Math.sqrt(Math.abs(a * d - b * c)), tiny = 1e-9 * (Math.abs(a) + Math.abs(b) + Math.abs(c) + Math.abs(d));
  const even = Math.abs(a - d) < tiny && Math.abs(b + c) < tiny, flipped = Math.abs(a + d) < tiny && Math.abs(b - c) < tiny, by = (Math.atan2(b, a) * 180) / Math.PI;
  const wrap = (t: number) => r4(((((t + 180) % 360) + 360) % 360) - 180);
  if (s.kind === 'path') {
    const lean = (v: XY): XY => [a * v[0] + c * v[1], b * v[0] + d * v[1]];
    return { ...s, knots: s.knots.map((k) => ({ ...k, at: apply(m, k.at), ...(k.in ? { in: lean(k.in) } : {}), ...(k.out ? { out: lean(k.out) } : {}), ...(k.round ? { round: k.round * size } : {}) })) };
  }
  if (s.kind === 'text') return { ...s, at: apply(m, s.at), size: s.size * size, turn: even ? wrap(s.turn + by) : s.turn };
  if (s.kind === 'oval') {
    if (even) return { ...s, at: apply(m, s.at), rx: s.rx * size, ry: s.ry * size, turn: wrap(s.turn + by) };
    if (flipped) return { ...s, at: apply(m, s.at), rx: s.rx * size, ry: s.ry * size, turn: wrap(by - s.turn) };
    if (!s.turn && Math.abs(b) < tiny && Math.abs(c) < tiny) return { ...s, at: apply(m, s.at), rx: s.rx * Math.abs(a), ry: s.ry * Math.abs(d) };
  }
  if (s.kind === 'regular') {
    if (even) return { ...s, at: apply(m, s.at), r: s.r * size, round: s.round * size, turn: wrap(s.turn + by) };
    // a mirror image: its first corner points the other way round
    if (flipped) return { ...s, at: apply(m, s.at), r: s.r * size, round: s.round * size, turn: wrap(by + 180 - s.turn) };
  }
  return moved(toPath(s)!, m);
}
/** Numbers as they are kept: to a ten-thousandth of a mm, so points put in the same place are exactly the same. */
export function tidy(s: Shape): Shape {
  if (s.kind === 'path') return { ...s, knots: s.knots.map((k) => ({ ...k, at: xy(k.at), ...(k.in ? { in: xy(k.in) } : {}), ...(k.out ? { out: xy(k.out) } : {}), ...(k.round ? { round: r4(k.round) } : {}) })) };
  if (s.kind === 'text') return { ...s, at: xy(s.at), size: r4(s.size) };
  if (s.kind === 'oval') return { ...s, at: xy(s.at), rx: r4(s.rx), ry: r4(s.ry) };
  return { ...s, at: xy(s.at), r: r4(s.r), round: r4(s.round) };
}

// ---- reading shapes from a file

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const FAR = 10_000, num = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
const point = (v: unknown): XY | null => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= FAR) ? [v[0], v[1]] : null);
const tag = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : undefined);
/** Shapes made safe to use. What cannot be read is left out. */
export function cleanShapes(raw: unknown, pens: string[], idOf: (v: unknown) => string): Shape[] {
  let knots = 0;
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_SHAPES).flatMap((s): Shape[] => {
    if (!isObj(s)) return [];
    const group = tag(s.group), join = tag(s.join), base = () => ({ id: idOf(s.id), pen: pens.includes(s.pen as string) ? (s.pen as string) : pens[0]!, ...(group ? { group } : {}), ...(join ? { join } : {}) }), at = point(s.at), turn = num(s.turn, -360, 360, 0);
    if (s.kind === 'path') {
      const list = (Array.isArray(s.knots) ? s.knots : []).flatMap((k): Knot[] => { const p = isObj(k) ? point(k.at) : null; if (!p || ++knots > MAX_KNOTS) return []; const q = k as Record<string, unknown>, a = point(q.in), b = point(q.out), round = num(q.round, 0, 1000, 0); return [{ at: p, ...(a ? { in: a } : {}), ...(b ? { out: b } : {}), ...(round ? { round } : {}), ...(q.smooth === true ? { smooth: true as const } : {}) }]; });
      return list.length > 1 ? [{ ...base(), kind: 'path', knots: list, closed: s.closed === true }] : [];
    }
    if (!at) return [];
    if (s.kind === 'oval') return [{ ...base(), kind: 'oval', at, rx: num(s.rx, 0.01, FAR, 10), ry: num(s.ry, 0.01, FAR, 10), turn }];
    if (s.kind === 'regular') return [{ ...base(), kind: 'regular', at, r: num(s.r, 0.01, FAR, 10), sides: Math.round(num(s.sides, 3, 60, 6)), depth: num(s.depth, 0, 0.95, 0), turn, round: num(s.round, 0, 1000, 0) }];
    if (s.kind === 'text' && typeof s.text === 'string') return [{ ...base(), kind: 'text', at, text: s.text.slice(0, MAX_TEXT), size: num(s.size, 0.3, 1000, 8), face: FACES.find(([f]) => f === s.face)?.[0] ?? 'sans', align: (['left', 'middle', 'right'] as const).find((a) => a === s.align) ?? 'left', turn }];
    return [];
  });
}
