import { beforeEach, describe, expect, it } from 'vitest';
import { baked, calmer, crossingsOn, cutAt, joinAll, trimAt } from '../src/draw/cut';
import { shapesFrom } from '../src/draw/fromLines';
import { farFromLine } from '../src/draw/hit';
import { boxOf, linesOf, measured, type DimensionShape, type PathShape, type Shape } from '../src/draw/shapes';
import { allLayers, copyLayer } from '../src/doc/tree';
import { cleanDoc, HOME, newDoc, toolLayer, type Art, type DrawingLayer, type Layer, type ReferenceLayer } from '../src/doc/types';
import { contextFor } from '../src/engine/evaluate';
import { readProject } from '../src/export/svg';
import { boundsOf, drawn, lengthOf, type Path, type XY } from '../src/geo/paths';
import { locate, region } from '../src/geo/region';
import { artIds } from '../src/project/api';
import { cleanValues } from '../src/tools/contract';
import { onGrid } from '../src/tools/generators/ribbongrid';
import { cornersOf, matching, portsOf } from '../src/tools/generators/tilepattern';
import { TOOLS, toolById } from '../src/tools/registry';
import { abandon, addShapes, drawingLayer, duplicateChosen, joinChosen, onPage, pointerDown, pointerMove, pointerUp, removeChosen, setSnaps, setTool } from '../src/ui/drawing';
import { svgText } from '../src/ui/files';
import { addReference, addTool, changeLayer, docNow, engine, knifeToDrawing, load, pageNow, pressCell, setParam, turnIntoDrawing, undoStep, useStudio } from '../src/ui/store';
import { C, change, docWith, draw, evaluate, line, near, PAGE, square } from './helpers';

const get = useStudio.getState, PX = 0.25;
const P = (at: XY) => ({ at, px: PX }), click = (at: XY) => { pointerMove(P(at)); pointerDown(P(at)); pointerUp(P(at)); };
const drag = (a: XY, b: XY) => { pointerMove(P(a)); pointerDown(P(a)); for (let i = 1; i <= 8; i++) pointerMove(P([a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8])); pointerUp(P(b)); };
const shapes = () => onPage(drawingLayer()), dims = () => shapes().filter((s): s is DimensionShape => s.kind === 'dimension');
const path = (knots: PathShape['knots'], closed = false, id = 'p'): PathShape => ({ id, kind: 'path', pen: 'black', closed, knots });
const long = (...s: Shape[]) => s.reduce((n, q) => n + linesOf(q, 0.001).reduce((k, l) => k + lengthOf(l.closed ? [...l.pts, l.pts[0]!] : l.pts), 0), 0);
const wavy = path([{ at: [0, 0], out: [10, 20] }, { at: [30, 0], in: [-5, -20], out: [5, 20], smooth: true }, { at: [60, 10] }]), box = (round = 0) => path(([[0, 0], [30, 0], [30, 30], [0, 30]] as XY[]).map((at) => ({ at, ...(round ? { round } : {}) })), true, 'b');
/** how far the lines of one drawing get from those of another, mm */
const apart = (a: Path[], b: Path[]) => { const to = b.map(drawn); return Math.max(...a.flatMap((p) => drawn(p)).map((q) => Math.min(...to.map((l) => farFromLine(l, q))))); };
beforeEach(() => { load(newDoc(), {}, null); setTool('hand'); abandon(); setSnaps({ objects: true, grid: false, gridMm: 10 }); });

describe('cutting and joining', () => {
  it('cut, then joined, is as long as it was', () => {
    for (const [p, at] of [[wavy, [14, 9]], [wavy, [45, 9]], [path([{ at: [0, 0] }, { at: [40, 0] }]), [13, 1]]] as [PathShape, XY][]) {
      const two = cutAt(p, at); expect(two).toHaveLength(2); expect(two[0]!.id).toBe(p.id); expect(long(...two)).toBeCloseTo(long(p), 2);
      const one = joinAll([two[1]!, two[0]!])!; expect(one.closed).toBe(false); expect(Math.abs(long(one) - long(p))).toBeLessThan(0.01);
    }
  });
  it('a closed path opens where it is cut and closes again, and rounded corners keep their shape', () => {
    for (const r of [0, 6]) { const [o, ...more] = cutAt(box(r), [12, -1]); expect(more).toEqual([]); expect(o!.closed).toBe(false); expect(near(o!.knots[0]!.at, [12, 0])).toBeLessThan(1e-6); expect(Math.abs(long(o!) - long(box(r)))).toBeLessThan(0.01); const c = joinAll([o!])!; expect(c.closed).toBe(true); expect(Math.abs(long(c) - long(box(r)))).toBeLessThan(0.01); }
    expect(Math.abs(long(baked(box(6))) - (4 * 18 + Math.PI * 12))).toBeLessThan(0.02);
  });
  it('trimming ends exactly at the crossing', () => {
    const rule = (x: number) => path([{ at: [x, -50] }, { at: [x, 50] }], false, `r${x}`), t = trimAt(wavy, [rule(10), rule(40)], [25, 0]);
    expect(t.left).toHaveLength(2); expect(t.left[0]!.knots.at(-1)!.at[0]).toBeCloseTo(10, 6); expect(t.left[1]!.knots[0]!.at[0]).toBeCloseTo(40, 6); expect(Math.abs(long(t.gone, ...t.left) - long(wavy))).toBeLessThan(0.01);
    const c: Shape = { id: 'o', kind: 'oval', pen: 'black', at: [20, 0], rx: 10, ry: 10, turn: 0 }, flat = path([{ at: [0, 0] }, { at: [50, 0] }]); expect(crossingsOn(flat, [c]).map((x) => x * 50)).toEqual([expect.closeTo(10, 4), expect.closeTo(30, 4)]);
  });
  it('a closed path loses the side between two lines, over its start too, and one nothing crosses goes whole', () => {
    const rule = (x: number) => path([{ at: [x, -5] }, { at: [x, 5] }], false, `r${x}`), t = trimAt(box(), [rule(10), rule(20)], [15, 0]); expect(t.left).toHaveLength(1); expect(long(...t.left)).toBeCloseTo(110, 4);
    const u = trimAt(box(), [rule(10), rule(20)], [0, 15]); expect(long(...u.left)).toBeCloseTo(10, 4); expect(trimAt(box(), [], [15, 0]).left).toEqual([]);
  });
  it('a calmed line wobbles less, keeps its ends and stays near', () => {
    const w = path(Array.from({ length: 60 }, (_, i) => ({ at: [i * 2, 10 * Math.sin(i / 10) + (i % 2 ? 0.8 : -0.8)] as XY }))), c = calmer(w), pts = linesOf(c)[0]!.pts;
    expect(long(c)).toBeLessThan(long(w) * 0.9); expect(near(c.knots[0]!.at, w.knots[0]!.at)).toBeLessThan(0.05); expect(near(c.knots.at(-1)!.at, w.knots.at(-1)!.at)).toBeLessThan(0.05); for (const q of pts) expect(farFromLine(linesOf(w)[0]!.pts, q)).toBeLessThan(1.5);
  });
  it('the tools: Cut and Trim by clicking, one step of undo each, and J to join', () => {
    setTool('line'); drag([40, 50], [100, 50]); drag([60, 30], [60, 70]); drag([80, 30], [80, 70]); const n = get().history.past.length;
    setTool('trim'); pointerMove(P([70, 50.5])); expect(get().doomed).toBeTruthy(); click([70, 50.5]); expect(shapes()).toHaveLength(4); expect(get().history.past.length).toBe(n + 1); undoStep(); expect(shapes()).toHaveLength(3);
    setTool('cut'); click([50, 50]); expect(shapes()).toHaveLength(4); const ends = shapes().filter((s) => s.kind === 'path' && s.knots.every((k) => Math.abs(k.at[1] - 50) < 1e-3)); expect(ends).toHaveLength(2);
    setTool('select'); useStudio.setState({ chosen: ends.map((s) => s.id) }); joinChosen(); expect(shapes()).toHaveLength(3); expect(long(...shapes())).toBeCloseTo(140, 3);
  });
});

describe('dimensions', () => {
  const two = () => { setTool('rect'); drag([40, 40], [90, 70]); setTool('dimension'); click([40, 40]); click([90, 40]); click([65, 30]); };
  it('shows the true length, in mm or inches, and follows the corners it was put on', () => {
    two(); const [d] = dims(); expect(d!.tieA && d!.tieB).toBeTruthy(); expect(measured(d!)).toBe('50 mm'); expect(measured({ ...d!, units: 'in' })).toBe('1.97 in'); expect(Math.abs(d!.off)).toBeCloseTo(10, 3);
    setTool('points'); useStudio.setState({ chosen: [shapes()[0]!.id] }); drag([90, 40], [110, 40]); expect(measured(dims()[0]!)).toBe('70 mm'); expect(near(dims()[0]!.b, [110, 40])).toBeLessThan(1e-3);
  });
  it('a copy measures the copy, and what loses its shape stays where it was', () => {
    two(); setTool('select'); useStudio.setState({ chosen: shapes().map((s) => s.id) }); duplicateChosen(); const [a, b] = dims(), ids = (d: DimensionShape) => [d.tieA?.shape, d.tieB?.shape]; expect(ids(a!)).not.toEqual(ids(b!)); expect(shapes().map((s) => s.id)).toContain(b!.tieA!.shape);
    const l = drawingLayer()!, c = copyLayer(l) as DrawingLayer, cd = c.shapes.find((s): s is DimensionShape => s.kind === 'dimension')!; expect(c.shapes.map((s) => s.id)).toContain(cd.tieA!.shape); expect(l.shapes.map((s) => s.id)).not.toContain(cd.tieA!.shape);
    useStudio.setState({ chosen: [a!.tieA!.shape] }); const at = a!.a; removeChosen(); expect(near(dims().find((d) => d.id === a!.id)!.a, at)).toBeLessThan(1e-3);
  });
  it('in a scaled layer it still shows the size on paper, and it survives saving', () => {
    two(); changeLayer<DrawingLayer>(get().selected, (l) => ({ ...l, place: { ...l.place, scale: 2 } })); const d = drawingLayer()!.shapes.find((s): s is DimensionShape => s.kind === 'dimension')!; expect(measured(d, 2)).toBe('100 mm');
    expect((cleanDoc(JSON.parse(JSON.stringify(docNow())))!.doc.pages[0]!.layers[0] as DrawingLayer).shapes).toEqual(drawingLayer()!.shapes);
  });
});

describe('turned into a drawing', () => {
  const spiro = (): Layer => ({ ...toolLayer('spirograph', docNow().pens), id: 'sp', place: { ...HOME, x: 10, turn: 20, scale: 0.7 } }) as Layer, tiles = (): Layer => ({ ...toolLayer('truchet', docNow().pens), id: 'tr' }) as Layer;
  const turned = async (layers: Layer[], id: string) => { load(docWith(...layers), {}, null); await engine.settled(); const was = (await evaluate(docNow())).paths; expect(await turnIntoDrawing(id)).toBe(true); return { was, now: (await evaluate(docNow())).paths }; };
  it('looks the same within 0.05 mm, both ways', async () => {
    const mod = { ...toolLayer('warp', docNow().pens), id: 'm' } as Layer;
    for (const [layers, id] of [[[spiro()], 'sp'], [[tiles()], 'tr'], [[tiles(), mod], 'm'], [[{ id: 'f', kind: 'folder', name: 'F', children: [spiro(), tiles()] } as Layer], 'f']] as [Layer[], string][]) {
      const { was, now } = await turned(layers, id); expect(now.length).toBeGreaterThan(0); expect(apart(now, was)).toBeLessThan(0.05); expect(apart(was, now)).toBeLessThan(0.05);
    }
  }, 60_000);
  it('hides what it came from, keeps holes, and undoes in one step', async () => {
    await turned([tiles(), { ...toolLayer('warp', docNow().pens), id: 'm' } as Layer], 'm'); expect(pageNow().layers.map((l) => [l.kind, !!l.hidden])).toEqual([['generator', true], ['modifier', true], ['drawing', false]]); undoStep(); expect(pageNow().layers).toHaveLength(2); expect(pageNow().layers.some((l) => l.hidden)).toBe(false);
    const ring = shapesFrom([square(0, 0, 30, { group: 1 }), square(10, 10, 10, { group: 1 }), square(50, 0, 5)]) as PathShape[]; expect(ring[0]!.join).toBeTruthy(); expect(ring[0]!.join).toBe(ring[1]!.join); expect(ring[2]!.join).toBeUndefined();
  });
  it('says so when there is too much to edit', () => { expect(() => shapesFrom(Array.from({ length: 3001 }, (_, i) => line([i, 0], [i, 5])))).toThrow(/too much to edit by hand/); });
  it('the knife cuts as before when its line becomes a drawing', async () => {
    load(docWith(tiles()), {}, null); addTool('knife'); const id = get().selected; await engine.settled(); const was = (await evaluate(docNow())).paths; knifeToDrawing(id); expect(get().tool).toBe('points'); expect(drawingLayer()?.hidden).toBe(true);
    const now = (await evaluate(docNow())).paths; expect(boundsOf(now)).toEqual(expect.objectContaining({ x0: expect.closeTo(boundsOf(was)!.x0, 1), y1: expect.closeTo(boundsOf(was)!.y1, 1) })); expect(apart(now, was)).toBeLessThan(0.05); expect(apart(was, now)).toBeLessThan(0.05);
  });
});

describe('a photo to draw over', () => {
  const photo: Art = { widthMm: 40, heightMm: 30, shapes: [], photo: { type: 'image/jpeg', data: 'AAECAwQ=' } };
  it('is kept with the work and never leaves it', async () => {
    addShapes([box()]); await addReference('Holiday', photo); const ref = pageNow().layers.find((l): l is ReferenceLayer => l.kind === 'reference')!; expect(pageNow().layers[0]).toBe(ref); expect(40 * ref.place.scale).toBeCloseTo(180, 6);
    await engine.settled(); expect((await evaluate(docNow())).errors).toEqual({}); const { text } = await svgText(false); expect(text).not.toContain('AAECAwQ='); expect(text).not.toContain('Holiday'); expect(text).not.toContain(ref.artId); expect(text).not.toContain('<image'); expect(allLayers((readProject(text) as { doc: ReturnType<typeof docNow> }).doc.pages[0]!.layers).map((l) => l.kind)).toEqual(['drawing']);
    expect(artIds(docNow())).toContain(ref.artId); expect(cleanDoc(JSON.parse(JSON.stringify(docNow())))!.doc.pages[0]!.layers[0]).toEqual(ref);
  });
  it('a hostile one is refused', () => { const d = newDoc(), ref = (more: object) => cleanDoc({ ...d, pages: [{ ...d.pages[0], layers: [{ id: 'r', kind: 'reference', name: 'R', artId: 'x'.repeat(64), ...more }] }] })!.doc.pages[0]!.layers[0]; expect((ref({ opacity: 40 }) as ReferenceLayer | undefined)?.opacity ?? 1).toBeLessThanOrEqual(1); });
});

describe('tile pattern', () => {
  /** ends of lines that stop inside the drawing */
  const loose = (out: Path[]) => { const b = { x0: 15, y0: 15, x1: 195, y1: 282 }; return out.filter((p) => !p.closed).flatMap((p) => [p.pts[0]!, p.pts.at(-1)!]).filter(([x, y]) => x > b.x0 + 0.02 && x < b.x1 - 0.02 && y > b.y0 + 0.02 && y < b.y1 - 0.02); };
  it('marks meet those of the next tile', () => { for (const s of ['square', 'triangle', 'hexagon'] as const) for (const n of [1, 2, 3, 5]) { const c = cornersOf(s), ports = portsOf(c, n); c.forEach((a, e) => { const b = c[(e + 1) % c.length]!; expect(near(a, b)).toBeCloseTo(1, 9); for (let k = 0; k < n; k++) { const p = ports[e * n + k]!.at, q = ports[e * n + n - 1 - k]!.at; expect(p[0] + q[0]).toBeCloseTo(a[0] + b[0], 9); expect(p[1] + q[1]).toBeCloseTo(a[1] + b[1], 9); } }); } });
  it('lines meet across every shared edge, for all three shapes, however the tiles lie', () => {
    for (const shape of ['square', 'triangle', 'hexagon']) for (const style of ['arcs', 'curves', 'lines']) for (const [turn, mirror] of [['none', 'none'], ['random', 'random'], ['alternate', 'alternate']]) for (const tracks of [1, 4]) {
      const ports = shape === 'triangle' ? 2 : 3 - +(shape === 'square'), out = draw('tile-pattern', { shape, style, turn, mirror, tracks, ports, side: 37, weave: false }, 3); expect(out.length, `${shape} ${style}`).toBeGreaterThan(3); expect(loose(out), `${shape} ${style} ${turn} ${tracks}`).toEqual([]);
    }
  });
  it('every line goes over and under by turns', () => {
    // straight across: a plain weave, where each of the two ways is broken at every other crossing
    const weave = (o: object) => draw('tile-pattern', { side: 40, tracks: 1, links: [[0, 5], [1, 4], [2, 7], [3, 6]], ...o }), out = weave({}), flat = (p: Path) => Math.abs(p.pts[0]![1] - p.pts.at(-1)![1]) < 1e-3;
    for (const p of out.filter((q) => { const b = boundsOf([q])!; return b.x0 > 20 && b.x1 < 190 && b.y0 > 20 && b.y1 < 277; })) expect(lengthOf(p.pts)).toBeCloseTo(40 - 2, 1); expect(out.filter(flat).length).toBeGreaterThan(20); expect(out.filter((p) => !flat(p)).length).toBeGreaterThan(20); expect(weave({ weave: false }).length).toBeLessThan(out.length / 3);
  });
  it('joins every mark by chance, and uses those joined by hand', () => { let s = 7; const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647); for (const [shape, all] of [['square', 12], ['triangle', 9], ['hexagon', 18]] as const) { const m = matching(shape, 3, rand); expect(new Set(m.flat()).size).toBe(all); } expect(cleanValues(toolById('tile-pattern')!.params, { links: [[0, 1], [2, 2], ['x', 1], [3, -1], [1e9, 2]] }, docNow().pens)).toMatchObject({ links: [[0, 1]] }); });
});

describe('ribbon grid', () => {
  it('turns only at right angles, on the grid', () => {
    for (const q of [onGrid([[3, 4], [22, 31], [48, 29]], 5), onGrid([[0, 0], [40, 2], [38, 41], [1, 39]], 5, true)]) for (let i = 1; i < q.length; i++) { expect(q[i]![0] % 5 === 0 && q[i]![1] % 5 === 0).toBe(true); expect(q[i]![0] === q[i - 1]![0] || q[i]![1] === q[i - 1]![1]).toBe(true); }
    const out = draw('ribbon-grid', { tracks: 1, radius: 0, caps: 'open' }, 4); expect(out.length).toBeGreaterThan(15); for (const p of out) for (const [x, y] of p.pts) { expect(Math.abs(x / 5 - Math.round(x / 5))).toBeLessThan(1e-9); expect(Math.abs(y / 5 - Math.round(y / 5))).toBeLessThan(1e-9); }
  });
  it('ribbons made by chance never touch, and stay in the margins', () => {
    for (const caps of ['open', 'square', 'round']) for (const tracks of [1, 3, 6]) { const out = draw('ribbon-grid', { tracks, caps, count: 80 }, 2), b = boundsOf(out)!; expect(b.x0).toBeGreaterThanOrEqual(15 - 1e-6); expect(b.y1).toBeLessThanOrEqual(282 + 1e-6); const pts = out.flatMap((p, i) => p.pts.map((q) => ({ q, i }))); for (let k = 0; k < pts.length; k += 41) for (const [i, p] of out.entries()) if (i !== pts[k]!.i) expect(farFromLine(drawn(p), pts[k]!.q)).toBeGreaterThan(0.45); }
  });
  it('follows another layer, and later ribbons cover earlier ones', () => {
    const layer = () => [line([30, 100], [180, 100]), line([100, 40], [100, 200])], over = draw('ribbon-grid', { from: 'layer', source: 'x', tracks: 3, caps: 'open' }, 1, PAGE, { layer }); expect(over).toHaveLength(9); expect(draw('ribbon-grid', { from: 'layer', source: 'x', tracks: 3, caps: 'open', over: false }, 1, PAGE, { layer })).toHaveLength(6); expect(() => draw('ribbon-grid', { from: 'layer' })).toThrow(/Choose the layer/);
  });
});

describe('tiles set by hand', () => {
  it('a tile that was turned stays so whatever the seed, and the rest still follow it', () => {
    for (const style of ['arcs', 'diagonals', 'split', 'triangles']) {
      const t = toolById('truchet')!, p = t.params.fixed!; if (p.type !== 'marks') throw new Error(); const at: XY = [C[0] + 3, C[1] + 4], v = (fixed: unknown) => cleanValues(t.params, { style, fixed }, docNow().pens) as unknown as Record<string, unknown>, got = p.press(v([]), contextFor(PAGE, 1), at)!; expect(got).toHaveLength(3);
      expect(draw('truchet', { style, fixed: [got] }), style).not.toEqual(draw('truchet', { style }));
      // pressed again, the next way; as many times as there are ways brings it back
      let m = got, n = 1; while (n < 9) { const next = p.press(v([m]), contextFor(PAGE, 1), at)!; expect(next.slice(0, 2)).toEqual(got.slice(0, 2)); m = next; n++; if (next[2] === got[2]) break; } expect(n - 1).toBe(style === 'triangles' ? 3 : style === 'split' ? 4 : 2);
      // the same wherever it is asked again with another seed
      expect(p.press(v([got]), contextFor(PAGE, 99), at)).toEqual(p.press(v([got]), contextFor(PAGE, 1), at)); expect(p.press(v([]), contextFor(PAGE, 1), [2, 2])).toBeNull();
    }
  });
  it('a click finds the tile in a layer that was moved and turned', () => {
    addTool('truchet'); const id = get().selected; setParam(id, 'fixed', []); expect(pressCell(id, 'fixed', [3, 4])).toBe(true); const was = (pageNow().layers[0] as { params: Record<string, unknown> }).params.fixed; expect(was).toHaveLength(1);
    setParam(id, 'fixed', []); changeLayer(id, (l) => ({ ...l, place: { x: 20, y: -10, turn: 90, scale: 2 } }) as Layer); pressCell(id, 'fixed', [20 - 8, -10 + 6]); expect((pageNow().layers[0] as { params: Record<string, unknown> }).params.fixed).toEqual(was); expect(pressCell(id, 'cols', [0, 0])).toBe(false);
  });
});

it('honeycomb and gyroid stay inside the outline and out of its holes', () => {
  const ring = [square(40, 40, 120, { group: 0 }), square(80, 80, 30, { group: 0 })], inner = region(ring.map((p) => p.pts), true);
  for (const pattern of ['honeycomb', 'gyroid']) for (const angle of [0, 30]) { const out = change('fill', ring, { pattern, angle, spacing: 6 }).filter((p) => !p.closed); expect(out.length).toBeGreaterThan(10); let bad = 0; for (const p of out) for (let i = 1; i < p.pts.length; i++) { const a = p.pts[i - 1]!, b = p.pts[i]!; if (near(a, b) > 0.05 && locate(inner, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2) === 'out') bad++; } expect(bad).toBe(0); }
});
it('there are 54 tools', () => { expect(TOOLS).toHaveLength(54); expect(boxOf([box()])).toBeTruthy(); });
