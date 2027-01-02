/** What the drawing tools do with the pointer. Places are in mm on the page; a layer that was moved or turned keeps its shapes in its own measure. */
import { addKnot, align, arcTangent, arcThrough, distribute, dropKnots, heading, nearestOn, pullHandle, reversed, setSmooth, shiftKnots, tidyStroke, units, type Edge } from '../draw/edit';
import { inside, shapeAt, shapesIn } from '../draw/hit';
import { calmer, cutAt, joinAll, joinEnds, trimAt } from '../draw/cut';
import { boxOf, follow, inverse, MAX_KNOTS, MAX_SHAPES, moved, scaleAbout, tidy, toPage, toPath, type DimensionShape, type PathShape, type Shape, type Tie } from '../draw/shapes';
import { snap, snapMove, targetsOf, type Snapped, type Targets } from '../draw/snap';
import { allLayers, copyShapes, findLayer, insertAbove, usedLayers } from '../doc/tree';
import { HOME, newId, type DrawingLayer, type Layer } from '../doc/types';
import { lengthOf, turnAbout, type Bounds, type Matrix, type XY } from '../geo/paths';
import { changeLayer, changeLayers, docNow, engine, pageNow, say, seal, select, setPref, useStudio, type Tool } from './store';

/** The pointer: where it is, how many mm a screen pixel is, and the keys held. */
export interface Point { at: XY; px: number; shift?: boolean; alt?: boolean; touch?: boolean }
const { getState: get, setState: set } = useStudio;
/** how near, in screen pixels, counts as touching */
const near = (p: Point) => (p.touch ? 16 : 7) * p.px;
const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---- the layer being drawn on

export const drawingLayer = (): DrawingLayer | null => { const l = findLayer(pageNow().layers, get().selected); return l?.kind === 'drawing' && (!l.hidden || asGuide(l)) ? l : null; };
/** A hidden drawing that another layer uses, as a cut or a path to follow, can still be edited. */
export const asGuide = (l: Layer): boolean => !!l.hidden && allLayers(pageNow().layers).some((q) => usedLayers(q).includes(l.id));
const matrixOf = (l: DrawingLayer | null): Matrix => { const p = pageNow(); return toPage(l?.place ?? HOME, p.widthMm, p.heightMm); };
/** A layer's shapes as they lie on the page. */
export const onPage = (l: DrawingLayer | null): Shape[] => { const m = matrixOf(l); return l ? l.shapes.map((s) => moved(s, m)) : []; };
export const chosenOnPage = (l = drawingLayer()): Shape[] => { const { chosen } = get(), m = matrixOf(l); return l ? l.shapes.filter((s) => chosen.includes(s.id)).map((s) => moved(s, m)) : []; };
/** Put back shapes given as they lie on the page. Those left out are as they were; `null` takes one away, and a list puts several in its place. */
function put(next: Map<string, Shape | Shape[] | null>, key: string | null = null) {
  const l = drawingLayer();
  if (!l) return;
  const back = inverse(matrixOf(l));
  changeLayer<DrawingLayer>(l.id, (q) => ({ ...q, shapes: follow(q.shapes, q.shapes.flatMap((s) => { const n = next.get(s.id); return n === undefined ? [s] : (Array.isArray(n) ? n : n ? [n] : []).map((m) => tidy(moved(m, back))); })) }), key);
}
const putAll = (shapes: Shape[], key: string | null = null) => put(new Map(shapes.map((s) => [s.id, s])), key);
/** Change each chosen shape, seen as it lies on the page. */
export const changeChosen = (f: (s: Shape) => Shape | null, key: string | null = null) => put(new Map(chosenOnPage().map((s) => [s.id, f(s)])), key);

/** A shape slid along. A measured length that is tied to shapes which stay slides only away from them or nearer. */
function slid(s: Shape, [x, y]: XY, along: string[]): Shape {
  if (s.kind !== 'dimension' || ![s.tieA, s.tieB].some((t) => t && !along.includes(t.shape))) return moved(s, [1, 0, 0, 1, x, y]);
  const l = dist(s.a, s.b) || 1;
  return { ...s, off: s.off + (-(s.b[1] - s.a[1]) * x + (s.b[0] - s.a[0]) * y) / l };
}
/** A shape turned or scaled by hand. The lettering of a measured length keeps its size. */
const reshaped = (s: Shape, m: Matrix): Shape => { const q = moved(s, m); return q.kind === 'dimension' ? { ...q, size: (s as typeof q).size } : q; };

export function ink(): string { const { pen } = get().nib, pens = docNow().pens; return pens.some((p) => p.id === pen) ? pen : pens[0]!.id; }
/** Add shapes, given as they lie on the page, to the chosen drawing or else to a new one above the chosen layer. */
export function addShapes(shapes: Shape[], choose = true): boolean {
  const l = drawingLayer(), knots = (list: Shape[]) => list.reduce((n, s) => n + (s.kind === 'path' ? s.knots.length : 1), 0);
  if (l && (l.shapes.length + shapes.length > MAX_SHAPES || knots(l.shapes) + knots(shapes) > MAX_KNOTS)) { say('This drawing layer is full. Choose another layer and draw to start a new one.', 'error'); return false; }
  const back = inverse(matrixOf(l)), made = shapes.map((s) => tidy(moved(s, back)));
  if (l) changeLayer<DrawingLayer>(l.id, (q) => ({ ...q, shapes: [...q.shapes, ...made] }));
  else {
    const layer: DrawingLayer = { id: newId(), name: 'Drawing', kind: 'drawing', shapes: made, place: { ...HOME } }, { selected } = get();
    changeLayers((ls) => insertAbove(ls, selected === 'page' ? null : selected, layer, true));
    select(layer.id);
  }
  seal();
  set({ chosen: choose ? made.map((s) => s.id) : [], knots: [] });
  return true;
}

// ---- snapping

const snapTargets = (but: string[] = []): Targets => {
  const { snaps } = get(), page = pageNow(), skip = new Set(but);
  const shapes = snaps.objects ? allLayers(page.layers).filter((l): l is DrawingLayer => l.kind === 'drawing' && !l.hidden).flatMap(onPage).filter((s) => !skip.has(s.id)) : [];
  return targetsOf(shapes, snaps.objects ? page : null, snaps.grid ? snaps.gridMm : null, snaps.objects);
};
/** the targets for the move under way, found once: nothing else changes while it lasts */
let targets: Targets | null = null;
/** the point of a shape that the last place was pulled to */
let tied: Tie | null = null;
function pulled(p: Point, extra: Shape[] = []): XY {
  tied = null;
  if (p.alt) { set({ mark: null }); return p.at; }
  const t = (targets ??= snapTargets()), s: Snapped = snap(p.at, extra.length ? { ...t, points: [...t.points, ...targetsOf(extra, null, null).points.filter((q) => q.kind === 'point')] } : t, near(p));
  set({ mark: s.kind && s.kind !== 'grid' ? s : null });
  tied = s.tie ?? null;
  // placed by eye: as fine as the screen shows, in round numbers
  const fine = p.px > 0.05 ? 10 : 100, free = (v: number, k: 0 | 1) => (v === p.at[k] ? Math.round(v * fine) / fine : v);
  return [free(s.at[0], 0), free(s.at[1], 1)];
}
/** The nearest place from `a` in one of 24 directions. */
function straightened(a: XY, b: XY): XY { const step = Math.PI / 12, k = Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) / step) * step, l = dist(a, b) * Math.cos(Math.atan2(b[1] - a[1], b[0] - a[0]) - k); return [a[0] + l * Math.cos(k), a[1] + l * Math.sin(k)]; }

// ---- the tools

type Act =
  | { kind: 'move'; from: XY; shapes: Shape[]; box: Bounds; clear: boolean; still: boolean }
  | { kind: 'scale'; shapes: Shape[]; anchor: XY; grip: XY; ways: XY; still: boolean }
  | { kind: 'turn'; shapes: Shape[]; centre: XY; from: number }
  | { kind: 'band'; from: XY; add: boolean; still: boolean; point: Point }
  | { kind: 'knots'; from: XY; grip: XY; shapes: PathShape[]; which: string[]; still: boolean }
  | { kind: 'handle'; shape: PathShape; index: number; which: 'in' | 'out' }
  | { kind: 'pen'; from: XY; still: boolean }
  | { kind: 'stroke'; pts: XY[] }
  | { kind: 'drag'; from: XY }
  | { kind: 'arc'; from: XY }
  | { kind: 'words' }
  | { kind: 'measure'; from: XY };
let act: Act | null = null;
/** the arc being made: where it starts, the way it sets off if it runs on from a line, and where it ends */
let arc: { a: XY; dir: XY | null; b: XY | null } | null = null;
/** the length being measured: its two ends, and what they are tied to */
let span: { a: XY; tieA: Tie | null; b: XY | null; tieB: Tie | null } | null = null;
/** the path the pen is adding to, when it took one up again */
let extending: string | null = null;

const knotKey = (id: string, i: number) => `${id}:${i}`;
export const knotsChosen = (id: string): number[] => get().knots.filter((k) => k.startsWith(`${id}:`)).map((k) => Number(k.slice(id.length + 1)));
/** The chosen shapes as paths whose points can be edited. */
export const pathsChosen = (): PathShape[] => chosenOnPage().flatMap((s) => toPath(s) ?? []);
const path = (knots: PathShape['knots'], closed = false): PathShape => ({ id: newId(), kind: 'path', pen: ink(), knots, closed });

/** Where the grips of the box round the chosen shapes are: eight to scale by, and one to turn. */
export function grips(b: Bounds, px: number): { at: XY; ways: XY | null }[] {
  const pad = 6 * px, [x0, y0, x1, y1] = [b.x0 - pad, b.y0 - pad, b.x1 + pad, b.y1 + pad], xs = [x0, (x0 + x1) / 2, x1], ys = [y0, (y0 + y1) / 2, y1];
  const out: { at: XY; ways: XY | null }[] = [{ at: [xs[1]!, y0 - 24 * px], ways: null }];
  for (const i of [0, 1, 2]) for (const j of [0, 1, 2]) {
    // the middle ones only where there is room, and something to stretch
    if ((i === 1 && j === 1) || (i === 1 && (x1 - x0 < 40 * px || b.y1 - b.y0 < 1e-6)) || (j === 1 && (y1 - y0 < 40 * px || b.x1 - b.x0 < 1e-6))) continue;
    out.push({ at: [xs[i]!, ys[j]!], ways: [i - 1, j - 1] });
  }
  return out;
}
const withGroups = (shapes: Shape[], ids: string[]): string[] => units(shapes).filter((u) => u.some((s) => ids.includes(s.id))).flat().map((s) => s.id);

function downSelect(p: Point) {
  const l = drawingLayer(), shapes = onPage(l), { chosen } = get(), mine = shapes.filter((s) => chosen.includes(s.id)), box = boxOf(mine);
  if (box) {
    const grip = grips(box, p.px).find((g) => dist(g.at, p.at) < (p.touch ? 16 : 9) * p.px);
    if (grip && !grip.ways) { const centre: XY = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]; act = { kind: 'turn', shapes: mine, centre, from: Math.atan2(p.at[1] - centre[1], p.at[0] - centre[0]) }; return; }
    if (grip?.ways) { const [i, j] = grip.ways, x = (k: number) => (k < 0 ? box.x0 : k > 0 ? box.x1 : (box.x0 + box.x1) / 2), y = (k: number) => (k < 0 ? box.y0 : k > 0 ? box.y1 : (box.y0 + box.y1) / 2); act = { kind: 'scale', shapes: mine, anchor: [x(-i), y(-j)], grip: [x(i), y(j)], ways: grip.ways, still: true }; targets = snapTargets(chosen); return; }
  }
  const hit = shapeAt(shapes, p.at, near(p));
  if (hit) {
    const ids = withGroups(shapes, [hit.id]), had = chosen.includes(hit.id);
    if (p.shift) { set({ chosen: had ? chosen.filter((c) => !ids.includes(c)) : [...chosen, ...ids] }); if (had) return; } else if (!had) set({ chosen: ids });
  } else if (!box || p.shift || !inside(box, p.at)) { act = { kind: 'band', from: p.at, add: !!p.shift, still: true, point: p }; return; }
  const now = get().chosen, moving = shapes.filter((s) => now.includes(s.id)), around = boxOf(moving);
  if (around) { act = { kind: 'move', from: p.at, shapes: moving, box: around, clear: !hit, still: true }; targets = snapTargets(now); }
}
function downPoints(p: Point) {
  const l = drawingLayer(), shapes = onPage(l), paths = pathsChosen(), { knots } = get(), r = (p.touch ? 16 : 9) * p.px;
  // handles first: they are only shown for chosen points
  for (const s of paths) for (const i of knotsChosen(s.id)) { const k = s.knots[i]; for (const which of ['in', 'out'] as const) if (k?.[which] && dist([k.at[0] + k[which]![0], k.at[1] + k[which]![1]], p.at) < r) { act = { kind: 'handle', shape: s, index: i, which }; targets = snapTargets([s.id]); return; } }
  let best: { s: PathShape; i: number; d: number } | null = null;
  for (const s of paths) s.knots.forEach((k, i) => { const d = dist(k.at, p.at); if (d < r && (!best || d < best.d)) best = { s, i, d }; });
  const hit = best as { s: PathShape; i: number } | null;
  if (hit) {
    const key = knotKey(hit.s.id, hit.i), had = knots.includes(key);
    if (p.shift) { set({ knots: had ? knots.filter((k) => k !== key) : [...knots, key] }); if (had) return; } else if (!had) set({ knots: [key] });
    const which = get().knots;
    act = { kind: 'knots', from: p.at, grip: hit.s.knots[hit.i]!.at, shapes: paths.filter((s) => which.some((k) => k.startsWith(`${s.id}:`))), which, still: true };
    targets = snapTargets(act.shapes.map((s) => s.id));
    // the other points of the same shape are still worth meeting
    targets.points.push(...act.shapes.flatMap((s) => s.knots.flatMap((k, i) => (which.includes(knotKey(s.id, i)) ? [] : [{ at: k.at, kind: 'point' as const }]))));
    return;
  }
  const over = shapeAt(shapes, p.at, near(p));
  if (!over) { act = { kind: 'band', from: p.at, add: !!p.shift, still: true, point: p }; return; }
  const { chosen } = get();
  if (!chosen.includes(over.id)) set({ chosen: p.shift ? [...chosen, over.id] : [over.id], knots: [] });
  else if (!p.shift) set({ knots: [] });
  const moving = chosenOnPage(), around = boxOf(moving);
  if (around) { act = { kind: 'move', from: p.at, shapes: moving, box: around, clear: false, still: true }; targets = snapTargets(get().chosen); }
}
/** An open path that ends at a place. */
function endAt(at: XY, reach: number): { p: PathShape; end: 'start' | 'end' } | null {
  for (const s of onPage(drawingLayer())) if (s.kind === 'path' && !s.closed) { if (dist(s.knots[s.knots.length - 1]!.at, at) < reach) return { p: s, end: 'end' }; if (dist(s.knots[0]!.at, at) < reach) return { p: s, end: 'start' }; }
  return null;
}
function downPen(p: Point) {
  const { draft } = get();
  if (draft?.kind !== 'path') {
    const on = p.alt ? null : endAt(p.at, near(p));
    if (on) { extending = on.p.id; set({ draft: on.end === 'end' ? on.p : reversed(on.p), hover: null }); return; }
    const at = pulled(p);
    set({ draft: path([{ at }]) }); act = { kind: 'pen', from: p.at, still: true };
    return;
  }
  const ks = draft.knots, last = ks[ks.length - 1]!;
  if (dist(last.at, p.at) < near(p)) { finish(); return; }
  if (ks.length > 1 && dist(ks[0]!.at, p.at) < near(p)) { set({ draft: { ...draft, closed: true } }); finish(); return; }
  const at = p.shift ? straightened(last.at, p.at) : pulled(p, [draft]);
  set({ draft: { ...draft, knots: [...ks, { at }] } });
  act = { kind: 'pen', from: p.at, still: true };
}
function downArc(p: Point) {
  const at = pulled(p);
  if (!arc) { const on = p.alt ? null : endAt(at, 1e-3); arc = { a: at, dir: on ? heading(on.p, on.end) : null, b: null }; act = { kind: 'arc', from: p.at }; set({ draft: path([{ at }, { at }]) }); return; }
  if (!arc.b) { endArc(at); return; }
  if (dist(arc.a, arc.b) > 1e-6) { set({ draft: path(arcThrough(arc.a, p.at, arc.b)) }); finish(); }
}
/** The measured length as it is now, with its line where the pointer is once both ends are placed. */
function measure(at: XY): DimensionShape | null {
  if (!span) return null;
  const { a, b } = span, to = b ?? at, l = dist(a, to), mine = drawingLayer()?.shapes.map((s) => s.id) ?? [], keep = (t: Tie | null) => (t && mine.includes(t.shape) ? t : null), tieA = keep(span.tieA), tieB = keep(span.tieB);
  if (l < 1e-3) return null;
  const off = b ? Math.round(2 * (((at[0] - a[0]) * -(to[1] - a[1]) + (at[1] - a[1]) * (to[0] - a[0])) / l)) / 2 : 0;
  return { id: newId(), kind: 'dimension', pen: ink(), a, b: to, off, size: get().nib.label, units: get().units, ...(tieA ? { tieA } : {}), ...(tieB ? { tieB } : {}) };
}
function downMeasure(p: Point) {
  if (span?.b) { const made = measure(p.at); abandon(); if (made) addShapes([made]); return; }
  const at = span && p.shift ? straightened(span.a, p.at) : pulled(p), tie = span && p.shift ? null : tied;
  if (!span) { span = { a: at, tieA: tie, b: null, tieB: null }; act = { kind: 'measure', from: p.at }; }
  else if (dist(span.a, at) > 1e-3) { span = { ...span, b: at, tieB: tie }; set({ draft: measure(p.at), mark: null }); }
}
/** The chosen drawing's shape under the pointer, when it is one that can be cut. */
function cuttable(p: Point): PathShape | null { const s = shapeAt(onPage(drawingLayer()), p.at, near(p)); return s && toPath(s); }
/** every other shape that lies over this one, from any drawing that can be seen */
function across(p: PathShape): Shape[] {
  const b = boxOf([p]);
  return b ? allLayers(pageNow().layers).filter((l): l is DrawingLayer => l.kind === 'drawing' && (!l.hidden || l.id === get().selected)).flatMap(onPage).filter((s) => { if (s.id === p.id || s.kind === 'dimension') return false; const q = boxOf([s]); return !!q && q.x0 <= b.x1 + 0.1 && q.x1 >= b.x0 - 0.1 && q.y0 <= b.y1 + 0.1 && q.y1 >= b.y0 - 0.1; }) : [];
}
function downCut(p: Point) {
  const { tool } = get(), s = cuttable(p);
  if (!s) {
    const under = shapeAt(onPage(drawingLayer()), p.at, near(p));
    if (under) say(under.kind === 'text' ? 'Words cannot be cut. Use Turn into drawing to make lines of them.' : 'A measured length cannot be cut.'); else void pick(p);
    return;
  }
  const left = tool === 'cut' ? cutAt(s, p.alt ? p.at : pulled(p)) : trimAt(s, across(s), p.at).left;
  put(new Map([[s.id, left]])); seal();
  set({ chosen: tool === 'cut' ? left.map((q) => q.id) : [], knots: [], doomed: null, mark: null });
}
function endArc(at: XY) {
  if (!arc || dist(arc.a, at) < 1e-3) return;
  arc.b = at;
  set({ draft: path(arc.dir ? arcTangent(arc.a, arc.dir, at) : [{ at: arc.a }, { at }]) });
  if (arc.dir) finish();
}
/** The shape a drag from `a` to `b` makes. */
export function dragged(tool: Tool, a: XY, b: XY, even = false): Shape | null {
  const { nib } = get(), base = { id: newId(), pen: ink() };
  if (tool === 'line') { const e = even ? straightened(a, b) : b; return dist(a, e) > 1e-3 ? { ...base, kind: 'path', knots: [{ at: a }, { at: e }], closed: false } : null; }
  if (tool === 'polygon' || tool === 'star') { const r = dist(a, b); return r > 1e-3 ? { ...base, kind: 'regular', at: a, r, sides: tool === 'star' ? nib.points : nib.sides, depth: tool === 'star' ? nib.depth : 0, turn: even ? 0 : (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 90, round: 0 } : null; }
  let [w, h] = [b[0] - a[0], b[1] - a[1]];
  if (even) { const s = Math.max(Math.abs(w), Math.abs(h)); w = w < 0 ? -s : s; h = h < 0 ? -s : s; }
  if (Math.abs(w) < 1e-3 || Math.abs(h) < 1e-3) return null;
  const x0 = Math.min(a[0], a[0] + w), y0 = Math.min(a[1], a[1] + h), x1 = Math.max(a[0], a[0] + w), y1 = Math.max(a[1], a[1] + h);
  if (tool === 'oval') return { ...base, kind: 'oval', at: [(x0 + x1) / 2, (y0 + y1) / 2], rx: (x1 - x0) / 2, ry: (y1 - y0) / 2, turn: 0 };
  return { ...base, kind: 'path', closed: true, knots: ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[]).map((at) => ({ at })) };
}

export function pointerDown(p: Point) {
  const { tool, nib } = get();
  targets = null; act = null;
  if (tool === 'dimension') downMeasure(p);
  else if (tool === 'cut' || tool === 'trim') downCut(p);
  else if (tool === 'select') downSelect(p);
  else if (tool === 'points') downPoints(p);
  else if (tool === 'pen') downPen(p);
  else if (tool === 'arc') downArc(p);
  else if (tool === 'pencil') { act = { kind: 'stroke', pts: [p.at] }; }
  else if (tool === 'text') { const at = pulled(p); if (addShapes([{ id: newId(), kind: 'text', pen: ink(), at, text: 'Text', size: nib.size, face: nib.face, align: 'left', turn: 0 }])) { set({ tool: 'select', mark: null }); act = { kind: 'words' }; } }
  else if (tool !== 'hand') act = { kind: 'drag', from: pulled(p) };
}
export function pointerMove(p: Point) {
  const { tool, draft } = get(), by = (from: XY): XY => [p.at[0] - from[0], p.at[1] - from[1]];
  const a = act;
  if (!a) {
    // nothing held: show where a click would land
    if (tool === 'hand' || tool === 'select' || tool === 'points' || tool === 'pencil') return;
    if (tool === 'trim') { const s = p.touch ? null : cuttable(p); set({ doomed: s && trimAt(s, across(s), p.at).gone }); return; }
    if (tool === 'cut') { const s = cuttable(p); if (s) pulled(p); else set({ mark: null }); return; }
    if (tool === 'dimension' && span) { const at = span.b ? p.at : p.shift ? straightened(span.a, p.at) : pulled(p); set({ draft: measure(at), ...(span.b ? { mark: null } : {}) }); return; }
    if (tool === 'arc' && arc?.b) { set({ draft: path(arcThrough(arc.a, p.at, arc.b)), mark: null }); return; }
    const last = tool === 'pen' && draft?.kind === 'path' ? draft.knots[draft.knots.length - 1]!.at : null, at = last && p.shift ? straightened(last, p.at) : pulled(p, draft ? [draft] : []);
    if (tool === 'arc' && arc) set({ draft: path(arc.dir && dist(arc.a, at) > 1e-3 ? arcTangent(arc.a, arc.dir, at) : [{ at: arc.a }, { at }]) });
    set({ hover: at });
    return;
  }
  if ('still' in a && a.still) { const from = a.kind === 'scale' ? null : a.from; if (from && dist(from, p.at) < 3 * p.px) return; a.still = false; }
  if (a.kind === 'move') {
    let d = by(a.from);
    if (p.shift) d = Math.abs(d[0]) > Math.abs(d[1]) ? [d[0], 0] : [0, d[1]];
    else if (!p.alt && targets) { const anchors = a.shapes.slice(0, 60).flatMap((s) => (s.kind === 'path' ? s.knots.slice(0, 60).map((k) => k.at) : s.kind === 'dimension' ? [] : [s.at])), got = snapMove(d, anchors, a.box, targets, near(p)); d = got.by; set({ mark: got.mark }); } else set({ mark: null });
    putAll(a.shapes.map((s) => slid(s, d, a.shapes.map((q) => q.id))), 'move');
  } else if (a.kind === 'scale') {
    const at = pulled(p), [i, j] = a.ways, ratio = (k: 0 | 1) => { const whole = a.grip[k] - a.anchor[k]; return Math.abs(whole) < 1e-9 ? 1 : (at[k] - a.anchor[k]) / whole; };
    let sx = i ? ratio(0) : 1, sy = j ? ratio(1) : 1;
    // words keep their proportions, and so does anything while Shift is held
    if (p.shift || a.shapes.some((s) => s.kind === 'text')) { const s = i && j ? Math.max(Math.abs(sx), Math.abs(sy)) : Math.abs(i ? sx : sy); sx = sy = s; }
    const some = (v: number) => (Math.abs(v) < 0.001 ? 0.001 : v);
    putAll(a.shapes.map((s) => reshaped(s, scaleAbout(a.anchor, some(sx), some(sy)))), 'scale');
  } else if (a.kind === 'turn') {
    let deg = ((Math.atan2(p.at[1] - a.centre[1], p.at[0] - a.centre[0]) - a.from) * 180) / Math.PI;
    if (p.shift) deg = Math.round(deg / 15) * 15;
    putAll(a.shapes.map((s) => reshaped(s, turnAbout(a.centre, deg))), 'turn');
  } else if (a.kind === 'band') set({ band: { x0: Math.min(a.from[0], p.at[0]), y0: Math.min(a.from[1], p.at[1]), x1: Math.max(a.from[0], p.at[0]), y1: Math.max(a.from[1], p.at[1]) } });
  else if (a.kind === 'knots') {
    // the point that was taken hold of is the one that is pulled
    const want: XY = [a.grip[0] + p.at[0] - a.from[0], a.grip[1] + p.at[1] - a.from[1]], to = p.shift ? straightened(a.grip, want) : pulled({ ...p, at: want }), d: XY = [to[0] - a.grip[0], to[1] - a.grip[1]];
    putAll(a.shapes.map((s) => shiftKnots(s, a.which.filter((k) => k.startsWith(`${s.id}:`)).map((k) => Number(k.slice(s.id.length + 1))), d)), 'knots');
  } else if (a.kind === 'handle') { const at = a.shape.knots[a.index]!.at; putAll([pullHandle(a.shape, a.index, a.which, p.shift ? straightened(at, p.at) : p.at)], 'handle'); }
  else if (a.kind === 'pen' && draft?.kind === 'path') { const k = draft.knots[draft.knots.length - 1]!, to = p.shift ? straightened(k.at, p.at) : p.at, out: XY = [to[0] - k.at[0], to[1] - k.at[1]]; set({ draft: { ...draft, knots: [...draft.knots.slice(0, -1), { at: k.at, in: [-out[0], -out[1]], out, smooth: true }] }, hover: null, mark: null }); }
  else if (a.kind === 'stroke') { a.pts.push(p.at); set({ draft: path(a.pts.map((at) => ({ at }))) }); }
  else if (a.kind === 'drag') set({ draft: dragged(tool, a.from, pulled(p), p.shift) });
  else if (a.kind === 'measure' && span) set({ draft: measure(p.shift ? straightened(span.a, p.at) : pulled(p)) });
  else if (a.kind === 'arc' && arc) { const at = pulled(p); set({ draft: path(arc.dir && dist(arc.a, at) > 1e-3 ? arcTangent(arc.a, arc.dir, at) : [{ at: arc.a }, { at }]) }); }
}
export function pointerUp(p: Point) {
  const a = act, { tool } = get();
  act = null;
  if (!a) return;
  if (a.kind === 'move' && a.still && a.clear) set({ chosen: [], knots: [] });
  else if (a.kind === 'band') {
    const { band } = get(), l = drawingLayer(), shapes = onPage(l), old = get();
    if (a.still || !band) { if (!a.add) set({ chosen: tool === 'points' && old.knots.length ? old.chosen : [], knots: [] }); void pick(a.point); }
    else if (tool === 'points') {
      const ks = pathsChosen().flatMap((s) => s.knots.flatMap((k, i) => (inside(band, k.at) ? [knotKey(s.id, i)] : [])));
      if (ks.length || old.chosen.length) set({ knots: [...new Set([...(a.add ? old.knots : []), ...ks])] }); else set({ chosen: shapesIn(shapes, band).map((s) => s.id) });
    } else set({ chosen: [...new Set([...(a.add ? old.chosen : []), ...withGroups(shapes, shapesIn(shapes, band).map((s) => s.id))])] });
  } else if (a.kind === 'stroke') {
    const first = a.pts[0]!, last = a.pts[a.pts.length - 1]!, closed = a.pts.length > 8 && dist(first, last) < 9 * p.px && lengthOf(a.pts) > 60 * p.px, knots = tidyStroke(a.pts, Math.max(0.08, 1.6 * p.px), closed);
    set({ draft: null });
    if (knots.length > 1 && lengthOf(a.pts) > 2 * p.px) addShapes([path(knots, closed)], false);
  } else if (a.kind === 'drag') { const { draft } = get(); set({ draft: null }); if (draft && dist(a.from, p.at) > 2 * p.px) addShapes([draft]); }
  else if (a.kind === 'arc' && dist(a.from, p.at) > 4 * p.px) endArc(pulled(p));
  else if (a.kind === 'measure' && dist(a.from, p.at) > 4 * p.px) downMeasure(p);
  // only now: a press takes the focus away again
  else if (a.kind === 'words') set({ typing: true });
  set({ band: null, mark: null });
  targets = null;
  seal();
}
/** A second finger came down, or the window took the pointer: what was being dragged goes back to how it was. */
export function pointerCancel() {
  const a = act;
  act = null; targets = null;
  if (a && 'shapes' in a && !('still' in a && a.still)) putAll(a.shapes, a.kind); else if (a?.kind === 'handle') putAll([a.shape], 'handle');
  seal();
  if (a?.kind === 'pen') { const { draft } = get(); if (draft?.kind === 'path') set({ draft: draft.knots.length > 1 ? { ...draft, knots: draft.knots.slice(0, -1) } : null }); }
  else if (a?.kind === 'stroke' || a?.kind === 'drag') set({ draft: null }); else if (a?.kind === 'arc' || a?.kind === 'measure') { arc = null; span = null; set({ draft: null }); }
  set({ band: null, mark: null });
}
export function doubleClick(p: Point) {
  const { tool } = get();
  if (tool === 'select') {
    const s = shapeAt(onPage(drawingLayer()), p.at, near(p));
    if (s) set(s.kind === 'text' ? { chosen: [s.id], typing: true } : { tool: 'points', chosen: [s.id], knots: [] });
  } else if (tool === 'points') {
    for (const s of pathsChosen()) {
      const i = s.knots.findIndex((k) => dist(k.at, p.at) < 9 * p.px);
      if (i >= 0) { smoothKnots(!s.knots[i]!.in && !s.knots[i]!.out, [knotKey(s.id, i)]); return; }
      const on = nearestOn(s, p.at);
      if (on.d < near(p)) { putAll([addKnot(s, on.side, on.t)]); set({ knots: [knotKey(s.id, on.side + 1)] }); return; }
    }
  }
}
/** With nothing drawn by hand under a click, choose the layer whose line is there. */
async function pick(p: Point) {
  const id = await engine.pick(p.at, near(p));
  if (!id || id === get().selected || !findLayer(pageNow().layers, id)) return;
  select(id);
  const l = drawingLayer(), s = l && shapeAt(onPage(l), p.at, near(p));
  if (l && s) set({ chosen: withGroups(onPage(l), [s.id]) });
}

// ---- ending and undoing a shape under way

/** Keep the path being drawn. */
export function finish() {
  const { draft } = get(), was = extending;
  arc = null; span = null; extending = null; act = null; targets = null;
  set({ draft: null, hover: null, mark: null });
  if (draft?.kind !== 'path' || draft.knots.length < 2) return;
  if (was) { putAll([{ ...draft, id: was }]); seal(); set({ chosen: [was], knots: [] }); } else addShapes([draft]);
}
export function abandon() { arc = null; span = null; extending = null; act = null; targets = null; set({ draft: null, hover: null, mark: null, band: null }); }
/** One step back in the shape being drawn. False when there is none. */
export function stepBack(): boolean {
  const { draft } = get();
  if (!draft) return false;
  if (draft.kind === 'path' && draft.knots.length > 1 && get().tool === 'pen') set({ draft: { ...draft, knots: draft.knots.slice(0, -1) } }); else abandon();
  return true;
}
export function setTool(tool: Tool) { if (get().draft) finish(); span = null; set({ tool, hover: null, mark: null, doomed: null, band: null, adding: null, ...(tool === 'points' ? {} : { knots: [] }) }); }

// ---- what the panel and the keys do

export function removeChosen(): boolean {
  const { tool, knots, chosen } = get();
  if (tool === 'points' && knots.length) { put(new Map(pathsChosen().flatMap((s) => { const which = knotsChosen(s.id); return which.length ? [[s.id, dropKnots(s, which)] as const] : []; }))); set({ knots: [] }); return true; }
  if (!chosen.length || !drawingLayer()) return false;
  changeChosen(() => null);
  set({ chosen: [], knots: [] });
  return true;
}
export function nudge(by: XY) {
  const { tool, knots } = get();
  if (tool === 'points' && knots.length) putAll(pathsChosen().map((s) => shiftKnots(s, knotsChosen(s.id), by)), 'nudge'); else { const { chosen } = get(); changeChosen((s) => slid(s, by, chosen), 'nudge'); }
}
export const transformChosen = (m: Matrix, key: string | null = null) => changeChosen((s) => reshaped(s, m), key);
export function smoothKnots(on: boolean, which = get().knots) { putAll(pathsChosen().map((s) => which.filter((k) => k.startsWith(`${s.id}:`)).reduce((q, k) => setSmooth(q, Number(k.slice(s.id.length + 1)), on), s))); }
/** Round corners: the chosen points, or with none chosen every corner. */
export function roundCorners(round: number) {
  changeChosen((s) => { if (s.kind === 'regular' && !knotsChosen(s.id).length) return { ...s, round }; const p = toPath(s), which = p ? knotsChosen(p.id) : []; return p && s.kind !== 'oval' ? { ...p, knots: p.knots.map((k, i) => { if (which.length && !which.includes(i)) return k; const { round: _, ...rest } = k; return round > 0 && !k.in && !k.out ? { ...rest, round } : rest; }) } : s; }, 'round');
}
/** Calm the chosen paths a little. Each press smooths away larger wobbles. */
export const calmChosen = () => changeChosen((s) => (s.kind === 'path' ? calmer(s) : s));
/** Join the chosen open paths end to end, or with two end points chosen, just those. One open path is closed. */
export function joinChosen(): boolean {
  const { tool, knots } = get(), paths = chosenOnPage().filter((s): s is PathShape => s.kind === 'path' && !s.closed);
  if (!paths.length) { say('Choose open lines to join: two or more, or one to close it.'); return false; }
  const ends: { p: PathShape; e: 'start' | 'end' }[] = tool === 'points' ? paths.flatMap((p) => knotsChosen(p.id).flatMap((i) => (i === 0 || i === p.knots.length - 1 ? [{ p, e: i ? 'end' as const : 'start' as const }] : []))) : [];
  const two = knots.length === 2 && ends.length === 2, used = two ? [...new Set(ends.map((e) => e.p))] : paths;
  const one = two && used.length === 2 ? joinEnds(ends[0]!.p, ends[0]!.e, ends[1]!.p, ends[1]!.e) : joinAll(used);
  if (!one) return false;
  const { join: _, ...whole } = one;
  put(new Map(used.map((p) => [p.id, p.id === one.id ? (one.closed ? one : whole) : null]))); seal();
  set({ chosen: [one.id], knots: [] });
  return true;
}
export const alignChosen = (to: Edge) => putAll(align(chosenOnPage(), to));
export const distributeChosen = (way: 'across' | 'down') => putAll(distribute(chosenOnPage(), way));
export function groupChosen(how: 'group' | 'join' | 'apart') {
  const id = newId();
  changeChosen((s) => { const { group: _, join: __, ...rest } = s; return (how === 'apart' ? rest : how === 'group' ? { ...s, group: id } : { ...rest, join: id }) as Shape; });
}
export function chooseAll() { const l = drawingLayer(); if (l) set(get().tool === 'points' && get().chosen.length ? { knots: pathsChosen().flatMap((s) => s.knots.map((_, i) => knotKey(s.id, i))) } : { chosen: l.shapes.map((s) => s.id) }); }
let clip: Shape[] = [];
export function copyChosen(): boolean { const s = chosenOnPage(); if (!s.length) return false; clip = s; return true; }
/** Put the copied shapes on the page, a little aside so they can be seen. */
export function paste(aside = 5) { if (!clip.length) return; clip = copyShapes(clip).map((s) => moved(s, [1, 0, 0, 1, aside, aside])); addShapes(clip); }
export function duplicateChosen(): boolean { const keep = clip; if (!copyChosen()) return false; paste(); clip = keep; return true; }

export function setSnaps(v: Partial<ReturnType<typeof get>['snaps']>) { const snaps = { ...get().snaps, ...v }; set({ snaps }); setPref('studio.snaps', JSON.stringify(snaps)); }
export const setNib = (v: Partial<ReturnType<typeof get>['nib']>) => set((s) => ({ nib: { ...s.nib, ...v } }));
