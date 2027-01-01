import { describe, expect, it } from 'vitest';
import { distanceAt, distanceField, outlinesAt, shapesOf } from '../src/geo/field';
import { boundsOf, circlePts, drawn, joinPaths, lengthOf, totalLength, transformPaths, translate, turnAbout, type Path, type XY } from '../src/geo/paths';
import { enclosed } from '../src/geo/regions';
import { locate, region } from '../src/geo/region';
import { C, change, draw, line, near, square } from './helpers';

const circle = (x: number, y: number, r: number, more: Partial<Path> = {}): Path => ({ pts: circlePts(x, y, r), closed: true, pen: 'black', ...more });
const sample = (): Path[] => [square(60, 90, 40, { group: 0 }), square(70, 100, 15, { group: 0 }), square(110, 150, 50, { group: 1 }), line([50, 200], [160, 210]), circle(105, 148.5, 33)];
const mid = (p: Path): XY => { const b = boundsOf([p])!; return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; };
const guide = (...paths: Path[]) => ({ layer: (id: string) => (id ? paths : null) });
const area = (r: XY[]) => Math.abs(r.reduce((m, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]!; return m + (x * v - u * y) / 2; }, 0));
/** the greatest distance from any point of one drawing to the other's points */
const apart = (a: Path[], b: Path[]) => { const q = b.flatMap((p) => p.pts); return Math.max(...a.flatMap((p) => p.pts).map((p) => Math.min(...q.map((r) => near(p, r))))); };

describe('distances', () => {
  it('are true, and below 0 inside but not in holes', () => {
    const f = distanceField(shapesOf([square(20, 20, 40, { group: 0 }), square(30, 30, 20, { group: 0 })]), { x0: 0, y0: 0, x1: 80, y1: 80 }, 0.5);
    for (const [x, y, d] of [[10, 40, 10], [25, 40, -5], [40, 40, 10], [22, 40, -2], [70, 70, Math.hypot(10, 10)]] as const) expect(distanceAt(f, x, y)).toBeCloseTo(d, 6);
  });
  it('an outline 5 mm outside a circle is a circle 5 mm larger', () => {
    const f = distanceField(shapesOf([circle(50, 50, 20)]), { x0: 10, y0: 10, x1: 90, y1: 90 }, 0.4), out = outlinesAt(f, f.d, 5);
    expect(out).toHaveLength(1); for (const p of out[0]![0]!) expect(Math.abs(near(p, [50, 50]) - 25)).toBeLessThan(0.03);
  });
});
it('distances: no row is misread when corners lie on the grid', () => {
  for (const step of [0.1, 0.23, 0.3, 1 / 3]) for (const n of [8, 12, 40]) { const ring = Array.from({ length: n }, (_, i): XY => [30 + step * Math.round((12 / step) * Math.cos((i / n) * 2 * Math.PI)), 30 + step * Math.round((12 / step) * Math.sin((i / n) * 2 * Math.PI))]), f = distanceField([[ring]], { x0: 10, y0: 10, x1: 50, y1: 50 }, step); expect(outlinesAt(f, f.d, 0)).toHaveLength(1); }
});
describe('areas between lines', () => {
  it('finds each one that crossing lines close off', () => {
    // a noughts-and-crosses board closes off one area; with its frame, nine
    const board = [line([10, 0], [10, 30]), line([20, 0], [20, 30]), line([0, 10], [30, 10]), line([0, 20], [30, 20])];
    expect(enclosed(board)).toHaveLength(1);
    const nine = enclosed([...board, square(0, 0, 30)]);
    expect(nine).toHaveLength(9); for (const s of nine) expect(area(s[0]!)).toBeCloseTo(100, 6);
  });
  it('keeps what stands free inside as a hole, and takes edges drawn twice once', () => {
    const got = enclosed([square(0, 0, 30), square(10, 10, 10), square(30, 0, 30)]).map((s) => [s.length, Math.round(area(s[0]!))]).sort((a, b) => a[1]! - b[1]! || a[0]! - b[0]!);
    expect(got).toEqual([[1, 100], [1, 900], [2, 900]]);
  });
  it('two crossing circles make three areas that add up', () => {
    const got = enclosed([circle(50, 50, 20), circle(70, 50, 20)]);
    expect(got).toHaveLength(3); const lens = 2 * 400 * Math.acos(0.5) - 10 * Math.sqrt(1600 - 400);
    expect(got.reduce((m, s) => m + area(s[0]!), 0)).toBeCloseTo(2 * Math.PI * 400 - lens, -1);
  });
});

describe('repeat', () => {
  it('spiral: each copy is further out', () => {
    for (const spacing of ['even', 'angle']) { const r = change('spiral', [circle(105, 148.5, 3)], { count: 40, spacing, rotate: false }).map((p) => near(mid(p), C)); for (let i = 1; i < r.length; i++) expect(r[i]!).toBeGreaterThan(r[i - 1]!); expect(r[39]!).toBeCloseTo(8 + 18 * 4, 1); }
  });
  it.each([2, 6, 12])('kaleidoscope with %i wedges is the same turned or reflected', (segments) => {
    const out = change('kaleidoscope', sample(), { segments, angle: 10 }), n = segments / 2;
    expect(apart(transformPaths(out, turnAbout(C, 360 / n)), out)).toBeLessThan(0.002);
    const t = (2 * 10 * Math.PI) / 180, flip = out.map((p) => ({ ...p, pts: p.pts.map(([x, y]): XY => { const dx = x - C[0], dy = y - C[1]; return [C[0] + dx * Math.cos(t) + dy * Math.sin(t), C[1] + dx * Math.sin(t) - dy * Math.cos(t)]; }) }));
    expect(apart(flip, out)).toBeLessThan(0.002);
  });
  it('duplicator gives out pens in order, and leaves the first copy alone', () => {
    const out = change('duplicator', [square(50, 50, 10)], { count: 5, pens: 'cycle', jitter: 9 });
    expect(out.map((p) => p.pen)).toEqual(['black', 'red', 'blue', 'black', 'red']); expect(out[0]!.pts).toEqual(square(50, 50, 10).pts);
  });
  it('follow path: copies are the same distance apart along the line', () => {
    const rail = line([20, 50], [120, 50], [120, 150]), out = change('follow-path', [square(0, 0, 10)], { path: 'x', spacing: 24, scale: 100, align: false }, 1, guide(rail)).map(mid);
    expect(out).toHaveLength(9); const along = out.map(([x, y]) => (y < 50.001 ? x - 20 : 100 + y - 50)); for (let i = 1; i < 9; i++) expect(along[i]! - along[i - 1]!).toBeCloseTo(25, 6);
  });
  it('follow path: bent art keeps its distance from the line', () => {
    const out = change('follow-path', [line([0, 0], [40, 0]), line([0, 10], [40, 10])], { path: 'x', mode: 'bend', scale: 100 }, 1, guide(circle(105, 148, 50)));
    for (const p of out) for (const q of p.pts) expect(Math.abs(Math.abs(near(q, [105, 148]) - 50) - 5)).toBeLessThan(0.05);
  });
  it('pack into shape: copies stay inside and never overlap', () => {
    const shape = [circle(105, 148.5, 60, { group: 0 }), circle(105, 148.5, 20, { group: 0 })];
    const out = change('pack-shape', [circle(10, 10, 5)], { within: 'x', gap: 1, min: 4, max: 30 }, 1, guide(...shape)).map((p) => ({ c: mid(p), r: (boundsOf([p])!.x1 - boundsOf([p])!.x0) / 2 }));
    expect(out.length).toBeGreaterThan(40);
    for (const [i, a] of out.entries()) { expect(near(a.c, C) + a.r).toBeLessThan(60); expect(near(a.c, C) - a.r).toBeGreaterThan(20); for (const b of out.slice(i + 1)) expect(near(a.c, b.c)).toBeGreaterThan(a.r + b.r + 0.98); }
  });
  it.each(['grid', 'brick', 'drop'])('seamless tile laid as %s: lines meet across every edge', (offset) => {
    const w = 40, h = 30, one = change('seamless-tile', sample(), { width: w, height: h, offset, show: 'one' }), b = boundsOf(one)!;
    expect([b.x0, b.y0, b.x1, b.y1]).toEqual([85, 133.5, 125, 163.5].map((n) => expect.closeTo(n, 6)));
    const [u, v]: XY[] = offset === 'drop' ? [[w, h / 2], [0, h]] : offset === 'brick' ? [[w, 0], [w / 2, h]] : [[w, 0], [0, h]];
    const ends = [-2, -1, 0, 1, 2].flatMap((i) => [-2, -1, 0, 1, 2].flatMap((j) => transformPaths(one, translate(i * u![0] + j * v![0], i * u![1] + j * v![1])))).filter((p) => !p.closed).flatMap((p) => [p.pts[0]!, p.pts[p.pts.length - 1]!]);
    // the only loose ends are those of the drawing's own open line
    const cut = one.filter((p) => !p.closed).flatMap((p) => [p.pts[0]!, p.pts[p.pts.length - 1]!]).filter(([x, y]) => Math.min(x - 85, 125 - x, y - 133.5, 163.5 - y) < 1e-6);
    expect(cut.length).toBeGreaterThan(8); for (const e of cut) expect(ends.filter((q) => near(q, e) < 1e-6).length).toBeGreaterThanOrEqual(2);
  });
});

describe('lines', () => {
  it('recolor changes pens and nothing else, holes with their shapes', () => {
    for (const rule of ['order', 'random', 'length', 'blocks', 'across', 'down']) { const s = sample(), out = change('recolor', s, { rule }); expect(out.map((p) => p.pts)).toEqual(s.map((p) => p.pts)); expect(out[0]!.pen).toBe(out[1]!.pen); }
    expect(change('recolor', sample().slice(1)).map((p) => p.pen)).toEqual(['black', 'red', 'black', 'red']);
  });
  it('line filter: one in two keeps half, and the rest are the others', () => {
    const s = Array.from({ length: 20 }, (_, i) => line([0, i], [i + 1, i])), ids = (o: object) => change('line-filter', s, o).map((p) => p.pts[0]![1]);
    expect(ids({ n: 2 })).toHaveLength(10); expect([...ids({ n: 3 }), ...ids({ n: 3, invert: true })].sort((a, b) => a - b)).toEqual(s.map((_, i) => i));
    expect(ids({ rule: 'range', from: 25, to: 50 })).toEqual([5, 6, 7, 8, 9]); expect(ids({ rule: 'length', shortest: 5, longest: 8 })).toEqual([4, 5, 6, 7]);
  });
  it('distress leaves about the share asked for, on the lines there were', () => {
    const s = draw('moire-curtain', { pitch: 4 }), all = totalLength(s);
    for (const coverage of [30, 75]) expect((100 * totalLength(change('distress', s, { coverage }))) / all).toBeCloseTo(coverage, -1);
    const out = change('distress', [line([10, 50], [200, 50])], { coverage: 50 }); for (const p of out) for (const [, y] of p.pts) expect(y).toBeCloseTo(50, 9);
    expect(change('distress', s, { coverage: 100 })).toBe(s);
  });
  it('image overlay: white areas stay straight, dark ones shake', () => {
    const half = { aspect: 1, dark: (u: number) => (u < 0.5 ? 0 : 1) }, out = change('image-overlay', [line([25, 148], [100, 148]), line([110, 148], [180, 148])], { amplitude: 2 }, 1, { image: () => half });
    expect(out[0]!.pts).toEqual([[25, 148], [100, 148]]); const b = boundsOf([out[1]!])!; expect(b.y1 - b.y0).toBeGreaterThan(3.8);
  });
});

describe('combine', () => {
  it('blend: first and last are the lines themselves, with steps between', () => {
    const a = line([0, 0], [10, 0]), b = line([0, 11], [10, 11]), out = change('blend', [a, b], { steps: 10 });
    expect(out).toHaveLength(12); expect(out[0]).toBe(a); expect(out[11]).toBe(b); out.forEach((p, i) => expect(p.pts[0]![1]).toBeCloseTo(i, 9));
    const rings = change('blend', [circle(50, 50, 10), circle(50, 50, 20)], { steps: 1 }); for (const q of rings[1]!.pts) expect(near(q, [50, 50])).toBeCloseTo(15, 1);
  });
  it('blend does not twist closed lines that start in different places or run the other way', () => {
    const b = circle(50, 50, 20), turned = { ...b, pts: [...b.pts.slice(20), ...b.pts.slice(0, 20)].reverse() }, out = change('blend', [circle(50, 50, 10), turned], { steps: 1 });
    for (const q of out[1]!.pts) expect(Math.abs(near(q, [50, 50]) - 15)).toBeLessThan(0.3);
  });
  it('stitch: every thread ends on the lines', () => {
    const a = line([10, 10], [10, 110]), b = line([10, 110], [110, 110]), out = change('stitch', [a, b], { count: 21, keep: false });
    expect(out).toHaveLength(21); for (const { pts: [s, e] } of out) { expect(s![0]).toBeCloseTo(10, 9); expect(e![1]).toBeCloseTo(110, 9); expect(s![1] - 10).toBeCloseTo(e![0] - 10, 6); }
    for (const p of change('stitch', [circle(50, 50, 30)], { keep: false })) for (const q of p.pts) expect(Math.abs(near(q, [50, 50]) - 30)).toBeLessThan(0.03);
  });
  it('soft merge joins shapes closer than the distance, and only those', () => {
    const two = [circle(50, 50, 15), circle(85, 50, 15)]; // 5 mm between them
    expect(change('soft-merge', two, { distance: 6, radius: 0 })).toHaveLength(1); expect(change('soft-merge', two, { distance: 4, radius: 0 })).toHaveLength(2);
    const plain = change('soft-merge', [square(20, 20, 30), square(40, 40, 30)], { distance: 0, radius: 0 }); expect(plain).toHaveLength(1); expect(area(plain[0]!.pts)).toBeCloseTo(1700, -1);
    expect(change('soft-merge', two, { distance: 0, radius: 0, rings: 3 })).toHaveLength(2 + 2 + 1 + 1);
  });
});

describe('warp', () => {
  it('with nothing pulled, turned or raised, everything stays the very same', () => { const s = sample(); expect(change('warp', s)).toBe(s); expect(change('vortex', s, { angle: 0 })).toBe(s); expect(change('ripples', s, { amplitude: 0 })).toBe(s); });
  it('a pulled handle takes the drawing with it, exactly, and the other handles hold', () => {
    const mesh = Array.from({ length: 16 }, (): XY => [0, 0]); mesh[5] = [12, -7];
    const at = (i: number, j: number): XY => [15 + 60 * i, 15 + 89 * j], dot = (p: XY) => change('warp', [line(p, [p[0] + 0.001, p[1]])], { mesh })[0]!.pts[0]!;
    expect(near(dot(at(1, 1)), [87, 97])).toBeLessThan(1e-9); expect(near(dot(at(2, 1)), at(2, 1))).toBeLessThan(1e-9); expect(near(dot(at(1, 2)), at(1, 2))).toBeLessThan(1e-9);
  });
  it('a vortex leaves what is outside it alone', () => { const far = line([5, 5], [90, 5]); expect(change('vortex', [far], { radius: 40 })[0]).toBe(far); });
});

describe('cut', () => {
  it.each([[true, 'curved'], [false, 'straight']])('knife (smooth %s): both sides together are the whole drawing', (smooth) => {
    const s = sample(), o = { smooth, dx: 0, dy: 0, line: [[-40, 60], [0, -30], [20, 40], [50, -60]] }, a = change('knife', s, { ...o, keep: 'a' }), b = change('knife', s, { ...o, keep: 'b' });
    expect(a.length).toBeGreaterThan(1); expect(b.length).toBeGreaterThan(1); expect(Math.abs(totalLength([...a, ...b]) - totalLength(s))).toBeLessThan(0.01);
    const back = joinPaths([...a, ...b]).filter((p) => p.closed); expect(back).toHaveLength(4);
  });
  it('knife with a shape cuts round it', () => {
    const s = [square(0, 0, 100)], cut = guide(circle(0, 0, 50)), inside = change('knife', s, { cutter: 'x', keep: 'a', dy: 0 }, 1, cut);
    expect(totalLength(inside)).toBeCloseTo(100, 1); expect(totalLength(change('knife', s, { cutter: 'x', keep: 'b' }, 1, cut))).toBeCloseTo(300, 1);
  });
  it('split with nothing moved is the same drawing; moved, nothing is lost', () => {
    const s = sample(); expect(change('split', s, { dx: 0 })).toBe(s);
    for (const o of [{}, { rows: 5, cols: 4, jag: 80, gap: 3 }, { angle: 30, rows: 6, jag: 100 }, { rows: 3, cols: 3, which: 'checker', turn: 20 }]) expect(Math.abs(totalLength(change('split', s, o)) - totalLength(s))).toBeLessThan(0.01);
  });
  it('decoder wheel: no turn gives the drawing back; turned, nothing is lost and rings keep their distance', () => {
    const s = sample(); expect(change('decoder-wheel', s, { angle: 0 })).toBe(s);
    const out = change('decoder-wheel', s, { angle: 20 }); expect(Math.abs(totalLength(out) - totalLength(s))).toBeLessThan(0.01);
    expect(Math.max(...out.flatMap((p) => p.pts).map((q) => near(q, C)))).toBeCloseTo(Math.max(...s.flatMap((p) => p.pts).map((q) => near(q, C))), 6);
  });
});

describe('fill, further', () => {
  it('areas between lines, or only the ones pointed at', () => {
    const board = [line([90, 130], [90, 170]), line([110, 130], [110, 170]), line([80, 140], [120, 140]), line([80, 160], [120, 160])];
    const out = change('fill', board, { find: 'areas', spacing: 1, outline: false }); const made = out.filter((p) => !board.includes(p)), b = boundsOf(made)!;
    expect(made.length).toBeGreaterThan(20); expect([b.x0, b.y0, b.x1, b.y1]).toEqual([90, 140, 110, 160].map((n) => expect.closeTo(n, 0)));
    const two = [square(100, 140, 10), square(140, 140, 10)], one = change('fill', two, { only: [[0, 0]], outline: false }); expect(boundsOf(one)!.x1).toBeLessThan(110.01);
  });
  it('rings keep to their spacing and out of holes', () => {
    const out = change('fill', [circle(100, 100, 30, { group: 0 }), circle(100, 100, 10, { group: 0 })], { pattern: 'rings', spacing: 2, outline: false }), r = out.map((p) => near(p.pts[0]!, [100, 100])).sort((a, b) => a - b);
    // from both edges inwards: 11, 13 … 19 and 21 … 29
    expect(out).toHaveLength(10); r.forEach((v, i) => expect(Math.abs(v - (11 + 2 * i))).toBeLessThan(0.05));
  });
  it.each(['lines', 'dots', 'rings', 'waves'])('%s fade to nothing', (pattern) => {
    const out = change('fill', [square(50, 50, 60)], { pattern, spacing: 1.5, fade: 100, fadeAngle: 90, outline: false }), cut = (lo: number, hi: number) => totalLength(out.flatMap((p) => { const l = drawn(p); return l.slice(1).flatMap((q, i) => { const m = (q[1] + l[i]![1]) / 2; return m >= lo && m < hi ? [{ ...p, closed: false, pts: [l[i]!, q] }] : []; }); }));
    if (pattern === 'lines') { const top = totalLength(out.filter((p) => p.pts[0]![1] < 80)); expect(top).toBeGreaterThan(1.5 * totalLength(out.filter((p) => p.pts[0]![1] >= 80))); } else expect(cut(50, 70)).toBeGreaterThan(1.8 * cut(90, 110));
  });
});

it('flow field: no line enters a shape it flows round, and the lines still keep apart', () => {
  const shape = [circle(105, 148, 30), square(40, 60, 30)], out = draw('flow-field', { around: 'x', clear: 1.5 }, 1, undefined, guide(...shape)), f = distanceField(shapesOf(shape), { x0: 0, y0: 0, x1: 210, y1: 297 }, 0.5);
  expect(out.length).toBeGreaterThan(50); for (const p of out) for (const [x, y] of p.pts) expect(distanceAt(f, x, y)).toBeGreaterThan(1.4);
  for (let i = 0; i < out.length; i += 3) for (let j = i + 1; j < out.length; j += 3) for (const q of out[i]!.pts) for (const r of out[j]!.pts) if (near(q, r) < 1.5) throw new Error('too close');
});
it('circle packing fills a chosen shape and stays in it', () => {
  const shape = [square(50, 80, 100, { group: 0 }), circle(100, 130, 20, { group: 0 })], z = region(shape.map((p) => p.pts), true), out = draw('circle-packing', { within: 'x' }, 1, undefined, guide(...shape));
  expect(out.length).toBeGreaterThan(80); for (const p of out) for (const [x, y] of p.pts) expect(locate(z, x, y)).not.toBe('out');
  expect(() => draw('circle-packing', { within: 'x' }, 1, undefined, guide(line([0, 0], [9, 9])))).toThrow(/no closed shape/);
  expect(lengthOf(out[0]!.pts)).toBeGreaterThan(0);
});

it('knife round a shape puts every line on its right side, however closely it grazes the edge', () => {
  const star = draw('spirograph', { size: 130 }), lines = draw('moire-curtain', { offset: 0, slide: 0, pitch: 4 }), zones = shapesOf(star).map((s) => region(s, true));
  const cut = (keep: string) => change('knife', lines, { cutter: 'x', keep, dy: 0 }, 1, guide(...star)), one = cut('a'), other = cut('b');
  const steps = (paths: Path[]) => paths.flatMap((q) => { const l = drawn(q); return l.slice(1).map((e, i) => zones.map((z) => locate(z, (l[i]![0] + e[0]) / 2, (l[i]![1] + e[1]) / 2))); });
  expect(steps(one).filter((at) => at.every((w) => w === 'out'))).toHaveLength(0);
  expect(steps(other).filter((at) => at.includes('in'))).toHaveLength(0);
  expect(totalLength(one) + totalLength(other)).toBeCloseTo(totalLength(lines), 2);
});
