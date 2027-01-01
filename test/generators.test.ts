import { describe, expect, it } from 'vitest';
import { boundsOf, drawn, lengthOf, type Path, type XY } from '../src/geo/paths';
import { area, voronoiCells } from '../src/geo/polygon';
import { mulberry32 } from '../src/geo/random';
import { locate, region } from '../src/geo/region';
import { textWidth, write } from '../src/geo/strokefont';
import { contextFor } from '../src/engine/evaluate';
import { cleanValues, type PointsParam } from '../src/tools/contract';
import { roundTicks } from '../src/tools/generators/data';
import { grow, readRules } from '../src/tools/generators/fractals';
import { setOut } from '../src/tools/generators/panel';
import { nextLife, readRule } from '../src/tools/generators/patterns';
import { sequenceOf } from '../src/tools/generators/sequence';
import { wireUp } from '../src/tools/generators/signal';
import { monthOf } from '../src/tools/generators/technical';
import { kites, looseEdges, rhombs, spectres } from '../src/tools/generators/tilings';
import { toolById } from '../src/tools/registry';
import { readNumber, readTable } from '../src/tools/table';
import { C, draw, line, near, PAGE, sources, square } from './helpers';

const at = (x: number, y: number): XY => [C[0] + x, C[1] + y];
const same = (a: Path[], b: Path[]) => JSON.stringify(a) === JSON.stringify(b);

describe('light rays', () => {
  const through = (paths: Path[], q: XY) => Math.max(...paths.map((p) => { const [a, b] = [p.pts[0]!, p.pts[1]!], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (b[1] - a[1]) * (a[0] - q[0])) / l; }));
  it('parallel rays in a parabola meet at its focus', () => {
    for (const turn of [0, 30]) { const a = (turn * Math.PI) / 180, out = draw('light-rays', { mirror: 'parabola', focus: 40, wide: 100, show: false, turn, angle: turn, rays: 60 }); expect(out.length).toBeGreaterThan(50); expect(through(out, at(40 * Math.sin(a), -40 * Math.cos(a)))).toBeLessThan(0.1); }
  });
  it('a lamp at the focus gives parallel rays', () => { const dirs = draw('light-rays', { mirror: 'parabola', focus: 30, wide: 120, show: false, light: 'point', lamp: [0, -30], rays: 40 }).map(({ pts: [a, b] }) => Math.abs((b![0] - a![0]) / (b![1] - a![1]))); expect(Math.max(...dirs)).toBeLessThan(0.005); });
  it('bounces off another layer as off a wall', () => {
    const out = draw('light-rays', { mirror: 'layer', shape: 'x', rays: 5, angle: 45, show: false, reach: 20 }, 1, PAGE, { layer: () => [line([60, 150], [150, 150])] });
    expect(out).toHaveLength(5); for (const { pts: [a, b] } of out) { expect(a![1]).toBeCloseTo(150, 6); expect(b![1]).toBeLessThan(150); expect(Math.abs(b![0] - a![0])).toBeCloseTo(Math.abs(b![1] - a![1]), 6); }
    expect(() => draw('light-rays', { mirror: 'layer' })).toThrow(/Choose the layer/);
  });
});

it('contour bloom: no ring meets itself or the next', () => {
  for (const p of [{ rings: 12 }, { rings: 12, depth: 95, pinch: 100, wobble: 100, uneven: 100, petals: 3, twist: 200 }]) {
    const rings = draw('contour-bloom', p), far = rings.map((r) => r.pts.map((q) => near(q, C)));
    expect(rings).toHaveLength(12);
    for (let k = 1; k < 12; k++) far[k]!.forEach((d, i) => expect(d).toBeGreaterThan(far[k - 1]![i]!));
  }
});
it('ribbon fold has the strands asked for', () => { for (const strands of [2, 33, 80]) expect(draw('ribbon-fold', { strands })).toHaveLength(strands); });
it('gravity well: nothing enters the disc', () => {
  for (const style of ['lines', 'dashes', 'dots']) for (const mass of [[0, 0], [37, -20]]) for (const strength of [0, 55, 100]) for (const turn of [0, 33]) {
    const out = draw('gravity-well', { style, mass, strength, turn, show: false, lines: 31, radius: 28, clear: 1, spacing: 4 });
    expect(Math.min(...out.flatMap((p) => p.pts).map((q) => near(q, at(mass[0]!, mass[1]!))))).toBeGreaterThan(28);
  }
});
it('organic fronds: the halves are exact reflections', () => {
  const out = draw('organic-fronds'), n = out.length / 2;
  for (let i = 0; i < n; i++) out[i]!.pts.forEach(([x, y], k) => { const [u, v] = out[n + i]!.pts[k]!; expect(Math.abs(x + u - 210) + Math.abs(y - v)).toBeLessThan(1e-9); });
  expect(Math.min(...out.slice(0, n).flatMap((p) => p.pts.map(([x]) => x)))).toBeGreaterThanOrEqual(105 - 1e-9);
});

describe('fractal atlas', () => {
  it('a Koch curve has 4^n pieces to each side', () => { for (const depth of [0, 1, 2, 3, 4]) { const [p, ...rest] = draw('fractal-atlas', { family: 'koch', depth }); expect(rest).toHaveLength(0); expect(p!.closed).toBe(true); expect(p!.pts).toHaveLength(3 * 4 ** depth); } });
  it('follows your own rules, and explains what is wrong with them', () => {
    expect(grow({ axiom: 'F', rules: readRules('F=F+F\n'), angle: 90 }, 2)[0]).toHaveLength(5);
    expect(grow({ axiom: 'F[+F]F', rules: {}, angle: 90 }, 0)).toHaveLength(2);
    expect(() => draw('fractal-atlas', { family: 'own', rules: 'nonsense' })).toThrow(/not a rule/);
    expect(() => draw('fractal-atlas', { family: 'own', rules: 'F=FFFFFFFF', depth: 20 })).toThrow(/too long/);
    expect(() => draw('fractal-atlas', { family: 'own', axiom: 'X' })).toThrow(/draw nothing/);
  });
  it('contours are nested and keep to the view', () => {
    const out = draw('fractal-atlas', { levels: 8 }), b = boundsOf(out)!;
    expect(b.x0).toBeGreaterThanOrEqual(15 - 1e-6); expect(b.y1).toBeLessThanOrEqual(282 + 1e-6);
    // no line runs along the frame
    for (const p of out) { const l = drawn(p); l.slice(1).forEach((q, i) => expect(q[0] < 15 + 1e-6 && l[i]![0] < 15 + 1e-6).toBe(false)); }
  });
});

it('pattern maker: with nothing changing, every copy is the same', () => {
  const out = draw('pattern-maker', { count: 7, turn: 0, scale: 100 });
  expect(out).toHaveLength(7); for (const p of out) expect(p.pts).toEqual(out[0]!.pts);
  const src = [square(20, 20, 10)], row = draw('pattern-maker', { source: 'x', count: 3, turn: 0, scale: 100, dx: 20 }, 1, PAGE, { layer: () => src });
  expect(row.map((p) => p.pts[0]![0] - row[0]!.pts[0]![0])).toEqual([0, 20, 40].map((v) => expect.closeTo(v, 9)));
});

describe('cellular mosaic', () => {
  const b = { x0: 0, y0: 0, x1: 100, y1: 100 };
  it('cells cover the area once, and each holds what is nearest its site', () => {
    const r = mulberry32(3), sites = Array.from({ length: 80 }, (): XY => [r() * 100, r() * 100]), cells = voronoiCells(b, sites);
    expect(cells.reduce((n, c) => n + Math.abs(area(c)), 0)).toBeCloseTo(10_000, 6);
    for (let i = 0; i < 200; i++) { const q: XY = [r() * 100, r() * 100], k = sites.reduce((m, s, j) => (near(s, q) < near(sites[m]!, q) ? j : m), 0); expect(locate(region([cells[k]!], false), q[0], q[1])).not.toBe('out'); }
  });
  it('moving one site changes only its cell and its neighbours', () => {
    const t = toolById('cellular-mosaic')!, ctx = contextFor(PAGE, 1, sources()), sites = (t.params.sites as PointsParam).from!(cleanValues(t.params, {}, []), ctx);
    expect(sites).toHaveLength(60);
    const groups = (s: XY[]) => { const m = new Map<number, string>(); for (const p of draw('cellular-mosaic', { sites: s, nest: 1, fill: 'lines' })) if (p.group !== undefined) m.set(p.group, JSON.stringify(p.pts)); return m; };
    const before = groups(sites), k = 20, moved = groups(sites.map((s, i) => (i === k ? [s[0] + 3, s[1] + 2] : s))), cells = voronoiCells({ x0: 15, y0: 15, x1: 195, y1: 282 }, sites.map(([x, y]) => at(x, y)));
    const changed = [...before.keys()].filter((i) => before.get(i) !== moved.get(i)), touches = (i: number) => cells[i]!.some((q) => cells[k]!.some((v) => near(q, v) < 1e-6));
    expect(changed).toContain(k); expect(changed.length).toBeLessThan(14); for (const i of changed) expect(touches(i)).toBe(true);
    // taking the cells over by hand changes nothing that can be seen
    const auto = draw('cellular-mosaic', { nest: 1 }), hand = draw('cellular-mosaic', { nest: 1, sites });
    expect(hand).toHaveLength(auto.length); auto.forEach((p, i) => p.pts.forEach((q, j) => expect(near(q, hand[i]!.pts[j] ?? [0, 0])).toBeLessThan(0.1)));
  });
  it('without a gap, an edge between two cells is drawn once', () => {
    const out = draw('cellular-mosaic', { gap: 0, nest: 1 }), keys = out.flatMap((p) => drawn(p).slice(1).map((q, i) => { const o = drawn(p)[i]!; return `${Math.round((q[0] + o[0]) * 100)} ${Math.round((q[1] + o[1]) * 100)}`; }));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
it('pebble garden: stones never overlap', () => {
  for (const p of [{}, { uneven: 0, gap: 0 }, { min: 6, max: 30, uneven: 100 }]) {
    const stones = draw('pebble-garden', { ...p, rings: 1 }), rs = stones.map((s) => region([s.pts], false)), bs = stones.map((s) => boundsOf([s])!);
    expect(stones.length).toBeGreaterThan(20);
    stones.forEach((s, i) => stones.forEach((_, j) => { if (i === j || bs[i]!.x1 < bs[j]!.x0 || bs[j]!.x1 < bs[i]!.x0 || bs[i]!.y1 < bs[j]!.y0 || bs[j]!.y1 < bs[i]!.y0) return; for (const q of s.pts) expect(locate(rs[j]!, q[0], q[1])).toBe('out'); }));
  }
});
it('pixel drift: steps are square unless they slant', () => {
  const level = (p: object) => draw('pixel-drift', p).flatMap((l) => l.pts.slice(1).map((q, i) => Math.min(Math.abs(q[0] - l.pts[i]![0]), Math.abs(q[1] - l.pts[i]![1]))));
  expect(Math.max(...level({ bands: 0 }))).toBe(0); expect(Math.max(...level({ bands: 0, slant: 2 }))).toBeGreaterThan(0.5);
});

describe('cellular automata', () => {
  it('a glider is back in shape after four steps, one place along', () => {
    const w = 12, now = new Uint8Array(w * w); for (const [x, y] of [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]]) now[y! * w + x!] = 1;
    let g: Uint8Array = now; for (let i = 0; i < 4; i++) g = nextLife(g, w, w, readRule('B3/S23'));
    const want = new Uint8Array(w * w); now.forEach((v, k) => { if (v) want[k + w + 1] = 1; });
    expect([...g]).toEqual([...want]);
  });
  it('rule 90 from one cell is Sierpinski’s triangle', () => { const ys = draw('cellular-automata', { kind: 'line', number: 90, start: 'one', cols: 65, size: 100 }).map((p) => Math.round((boundsOf([p])!.y0 - 15) / (180 / 65))), count = (j: number) => ys.filter((y) => y === Math.min(...ys) + j).length; expect([0, 1, 2, 3, 4, 7, 8].map(count)).toEqual([1, 2, 2, 4, 2, 8, 2]); });
  it('later generations hide the earlier ones behind them', () => {
    const all = draw('cellular-automata', { stack: 3, dx: 2, dy: 2, cols: 24 }), top = all.filter((p) => p.pen === all[all.length - 1]!.pen), rs = top.map((p) => region([p.pts], false));
    for (const p of all.filter((q) => !top.includes(q))) for (const q of p.pts) expect(rs.some((r) => locate(r, q[0], q[1]) === 'in')).toBe(false);
  });
  it('explains a rule it cannot read', () => { expect(() => draw('cellular-automata', { rule: 'x' })).toThrow(/B3\/S23/); });
});

describe('aperiodic tiles', () => {
  const R = 12, r = mulberry32(5), sets = { penrose: rhombs(5, [0.1, 0.27, 0.33, 0.61, -1.31], R), ammann: rhombs(4, [0.1, 0.27, 0.33, 0.61], R), kites: kites(R, [5, 3], 0), spectre: spectres(R, r) };
  it.each(Object.entries(sets))('%s: tiles fill the plane, each edge shared by two', (_, tiles) => {
    expect(looseEdges(tiles).filter(([a, b]) => Math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) < R - 1)).toHaveLength(0);
    // any place is in exactly one tile
    const rs = tiles.map((t) => region([t.pts], false));
    for (let i = 0; i < 300; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * (R - 1), hits = rs.map((q) => locate(q, d * Math.cos(a), d * Math.sin(a))); if (!hits.includes('on')) expect(hits.filter((h) => h === 'in')).toHaveLength(1); }
  });
  it('kinds of tile come in the right numbers', () => { const share = (t: { type: number }[]) => t.filter((q) => !q.type).length / t.filter((q) => q.type).length; expect(share(rhombs(5, [0.1, 0.27, 0.33, 0.61, -1.31], 30))).toBeCloseTo(1.618, 1); expect(share(kites(30, [5, 3], 0))).toBeCloseTo(1.618, 1); });
  it.each(['penrose', 'kites', 'ammann', 'spectre'])('%s: a shared edge is drawn once', (tiling) => {
    const keys = draw('aperiodic-tiles', { tiling }).flatMap((p) => { const l = drawn(p); return l.slice(1).map((q, i) => `${Math.round((q[0] + l[i]![0]) * 20)} ${Math.round((q[1] + l[i]![1]) * 20)}`); });
    expect(keys.length).toBeGreaterThan(200); expect(new Set(keys).size).toBe(keys.length);
  });
  it('arcs run on from tile to tile', () => {
    for (const tiling of ['penrose', 'kites', 'spectre']) { const ends = draw('aperiodic-tiles', { tiling, style: 'arcs', edges: false, penA: 'black', penB: 'black' }).filter((p) => !p.closed).flatMap((p) => [p.pts[0]!, p.pts[p.pts.length - 1]!]); for (const [x, y] of ends) expect(Math.min(x - 15, 195 - x, y - 15, 282 - y)).toBeLessThan(0.01); }
  });
});
it('rosette tiles: opposite edges of the repeat match', () => {
  for (const drop of [false, true]) {
    const out = draw('rosette-tiles', { cols: 4, drop, frame: 'square' }), s = 45, marks = (x: number) => out.flatMap((p) => { const l = drawn(p); return l.slice(1).flatMap((q, i) => { const o = l[i]!; if ((o[0] - x) * (q[0] - x) >= 0) return []; const y = o[1] + ((q[1] - o[1]) * (x - o[0])) / (q[0] - o[0]); return y > 80 && y < 80 + s ? [y] : []; }); }).sort((a, b) => a - b);
    const a = marks(15 + s + 1), b = marks(15 + 3 * s + 1);
    expect(a.length).toBeGreaterThan(2); expect(b).toHaveLength(a.length); a.forEach((y, i) => expect(b[i]).toBeCloseTo(y, 6));
  }
});

describe('text', () => {
  const base = { start: 0, op: 'add', step: 5, count: 3, decimals: 0, before: '', after: '', every: 1, blank: '', own: '' };
  it('sequences follow their rule', () => {
    expect(sequenceOf(base)).toEqual(['0', '5', '10']);
    expect(sequenceOf({ ...base, op: 'times', start: 1, step: 2, count: 5, after: ' mm' })).toEqual(['1 mm', '2 mm', '4 mm', '8 mm', '16 mm']);
    expect(sequenceOf({ ...base, count: 5, blank: '2, 4', own: '5=End\n1: Start' })).toEqual(['Start', '', '10', '', 'End']);
    expect(sequenceOf({ ...base, start: -0.2, step: 0.1, decimals: 1 })).toEqual(['-0.2', '-0.1', '0.0']);
  });
  it('letters are as tall as asked, and stand where they should', () => {
    const b = boundsOf(write('HE', [50, 50], { size: 7, pen: 'x', align: 'right' }))!;
    expect(b.y1).toBeCloseTo(50, 6); expect(b.y0).toBeCloseTo(43, 6); expect(b.x1).toBeLessThanOrEqual(50);
    const fit = boundsOf(write('A long line of words', [0, 0], { size: 7, pen: 'x', fit: 30 }))!; expect(fit.x1 - fit.x0).toBeLessThanOrEqual(30);
    expect(textWidth('é', 5)).toBe(textWidth('e', 5)); expect(write('é', [0, 0], { size: 5, pen: 'x' }).length).toBe(write('e', [0, 0], { size: 5, pen: 'x' }).length + 1);
  });
  it('a full arc leaves no label on top of another', () => { const out = draw('text-sequence', { layout: 'arc', sweep: 360, count: 4, ticks: 5 }); expect(out.filter((p) => !p.closed && p.pts.length === 2 && Math.abs(lengthOf(p.pts) - 5) < 1e-9).length).toBe(4); });
});

describe('data', () => {
  it('reads tables as people have them', () => {
    expect(readTable('Name\tCount\nA\t1\nB\t2')).toEqual({ head: ['Name', 'Count'], rows: [['A', '1'], ['B', '2']] });
    expect(readTable('a;"1,5; really"\r\nb;"say ""hi"""\r\n')).toEqual({ head: ['a', '1,5; really'], rows: [['b', 'say "hi"']] });
    expect(readTable('1,2\n3')).toEqual({ head: ['Column 1', 'Column 2'], rows: [['1', '2'], ['3', '']] });
    expect(['1,234.5', '1.234,5', '12 %', '-3', '−3', '1,5', '1,500', 'x', '', '$4'].map(readNumber)).toEqual([1234.5, 1234.5, 12, -3, -3, 1.5, 1500, null, null, 4]);
  });
  it('bars are as tall as their values', () => {
    const tall = (table: string, more = {}) => draw('data', { table, shade: 0, axes: false, rules: false, ...more }).filter((p) => p.closed).map((p) => { const b = boundsOf([p])!; return b.y1 - b.y0; });
    const h = tall('a,10\nb,20\nc,35\nd,5'); expect(h).toHaveLength(4); [10, 20, 35, 5].forEach((v, i) => expect(h[i]! / h[0]!).toBeCloseTo(v / 10, 9));
    const [up, down] = tall('a,10\nb,-20'); expect(down! / up!).toBeCloseTo(2, 9);
  });
  it('ticks are round and take everything in', () => { expect(roundTicks(0, 88)).toEqual([0, 20, 40, 60, 80, 100]); expect(roundTicks(-3, 7)).toEqual([-4, -2, 0, 2, 4, 6, 8]); for (const [a, b] of [[0, 0], [5, 5], [-2, -2], [0, 1e-9], [0, 1e12]]) { const t = roundTicks(a!, b!); expect(t.length).toBeGreaterThan(1); expect(t.length).toBeLessThan(15); } });
  it('says what is wrong with a table', () => { expect(() => draw('data', { table: '' })).toThrow(/empty/); expect(() => draw('data', { table: 'a,b\nc,d', first: 2 })).toThrow(/no numbers/); expect(() => draw('data', { table: '1\n2', first: 3 })).toThrow(/only 1 column/); });
  it('copes with odd tables in every chart', () => { for (const chart of ['bar', 'line', 'area', 'scatter', 'radial']) for (const table of ['1,5', '1,0\n2,0', '1,5\n2,\n3,7', '1,5\n1,5']) { try { for (const p of draw('data', { chart, table, values: true })) for (const q of p.pts) expect(Number.isFinite(q[0]) && Number.isFinite(q[1])).toBe(true); } catch (e) { expect((e as Error).message).toMatch(/above zero|no room/); } } });
});

describe('technical layout', () => {
  it('a ruler measures true', () => {
    for (const [units, unit, many] of [['cm', 10, 10], ['in', 25.4, 16]] as const) { const ticks = draw('technical-layout', { recipe: 'ruler', units, long: 5, turn: 0 }).filter((p) => p.pts.length === 2 && Math.abs(p.pts[0]![0] - p.pts[1]![0]) < 1e-9 && Math.abs(p.pts[0]![1] - C[1]) < 1e-9 && lengthOf(p.pts) > 2.5).map((p) => p.pts[0]![0]).sort((a, b) => a - b); expect(ticks).toHaveLength(5 * many + 1); ticks.forEach((x, i) => expect(x - ticks[0]!).toBeCloseTo((i * unit) / many, 9)); }
  });
  it('a calendar matches its year', () => { expect(monthOf(2027, 0)).toEqual({ first: 4, days: 31 }); expect(monthOf(2024, 1)).toEqual({ first: 3, days: 29 }); expect(monthOf(1900, 1).days).toBe(28); expect(monthOf(2000, 1).days).toBe(29); });
});

it('signal flow: wires keep clear of parts and of each other', () => {
  for (const seed of [1, 2, 3]) for (const set of ['mixed', 'digital', 'analogue']) {
    const b = wireUp(56, 82, { density: 90, set, labels: true }, mulberry32(seed)); expect(b.parts.length).toBeGreaterThan(8); expect(b.wires.length).toBeGreaterThan(5);
    const used = new Map<string, number>();
    b.wires.forEach((w, k) => w.slice(1).forEach((q, i) => {
      const a = w[i]!, n = Math.max(Math.abs(q[0] - a[0]), Math.abs(q[1] - a[1])); expect(a[0] === q[0] || a[1] === q[1]).toBe(true);
      for (let s = 0; s <= n; s++) {
        const x = a[0] + ((q[0] - a[0]) * s) / n, y = a[1] + ((q[1] - a[1]) * s) / n, end = (i === 0 && s === 0) || (i === w.length - 2 && s === n), key = `${x},${y}`;
        expect(used.get(key) ?? k).toBe(k); used.set(key, k);
        // only the ends of a wire touch a part, at its pins
        if (!end) for (const p of b.parts) expect(x >= p.x && x <= p.x + p.part.w && y >= p.y && y <= p.y + p.part.h).toBe(false);
      }
    }));
  }
});
it('control panel: instruments never overlap, up to 600 of them', () => {
  for (const count of [1, 60, 600]) {
    const { places, cols, rows } = setOut(160, 240, count, { dial: 4, meter: 2, recorder: 1, digits: 2, knob: 5, switch: 5, lamp: 3, slider: 2 }, mulberry32(count)), seen = new Set<number>();
    expect(places).toHaveLength(count);
    for (const p of places) { expect(p.x + p.w).toBeLessThanOrEqual(cols); expect(p.y + p.h).toBeLessThanOrEqual(rows); for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) { const k = (p.y + j) * cols + p.x + i; expect(seen.has(k)).toBe(false); seen.add(k); } }
  }
  expect(() => draw('control-panel', { dial: 0, meter: 0, recorder: 0, digits: 0, knob: 0, switch: 0, lamp: 0, slider: 0 })).toThrow(/none/);
});
it('double take: strips take turns, and the print is as wide as both pictures', () => {
  const plain = { layer: (id: string) => [{ ...square(0, 0, 50), pen: id === 'a' ? 'black' : 'red' }, ...[10, 20, 30, 40].map((y): Path => ({ pts: [[0, y], [50, y]], closed: false, pen: id === 'a' ? 'black' : 'red' }))] };
  const out = draw('double-take', { a: 'a', b: 'b', width: 60, height: 60, pitch: 10, score: false }, 1, PAGE, plain), b = boundsOf(out)!;
  expect(b.x1 - b.x0).toBeCloseTo(120, 6);
  const mids = out.filter((p) => !p.closed && p.pts.length === 2 && p.pts[0]![1] === p.pts[1]![1] && Math.abs(lengthOf(p.pts) - 10) < 1e-6), pens = Array.from({ length: 12 }, (_, i) => new Set(mids.filter((p) => Math.floor((Math.min(p.pts[0]![0], p.pts[1]![0]) - b.x0 + 1) / 10) === i).map((p) => p.pen)));
  pens.forEach((s, i) => expect([...s]).toEqual([i % 2 ? 'red' : 'black']));
  expect(same(draw('double-take', { show: 'left', score: false }), draw('double-take', { show: 'right', score: false }))).toBe(false);
});
