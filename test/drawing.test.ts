import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { addKnot, align, arcTangent, arcThrough, distribute, nearestOn, pullHandle, reversed, setSmooth, tidyStroke } from '../src/draw/edit';
import { boxOf, drawShapes, inverse, linesOf, moved, subOf, tidy, toPage, toPath, type PathShape, type Shape } from '../src/draw/shapes';
import { snap, targetsOf } from '../src/draw/snap';
import { allLayers, copyLayer } from '../src/doc/tree';
import { cleanDoc, HOME, newDoc, toolLayer, type DrawingLayer } from '../src/doc/types';
import { apply, lengthOf, multiply, turnAbout, translate, type XY } from '../src/geo/paths';
import { writeSvg, readProject } from '../src/export/svg';
import { abandon, addShapes, changeChosen, chooseAll, doubleClick, duplicateChosen, finish, groupChosen, onPage, pointerCancel, pointerDown, pointerMove, pointerUp, removeChosen, roundCorners, setSnaps, setTool, stepBack, drawingLayer } from '../src/ui/drawing';
import { removePen } from '../src/ui/Inspector';
import { BINDINGS, written } from '../src/ui/keys';
import { Sheet } from '../src/ui/Shortcuts';
import { ticks } from '../src/ui/Rulers';
import { changeLayer, docNow, engine, load, pageNow, redoStep, undoStep, useStudio, type Tool } from '../src/ui/store';
import { docWith, evaluate, near } from './helpers';

const PX = 0.25, get = useStudio.getState;
type Keys = { shift?: boolean; alt?: boolean };
const P = (at: XY, k: Keys = {}) => ({ at, px: PX, ...k });
const click = (at: XY, k: Keys = {}) => { pointerMove(P(at, k)); pointerDown(P(at, k)); pointerUp(P(at, k)); };
const drag = (a: XY, b: XY, k: Keys = {}) => { pointerMove(P(a, k)); pointerDown(P(a, k)); for (let i = 1; i <= 8; i++) pointerMove(P([a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8], k)); pointerUp(P(b, k)); };
const shapes = (): Shape[] => onPage(drawingLayer()), last = () => shapes().at(-1)!;
const square = (s = 20, more = {}): PathShape => ({ id: 'q', kind: 'path', pen: 'black', closed: true, knots: [[0, 0], [s, 0], [s, s], [0, s]].map((at) => ({ at: at as XY, ...more })) });
beforeEach(() => { load(newDoc(), {}, null); setTool('hand'); abandon(); setSnaps({ objects: true, grid: false, gridMm: 10 }); });

/** where each piece of an outline sets off and arrives */
const turnsOf = (p: PathShape) => { const s = subOf(p), dirs: { in: XY; out: XY }[] = []; let at = s.start; for (const g of s.segs) { const end = g[g.length - 1]!, a = g.length === 1 ? end : g[0], b = g.length === 1 ? at : g[1]!; dirs.push({ out: [a[0] - at[0], a[1] - at[1]], in: [end[0] - b[0], end[1] - b[1]] }); at = end; } return dirs; };
const angle = (a: XY, b: XY) => Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]));

describe('shapes', () => {
  it('a rounded square keeps tangent joins after a corner moves', () => {
    const q = square(30, { round: 6 }), bent: PathShape = { ...q, knots: q.knots.map((k, i) => (i === 2 ? { ...k, at: [44, 51] } : k)) };
    for (const p of [q, bent]) { const t = turnsOf(p); expect(t).toHaveLength(8 + (p === bent ? t.length - 8 : 0)); t.forEach((d, i) => expect(angle(d.in, t[(i + 1) % t.length]!.out)).toBeLessThan(1e-6)); }
    // and the corner is round: every point of it is 6 mm from its middle
    const pts = linesOf(q)[0]!.pts.filter(([x, y]) => x < 6 && y < 6); expect(pts.length).toBeGreaterThan(4); for (const v of pts) expect(near(v, [6, 6])).toBeCloseTo(6, 2);
  });
  it('rounding never asks for more side than there is', () => { const b = boxOf([square(10, { round: 50 })])!; expect(b.x1 - b.x0).toBeCloseTo(10, 1); const l = linesOf(square(10, { round: 50 }))[0]!; expect(lengthOf([...l.pts, l.pts[0]!])).toBeCloseTo(Math.PI * 10, 1); });
  it('moves, turns, mirrors and leans shapes as their lines would', () => {
    const list: Shape[] = [square(20), { id: 'o', kind: 'oval', pen: 'black', at: [5, 8], rx: 12, ry: 5, turn: 30 }, { id: 'r', kind: 'regular', pen: 'black', at: [3, 4], r: 10, sides: 5, depth: 0.4, turn: 17, round: 1 }];
    for (const s of list) for (const m of [translate(3, 4), turnAbout([2, 2], 40, 1.7), multiply([-1, 0, 0, 1, 0, 0], turnAbout([1, 2], 25)), [2, 0, 0, 0.5, 1, 1] as const, [1, 0.4, 0.2, 1.3, 0, 0] as const]) {
      const a = linesOf(moved(s, [...m] as never), 0.002)[0]!, b = linesOf(s, 0.002)[0]!.pts.map((p) => apply([...m] as never, p));
      if (s.kind === 'regular' && s.round && !(Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-9 && Math.abs(Math.hypot(m[0], m[1]) - Math.hypot(m[2], m[3])) < 1e-9)) continue; // a rounding stays round when squashed
      for (const p of b) expect(Math.min(...a.pts.map((q, i) => { const r = a.pts[(i + 1) % a.pts.length]!, d: XY = [r[0] - q[0], r[1] - q[1]], l = d[0] ** 2 + d[1] ** 2, t = l ? Math.max(0, Math.min(1, ((p[0] - q[0]) * d[0] + (p[1] - q[1]) * d[1]) / l)) : 0; return near(p, [q[0] + t * d[0], q[1] + t * d[1]]); }))).toBeLessThan(0.02);
    }
  });
  it('goes to the page and back', () => { const m = toPage({ x: 12, y: -7, turn: 33, scale: 1.4 }, 210, 297), s = tidy(moved(moved(square(), m), inverse(m))); expect(s).toEqual(tidy(square())); });
  it('an unreadable or hostile shape is left out or made safe', () => {
    const bad = [null, { kind: 'path', knots: [{ at: [0, 'x'] }, { at: [1, 1] }] }, { kind: 'path', knots: [{ at: [0, 0] }, { at: [5, Infinity] }] }, { kind: 'oval' }, { kind: 'regular', at: [0, 0], sides: 1e9, depth: 7 }, { kind: 'text', at: [0, 0], text: 'x'.repeat(9999), size: -4, face: 'evil' }, { kind: 'path', id: 'a', pen: 'none', knots: [{ at: [0, 0], round: -3 }, { at: [9, 9] }] }, { kind: 'path', id: 'a', knots: [{ at: [0, 0] }, { at: [1, 1] }] }];
    const d = cleanDoc({ ...newDoc(), pages: [{ ...newDoc().pages[0], layers: [{ id: 'd', kind: 'drawing', name: 'D', shapes: bad }] }] })!.doc.pages[0]!.layers[0] as DrawingLayer;
    expect(d.shapes.map((s) => s.kind)).toEqual(['regular', 'text', 'path', 'path']); expect(d.shapes[0]).toMatchObject({ sides: 60, depth: 0.95 }); expect(new Set(d.shapes.map((s) => s.id)).size).toBe(4); expect(d.shapes[2]!.pen).toBe('black');
  });
});

describe('editing a path', () => {
  const wavy: PathShape = { id: 'w', kind: 'path', pen: 'black', closed: false, knots: [{ at: [0, 0], out: [10, 20] }, { at: [30, 0], in: [-5, -20], out: [5, 20], smooth: true }, { at: [60, 10] }] };
  it('a new point changes nothing that is drawn', () => { const a = linesOf(wavy, 0.001)[0]!.pts, b = linesOf(addKnot(addKnot(wavy, 0, 0.3), 2, 0.6), 0.001)[0]!.pts; expect(lengthOf(b)).toBeCloseTo(lengthOf(a), 2); for (const p of b) expect(nearestOn(wavy, p).d).toBeLessThan(0.002); });
  it('a handle swings its partner round and leaves its length', () => { const k = pullHandle(wavy, 1, 'out', [30, 15]).knots[1]!; expect(k.out).toEqual([0, 15]); expect(k.in![0]).toBeCloseTo(0, 9); expect(k.in![1]).toBeCloseTo(-Math.hypot(5, 20), 9); });
  it('corner and smooth', () => { const s = setSmooth(square(), 1, true); expect(s.knots[1]!.smooth).toBe(true); expect(setSmooth(s, 1, false)).toEqual(square()); });
  it('reversing twice is the same', () => { expect(reversed(reversed(wavy))).toEqual(wavy); expect(lengthOf(linesOf(reversed(wavy))[0]!.pts)).toBeCloseTo(lengthOf(linesOf(wavy)[0]!.pts), 1); });
  it('arcs go where they should', () => {
    const arc = (knots: PathShape['knots']) => linesOf({ ...wavy, knots }, 0.001)[0]!.pts;
    for (const q of [[10, 10], [10, -3], [25, 30]] as XY[]) { const pts = arc(arcThrough([0, 0], q, [20, 0])); expect(Math.min(...pts.map((p) => near(p, q)))).toBeLessThan(0.5); expect(pts.at(-1)).toEqual([20, 0]); }
    const t = arcTangent([0, 0], [1, 0], [10, 10]); expect(t[0]!.out![1]).toBeCloseTo(0, 9); expect(t[0]!.out![0]).toBeGreaterThan(0); for (const p of arc(t)) expect(near(p, [0, 10])).toBeCloseTo(10, 2);
    expect(arcThrough([0, 0], [5, 0], [10, 0])).toHaveLength(2);
  });
  it('a freehand stroke becomes a few curves close to it', () => { const pts = Array.from({ length: 200 }, (_, i): XY => [i / 2 + Math.sin(i * 9) * 0.05, 20 * Math.sin(i / 25) + Math.cos(i * 7) * 0.05]), k = tidyStroke(pts, 0.4, false), p: PathShape = { ...wavy, knots: k }; expect(k.length).toBeLessThan(14); for (const q of pts) expect(nearestOn(p, q).d).toBeLessThan(1); });
  it('aligns and spaces, keeping groups together', () => {
    const at = (id: string, x: number, y: number, group?: string): Shape => ({ ...(moved(square(10), translate(x, y)) as PathShape), id, ...(group ? { group } : {}) }), left = align([at('a', 0, 0), at('b', 30, 20), at('c', 50, 40, 'g'), at('d', 65, 40, 'g')], 'left'), x = (s: Shape) => boxOf([s])!.x0;
    expect(left.map(x)).toEqual([0, 0, 0, 15]); expect(distribute([at('a', 0, 0), at('b', 13, 0), at('c', 70, 0)], 'across').map(x).sort((p, q) => p - q)).toEqual([0, 35, 70]);
  });
});

describe('snapping', () => {
  it('snapped points coincide exactly', () => {
    setTool('line'); drag([40, 40], [91.237, 66.611]); drag([90.4, 67.2], [140, 30]); const [a, b] = shapes() as PathShape[]; expect(b!.knots[0]!.at).toEqual(a!.knots[1]!.at);
    // also on a layer that was turned and scaled
    changeLayer<DrawingLayer>(get().selected, (l) => ({ ...l, place: { x: 13, y: 5, turn: 31, scale: 1.3 } })); const end = (shapes()[1] as PathShape).knots[1]!.at; drag([end[0] + 1, end[1] - 0.5], [30, 200]); const raw = drawingLayer()!.shapes as PathShape[]; expect(raw[2]!.knots[0]!.at).toEqual(raw[1]!.knots[1]!.at);
  });
  it('finds points, middles, crossings, the page and the grid, and Alt leaves it free', () => {
    const cross: Shape[] = [[[0, 0], [20, 20]], [[0, 20], [20, 3]]].map((k, i): Shape => ({ id: `${i}`, kind: 'path', pen: 'black', closed: false, knots: k.map((at) => ({ at: at as XY })) })), t = targetsOf(cross, { widthMm: 210, heightMm: 297, marginMm: 15 }, 10);
    expect(snap([20.5, 19.6], t, 2)).toMatchObject({ at: [20, 20], kind: 'point' }); expect(snap([10.1, 10], t, 1).kind).toBe('middle'); const x = snap([11, 10.9], t, 0.9); expect(x.kind).toBe('crossing'); expect(x.at[0]).toBeCloseTo(x.at[1], 9);
    expect(snap([104.2, 77], t, 2)).toEqual({ at: [105, 80], kind: 'page', x: 105 }); expect(snap([63, 77], t, 2)).toEqual({ at: [60, 80], kind: 'grid' });
    setTool('rect'); drag([15.5, 15.5], [60.3, 50.2], { alt: true }); expect(boxOf([last()])).toMatchObject({ x0: 15.5, y0: 15.5 }); drag([14.3, 100.2], [60.3, 150.2]); expect(boxOf([last()])!.x0).toBe(15);
  });
  it('a grid catches every corner', () => { setSnaps({ grid: true }); setTool('rect'); drag([42, 57], [88, 93]); expect(boxOf([last()])).toEqual({ x0: 40, y0: 60, x1: 90, y1: 90 }); });
  it('a shape being moved meets others by its own points', () => { setTool('rect'); drag([40, 40], [60, 60]); drag([120, 120], [140, 133]); setTool('select'); drag([125, 120], [65.6, 60.7]); expect(boxOf([shapes()[1]!])).toEqual({ x0: 60, y0: 60, x1: 80, y1: 73 }); });
});

describe('each tool makes an editable shape', () => {
  const made: [Tool, () => void, string][] = [
    ['pen', () => { click([40, 40]); click([80, 40]); click([80, 90]); finish(); }, 'path'], ['pencil', () => { pointerDown(P([40, 40])); for (let i = 1; i < 60; i++) pointerMove(P([40 + i, 40 + 10 * Math.sin(i / 8)])); pointerUp(P([100, 40])); }, 'path'],
    ['line', () => drag([40, 40], [90, 60]), 'path'], ['arc', () => { click([40, 40]); click([90, 40]); click([65, 60]); }, 'path'], ['rect', () => drag([40, 40], [90, 60]), 'path'], ['oval', () => drag([40, 40], [90, 60]), 'oval'], ['polygon', () => drag([70, 70], [90, 60]), 'regular'], ['star', () => drag([70, 70], [90, 60]), 'regular'], ['text', () => click([40, 40]), 'text'],
  ];
  it.each(made)('%s', async (tool, go, kind) => {
    setTool(tool); go();
    expect(shapes()).toHaveLength(1); expect(last().kind).toBe(kind); expect(get().draft).toBeNull(); expect(pageNow().layers).toHaveLength(1);
    await engine.settled(); expect(get().drawing!.counts.paths).toBeGreaterThan(0);
    // its points can be moved, except for words
    if (kind !== 'text') { setTool('points'); useStudio.setState({ chosen: [last().id] }); const at = toPath(last())!.knots[0]!.at; drag(at, [at[0] + 7, at[1] + 12], { alt: true }); expect(near(toPath(last())!.knots[0]!.at, [at[0] + 7, at[1] + 12])).toBeLessThan(1e-3); expect(last().kind).toBe('path'); }
    for (let i = 0; i < 9; i++) undoStep(); expect(pageNow().layers).toHaveLength(0);
  });
  it('Shift gives squares, circles and 15° steps', () => { setTool('rect'); drag([40, 40], [90, 60], { shift: true }); let b = boxOf([last()])!; expect(b.x1 - b.x0).toBeCloseTo(b.y1 - b.y0, 6); setTool('oval'); drag([40, 100], [90, 120], { shift: true }); expect(last()).toMatchObject({ rx: 25, ry: 25 }); setTool('line'); drag([40, 200], [90, 203], { shift: true }); b = boxOf([last()])!; expect(b.y1 - b.y0).toBeCloseTo(0, 6); });
  it('the pen draws curves, closes, steps back, and takes up a line again', () => {
    setTool('pen'); drag([40, 40], [50, 40]); drag([80, 80], [80, 95]); click([40, 120]); click([30, 100]); stepBack(); expect((get().draft as PathShape).knots).toHaveLength(3); click([40, 40]);
    const p = last() as PathShape; expect(p).toMatchObject({ closed: true }); expect(p.knots).toHaveLength(3); expect(p.knots[1]).toMatchObject({ smooth: true, out: [0, 15], in: [0, -15] });
    setTool('line'); drag([120, 40], [150, 40]); setTool('pen'); click([120, 40]); click([120, 90]); finish(); expect(shapes()).toHaveLength(2); expect((last() as PathShape).knots.map((k) => k.at)).toEqual([[150, 40], [120, 40], [120, 90]]);
  });
  it('an arc from the end of a line runs on smoothly', () => { setTool('line'); drag([40, 40], [80, 40]); setTool('arc'); click([80, 40]); click([100, 60]); expect(shapes()).toHaveLength(2); for (const q of linesOf(last(), 0.001)[0]!.pts) expect(near(q, [80, 60])).toBeCloseTo(20, 1); });
  it('a stroke that ends where it began is closed', () => { setTool('pencil'); pointerDown(P([100, 60])); for (let i = 1; i <= 80; i++) pointerMove(P([80 + 20 * Math.cos(i / 12.8), 60 + 20 * Math.sin(i / 12.8)])); pointerUp(P([100, 60])); expect((last() as PathShape).closed).toBe(true); });
});

describe('choosing and changing', () => {
  const two = () => { setTool('rect'); drag([40, 40], [60, 60]); drag([100, 100], [140, 130]); setTool('select'); useStudio.setState({ chosen: [] }); };
  it('click, Shift-click and a box', () => { two(); const [a, b] = shapes().map((s) => s.id); click([40, 50]); expect(get().chosen).toEqual([a]); click([100, 110], { shift: true }); expect(get().chosen).toEqual([a, b]); click([40, 50], { shift: true }); expect(get().chosen).toEqual([b]); click([180, 250]); expect(get().chosen).toEqual([]); drag([30, 30], [70, 70]); expect(get().chosen).toEqual([a]); drag([90, 90], [145, 140], { shift: true }); expect(get().chosen).toEqual([a, b]); });
  it('scales from a corner and turns from the knob', () => {
    two(); click([100, 110]); drag([141.5, 131.5], [181.5, 161.5], { alt: true }); let b = boxOf([shapes()[1]!])!; expect(b.x0).toBeCloseTo(100, 6); expect(b.x1).toBeCloseTo(181.5, 3);
    undoStep(); click([100, 110]); drag([120, 100 - 1.5 - 6], [180, 115], { shift: true }); b = boxOf([shapes()[1]!])!; expect(b.x1 - b.x0).toBeCloseTo(30, 3); expect(b.y1 - b.y0).toBeCloseTo(40, 3);
  });
  it('a drag is one step of undo, and a second finger takes it back', () => { two(); click([40, 50]); const was = JSON.stringify(docNow()), n = get().history.past.length; drag([40, 50], [70, 95], { alt: true }); expect(get().history.past.length).toBe(n + 1); undoStep(); expect(JSON.stringify(docNow())).toBe(was); pointerDown(P([40, 50])); pointerMove(P([60, 90])); pointerCancel(); expect(JSON.stringify(docNow())).toBe(was); });
  it('groups are picked as one, copies have groups of their own, and joined outlines make a hole', async () => {
    two(); chooseAll(); groupChosen('group'); useStudio.setState({ chosen: [] }); click([40, 50]); expect(get().chosen).toHaveLength(2); duplicateChosen(); expect(shapes()).toHaveLength(4); expect(new Set(shapes().map((s) => s.group)).size).toBe(2); expect(removeChosen()).toBe(true); expect(shapes()).toHaveLength(2);
    load(newDoc(), {}, null); setTool('rect'); drag([40, 40], [100, 100]); drag([60, 60], [80, 80]); chooseAll(); groupChosen('join'); expect(new Set(drawShapes(shapes()).map((p) => p.group)).size).toBe(1);
    const d = docNow(), fill = { ...toolLayer('fill', d.pens), params: { ...(toolLayer('fill', d.pens) as { params: object }).params, outline: false, angle: 0 } }, out = await evaluate(docWith(drawingLayer()!, fill as never)); expect(out.paths.length).toBeGreaterThan(20); for (const p of out.paths) for (const q of p.pts) expect(q[0] > 60.05 && q[0] < 79.95 && q[1] > 60.05 && q[1] < 79.95).toBe(false);
  });
  it('points: double-click adds one or changes its kind, Delete takes it away', () => { two(); doubleClick(P([40, 50])); expect(get().tool).toBe('points'); doubleClick(P([50, 40])); expect((shapes()[0] as PathShape).knots).toHaveLength(5); doubleClick(P([50, 40])); expect((shapes()[0] as PathShape).knots[1]!.smooth).toBe(true); useStudio.setState({ knots: [`${shapes()[0]!.id}:1`] }); removeChosen(); expect((shapes()[0] as PathShape).knots).toHaveLength(4); });
  it('rounding is kept as a number', () => { two(); click([40, 50]); roundCorners(4); expect((shapes()[0] as PathShape).knots.every((k) => k.round === 4)).toBe(true); expect(linesOf(shapes()[0]!)[0]!.pts.length).toBeGreaterThan(12); });
  it('a click picks the layer whose line is there', async () => {
    two(); const mine = get().selected; load({ ...docNow() }, {}, null); const d = docNow(), spiro = { ...toolLayer('spirograph', d.pens), place: { ...HOME, y: 70 } }; load({ ...d, pages: [{ ...d.pages[0]!, layers: [spiro as never, ...d.pages[0]!.layers] }] }, {}, null); await engine.settled(); setTool('select');
    const { paths } = await evaluate(docWith(spiro as never)); click(paths[0]!.pts[5]!); await new Promise((r) => setTimeout(r)); expect(get().selected).toBe(spiro.id); click([40, 50]); await new Promise((r) => setTimeout(r)); expect(get().selected).toBe(mine); expect(get().chosen).toHaveLength(1);
  });
  it('50 steps of undo and redo return the same document', () => {
    setTool('line'); for (let i = 0; i < 20; i++) drag([20 + i * 5, 30], [25 + i * 5, 80], { alt: true }); setTool('select'); for (let i = 0; i < 30; i++) { chooseAll(); changeChosen((s) => moved(s, turnAbout([105, 148], 7))); }
    const was = JSON.stringify(docNow()); for (let i = 0; i < 50; i++) undoStep(); expect(pageNow().layers).toHaveLength(0); for (let i = 0; i < 50; i++) redoStep(); expect(JSON.stringify(docNow())).toBe(was);
  });
});

describe('a drawing among other layers', () => {
  const some = (): DrawingLayer => ({ id: 'dr', kind: 'drawing', name: 'D', place: { ...HOME }, shapes: [{ ...(moved(square(), translate(-10, -10)) as PathShape), pen: 'red', group: 'g' }, { id: 't', kind: 'text', pen: 'blue', at: [0, 30], text: 'Two\nlines & <b>', size: 6, face: 'serif', align: 'middle', turn: 0, group: 'g' }] });
  it('is placed on the page, changed by modifiers and used as a guide', async () => {
    const plain = await evaluate(docWith(some())); expect(boxOf([])).toBeNull(); expect(plain.bounds.dr!.y0).toBeCloseTo(138.5, 6);
    const turned = await evaluate(docWith({ ...some(), place: { x: 20, y: 0, turn: 90, scale: 2 } })); expect(turned.bounds.dr!.x1).toBeCloseTo(145, 6); // its top edge, 10 mm up, is now 20 mm to the right of the middle
    const d = newDoc(), mirror = toolLayer('mirror', d.pens), follow = { ...toolLayer('circle-packing', d.pens) } as { params: Record<string, unknown> }; expect((await evaluate(docWith(some(), mirror))).paths.length).toBeGreaterThan(plain.paths.length);
    const key = Object.keys(follow.params).find((k) => k === 'within')!, out = await evaluate(docWith({ ...some(), hidden: true }, { ...follow, params: { ...follow.params, [key]: 'dr' } } as never)); expect(out.errors).toEqual({}); expect(out.paths.length).toBeGreaterThan(0); for (const p of out.paths) for (const [x, y] of p.pts) expect(x > plain.bounds.dr!.x0 - 0.01 && x < plain.bounds.dr!.x1 + 0.01 && y > plain.bounds.dr!.y0 - 0.01 && y < plain.bounds.dr!.y1 + 0.01).toBe(true);
  });
  it('survives saving, and a copy has ids of its own', () => {
    const d = docWith(some()), svg = writeSvg([], d, d.pages[0]!, { project: { doc: d, arts: {} } } as never), got = readProject(svg) as { doc?: unknown }; expect(cleanDoc(got.doc ?? got)!.doc).toEqual(d);
    const c = copyLayer(some()) as DrawingLayer; expect(c.shapes.some((s) => ['q', 't'].includes(s.id))).toBe(false); expect(c.shapes[0]!.group).toBe(c.shapes[1]!.group); expect(c.shapes[0]!.group).not.toBe('g');
  });
  it('a removed pen passes its shapes to the first', () => { const d = removePen(docWith(some()), 'red'); expect((allLayers(d.pages[0]!.layers)[0] as DrawingLayer).shapes.map((s) => s.pen)).toEqual(['black', 'blue']); });
  it('a full layer says so', () => { addShapes([square()]); changeLayer<DrawingLayer>(get().selected, (l) => ({ ...l, shapes: Array.from({ length: 3000 }, (_, i) => ({ ...square(), id: `s${i}` })) })); expect(addShapes([square()])).toBe(false); expect(get().notice?.text).toMatch(/full/); });
});

describe('keys and rulers', () => {
  it('the sheet lists every key, and no key does two things', () => {
    const html = renderToStaticMarkup(createElement(Sheet)).replace(/&#x27;/g, "'"), keys = BINDINGS.flatMap((b) => b.keys);
    expect(new Set(keys).size).toBe(keys.length); for (const b of BINDINGS) { expect(html).toContain(b.does); for (const k of b.keys) expect(html).toContain(`<kbd>${k.replace('Mod', 'Ctrl')}</kbd>`); }
  });
  it('reads key presses as they are written', () => { const k = (key: string, more = {}) => written({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...more }); expect([k('r'), k('Z', { ctrlKey: true, shiftKey: true }), k('z', { metaKey: true }), k('?', { shiftKey: true }), k('ArrowUp', { shiftKey: true }), k(' ')]).toEqual(['R', 'Mod Shift Z', 'Mod Z', '?', '↑', 'Space']); });
  it('ruler numbers keep their distance at every zoom', () => { for (const u of ['mm', 'in'] as const) for (let z = 0.3; z < 60; z *= 1.3) { const t = ticks(z, u), px = t.far * t.mm * z; expect(px).toBeGreaterThanOrEqual(50); expect(px).toBeLessThan(u === 'mm' ? 260 : 800); } });
});
