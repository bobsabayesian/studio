import { describe, expect, it } from 'vitest';
import { DEFAULT_PENS } from '../src/doc/types';
import { contextFor, hashText } from '../src/engine/evaluate';
import { boundsOf, clipToBox, drawn, lengthOf, ToolError, totalLength, type Path, type XY } from '../src/geo/paths';
import { cleanValues, type Params, type Tool } from '../src/tools/contract';
import { turnsToClose } from '../src/tools/generators/spirograph';
import { searchTools, TOOLS } from '../src/tools/registry';
import { C, change, draw, line, near, PAGE, sources, square } from './helpers';

const sample = (): Path[] => [square(60, 90, 40, { group: 0 }), square(70, 100, 15, { group: 0 }), square(110, 150, 50, { group: 1 }), line([50, 200], [160, 210]), line([80, 60], [100, 75], [150, 60])];
const run = (t: Tool, params: object, seed = 1) => { const p = cleanValues(t.params, params, DEFAULT_PENS), c = contextFor(PAGE, seed, sources()); return t.kind === 'generator' ? t.run(p, c) : t.run(sample(), p, c); };
const print = (paths: Path[]) => hashText(JSON.stringify(paths.map((p) => [p.pen, p.closed, p.pts.map(([x, y]) => [Math.round(x * 100), Math.round(y * 100)])])));

describe('every tool', () => {
  it('has its own id and is found by its name', () => {
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
    for (const t of TOOLS) expect(searchTools(t.name)[0]).toBe(t);
    expect(searchTools('moire').map((t) => t.id)).toContain('moire-curtain');
    expect(searchTools('')).toHaveLength(TOOLS.length);
  });
  // a change here means saved projects will be redrawn differently: raise the tool's version if that is meant
  it.each(TOOLS.map((t) => [t.id, t] as const))('%s draws what it always has', (_, t) => { expect(`${t.version}:${print(run(t, {}))}`).toMatchSnapshot(); });
  it.each(TOOLS.map((t) => [t.id, t] as const))('%s repeats itself, and follows its seed', (_, t) => {
    expect(print(run(t, {}, 5))).toBe(print(run(t, {}, 5)));
    // settings under which chance has something to decide
    const chance: Record<string, object> = { 'line-modifier': { style: 'rough' }, recolor: { rule: 'random' }, 'line-filter': { rule: 'random' }, split: { how: 'random' }, 'decoder-wheel': { how: 'random' } };
    const loose = { jitter: 5, vary: 30, ...chance[t.id] };
    expect(print(run(t, loose, 5)) !== print(run(t, loose, 6))).toBe(t.seeded);
  });
  it.each(TOOLS.map((t) => [t.id, t] as const))('%s copes with settings at their limits', (_, t) => {
    const at = (pick: (lo: number, hi: number, k: number) => number) => Object.fromEntries(Object.entries(t.params as Params).map(([key, p], k) => [key, p.type === 'number' ? pick(p.min, p.max, k) : p.type === 'choice' ? p.options[k % p.options.length]![0] : p.type === 'toggle' ? k % 2 === 0 : undefined]));
    for (const pick of [(lo: number) => lo, (_: number, hi: number) => hi, (lo: number, hi: number, k: number) => (k % 2 ? lo : hi), (lo: number, hi: number, k: number) => (k % 2 ? hi : lo)]) {
      const from = performance.now();
      try {
        for (const p of run(t, at(pick))) for (const [x, y] of p.pts) if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('not a number');
      } catch (e) { if (!(e instanceof ToolError)) throw e; }
      expect(performance.now() - from).toBeLessThan(20_000);
    }
  }, 90_000);
  it('is quick with its usual settings', () => { for (const t of TOOLS) { run(t, {}); const from = performance.now(); run(t, {}); expect(performance.now() - from, t.id).toBeLessThan(200); } });
});

describe('spirograph', () => {
  it('closes after lcm(ring, gear) / ring turns', () => {
    expect(turnsToClose(96, 36)).toBe(3);
    const p = draw('spirograph', { hole: 0.7 })[0]!;
    expect(p.closed).toBe(true);
    let turned = 0; // how many times the line goes round the middle
    const l = drawn(p);
    for (let i = 1; i < l.length; i++) { const a = [l[i - 1]![0] - C[0], l[i - 1]![1] - C[1]], b = [l[i]![0] - C[0], l[i]![1] - C[1]]; turned += Math.atan2(a[0]! * b[1]! - a[1]! * b[0]!, a[0]! * b[0]! + a[1]! * b[1]!); }
    expect(Math.abs(turned / (2 * Math.PI))).toBeCloseTo(3, 6);
    expect(near(l[l.length - 1]!, l[l.length - 2]!)).toBeLessThan(3); // the closing step is a step like any other
  });
  it('is the size asked for, and refuses a gear that does not fit', () => {
    const b = boundsOf(draw('spirograph', { size: 100, gear: 5, ring: 100 }))!;
    expect(b.x1 - b.x0).toBeGreaterThan(98); expect(b.x1 - b.x0).toBeLessThanOrEqual(100.001);
    expect(() => draw('spirograph', { ring: 40, gear: 60 })).toThrow(/fewer teeth/);
  });
});

it('orbital weave is one line', () => { expect(draw('orbital-weave')).toHaveLength(1); });

it('moiré curtain: turning the sheets apart makes bands', () => {
  // the share of paper left bare in patches across the page: all alike when the sheets agree, uneven when they do not
  const unevenness = (offset: number) => {
    const paths = draw('moire-curtain', { offset, amplitude: 0, angle: 0 }), rows: number[] = [];
    for (let x = 40; x < 170; x += 2) {
      const ys = paths.flatMap((p) => { const [a, b] = [p.pts[0]!, p.pts[p.pts.length - 1]!]; const t = (x - a[0]) / (b[0] - a[0]); return t >= 0 && t <= 1 ? [a[1] + (b[1] - a[1]) * t] : []; }).filter((y) => y > 148 && y < 150.9).sort((a, b) => a - b);
      rows.push(Math.min(...ys.slice(1).map((y, i) => y - ys[i]!)));
    }
    return Math.max(...rows) - Math.min(...rows);
  };
  expect(unevenness(0)).toBeLessThan(0.01);
  expect(unevenness(3)).toBeGreaterThan(0.5);
});

it('flow field: lines keep their distance', () => {
  const paths = draw('flow-field', { spacing: 4 });
  expect(paths.length).toBeGreaterThan(20);
  const pts = paths.flatMap((p, k) => { const out: [number, number, number][] = []; const l = p.pts; for (let i = 1; i < l.length; i++) { const n = Math.ceil(near(l[i]!, l[i - 1]!) / 0.5); for (let j = 0; j < n; j++) out.push([l[i - 1]![0] + ((l[i]![0] - l[i - 1]![0]) * j) / n, l[i - 1]![1] + ((l[i]![1] - l[i - 1]![1]) * j) / n, k]); } return out; });
  let least = Infinity;
  for (let i = 0; i < pts.length; i += 3) for (const q of pts) if (q[2] !== pts[i]![2]) least = Math.min(least, Math.hypot(q[0] - pts[i]![0], q[1] - pts[i]![1]));
  expect(least).toBeGreaterThanOrEqual(2);
});

describe('truchet tiles', () => {
  it.each(['arcs', 'triangles'])('%s: lines run on from tile to tile', (style) => {
    const paths = draw('truchet', { style });
    const ends = paths.filter((p) => !p.closed).flatMap((p) => [p.pts[0]!, p.pts[p.pts.length - 1]!]);
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) expect(near(ends[i]!, ends[j]!)).toBeGreaterThan(0.01);
    expect(paths.length).toBeLessThan(style === 'arcs' ? 12 * 12 : 400);
  });
  it('several lines a tile meet at every shared edge', () => {
    const b = boundsOf(draw('truchet', { style: 'arcs', lines: 2, border: true }))!;
    expect(b.x1 - b.x0).toBeCloseTo(180, 6);
  });
});

it('circle packing: none touch, all inside', () => {
  for (const shape of ['rectangle', 'oval']) {
    const all = draw('circle-packing', { shape, gap: 0.5 }).map((p) => { const b = boundsOf([p])!; const c: XY = [p.pts.reduce((s, q) => s + q[0], 0) / p.pts.length, p.pts.reduce((s, q) => s + q[1], 0) / p.pts.length]; return { c, r: near(c, p.pts[0]!), b }; });
    expect(all.length).toBeGreaterThan(100);
    for (let i = 0; i < all.length; i++) {
      const a = all[i]!;
      expect(a.r).toBeGreaterThanOrEqual(0.999);
      for (let k = 0; k < 16; k++) { const q: XY = [a.c[0] + a.r * Math.cos(k), a.c[1] + a.r * Math.sin(k)]; expect(shape === 'oval' ? ((q[0] - 105) / 90) ** 2 + ((q[1] - 148.5) / 133.5) ** 2 : Math.max(Math.abs(q[0] - 105) / 90, Math.abs(q[1] - 148.5) / 133.5)).toBeLessThan(1.0001); }
      for (let j = i + 1; j < all.length; j++) if (near(a.c, all[j]!.c) < a.r + all[j]!.r + 0.499) throw new Error('circles touch');
    }
  }
});

describe('repeating', () => {
  it('3 by 4 gives 12 copies, evenly spaced and centred', () => {
    const out = change('linear', [square(100, 143.5, 10)], { cols: 3, rows: 4, dx: 20, dy: 30 });
    expect(out).toHaveLength(12);
    const b = boundsOf(out)!;
    expect([b.x0 + b.x1, b.y0 + b.y1, b.x1 - b.x0, b.y1 - b.y0]).toEqual([210, 297, 50, 100]);
  });
  it('copies of a shape with a hole are shapes of their own', () => {
    const out = change('linear', [square(0, 0, 10, { group: 0 }), square(2, 2, 3, { group: 0 })], { cols: 2, rows: 1 });
    expect(new Set(out.map((p) => p.group)).size).toBe(2);
  });
  it('radial copies stand 360 / count degrees apart', () => {
    const out = change('radial', [square(103, 146.5, 4)], { count: 8, radius: 40 });
    const angles = out.map((p) => { const b = p.pts.reduce((s, q) => [s[0] + q[0] / 4, s[1] + q[1] / 4] as XY, [0, 0] as XY); expect(near(b, C)).toBeCloseTo(40, 9); return (Math.atan2(b[1] - C[1], b[0] - C[0]) * 180) / Math.PI; });
    for (let i = 1; i < 8; i++) expect((((angles[i]! - angles[i - 1]!) % 360) + 360) % 360).toBeCloseTo(45, 9);
  });
  it.each([1, 2, 3, 5])('mirror with %i axes is symmetric about each', (axes) => {
    const out = change('mirror', sample(), { axes, angle: 20 });
    const pts = out.flatMap((p) => p.pts);
    for (let k = 0; k < axes; k++) {
      const a = (2 * (20 + (k * 180) / axes) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      for (const [x, y] of pts) { const dx = x - C[0], dy = y - C[1], q: XY = [C[0] + c * dx + s * dy, C[1] + s * dx - c * dy]; expect(Math.min(...pts.map((r) => near(q, r)))).toBeLessThan(0.002); }
    }
  });
  it('mirror joins a shape cut at the axis into one closed line', () => {
    const out = change('mirror', [square(95, 100, 20)], { axes: 1, angle: 90 });
    expect(out).toHaveLength(1); expect(out[0]!.closed).toBe(true); expect(totalLength(out)).toBeCloseTo(80, 6);
  });
});

describe('line modifier', () => {
  it('with no height changes nothing', () => { const s = sample(); for (const style of ['rough', 'sine', 'loops']) expect(change('line-modifier', s, { style, amplitude: 0 })).toBe(s); });
  it('keeps ends in place and closed lines closed', () => {
    for (const style of ['sine', 'triangle', 'loops', 'rough']) {
      const out = change('line-modifier', sample(), { style });
      expect(near(out[3]!.pts[0]!, [50, 200])).toBeLessThan(1e-6); expect(near(out[3]!.pts[out[3]!.pts.length - 1]!, [160, 210])).toBeLessThan(1e-6);
      const ring = drawn(out[0]!); expect(out[0]!.closed).toBe(true);
      expect(near(ring[ring.length - 1]!, ring[ring.length - 2]!)).toBeLessThan(4);
    }
  });
  it('dashes keep to their lengths, and parallel lines to their distance', () => {
    const out = change('line-modifier', [line([0, 0], [20, 0])], { style: 'dashes', dash: 4, gap: 2 });
    expect(out.map((p) => lengthOf(p.pts))).toEqual([4, 4, 4, 2].map((n) => expect.closeTo(n, 9)));
    const two = change('line-modifier', [square(0, 0, 10)], { style: 'parallel', count: 2, apart: 2 }).map((p) => boundsOf([p])!);
    expect(two.map((b) => b.x1 - b.x0).sort()).toEqual([12, 8].map((n) => expect.closeTo(n, 9)));
  });
});

describe('fill', () => {
  it('leaves outlines as they were, once each, and holes empty', () => {
    const s = sample(), out = change('fill', s, { spacing: 1, pen: 'red' });
    expect(out.slice(0, s.length)).toEqual(s);
    const made = out.slice(s.length);
    expect(made.length).toBeGreaterThan(20); expect(made.every((p) => p.pen === 'red')).toBe(true);
    for (const p of made) for (const t of [0.2, 0.5, 0.8]) { const [a, b] = [p.pts[0]!, p.pts[1]!]; const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; expect(x > 70.01 && x < 84.99 && y > 100.01 && y < 114.99).toBe(false); }
  });
  it('waves and dots stay inside', () => { for (const pattern of ['waves', 'dots']) { const b = boundsOf(change('fill', [square(50, 50, 30)], { pattern, outline: false }))!; expect(b.x0).toBeGreaterThan(49.5); expect(b.x1).toBeLessThan(80.5); } });
});

describe('warping', () => {
  it('a lens leaves everything outside it alone', () => {
    const far = [line([10, 10], [60, 10]), square(105, 148.5, 60)], out = change('lens', far, { radius: 30, strength: 80, twist: 40 });
    expect(out[0]).toBe(far[0]);
    for (const q of out[1]!.pts) if (near(q, C) > 30.001) expect(Math.min(Math.abs(q[0] - 105), Math.abs(q[0] - 165), Math.abs(q[1] - 148.5), Math.abs(q[1] - 208.5))).toBeLessThan(0.011);
    const s = sample(); expect(change('lens', s, { strength: 0, twist: 0 })).toBe(s);
  });
  it('polar wrap turns a level line into an arc', () => {
    const [arc] = change('polar-wrap', [line([20, 50], [120, 50])], { outer: 60, sweep: 180 });
    for (const q of arc!.pts) expect(near(q, C)).toBeCloseTo(60, 6);
    expect(lengthOf(arc!.pts)).toBeCloseTo(Math.PI * 60, 0);
    expect(change('polar-wrap', [line([20, 50], [120, 50])], { outer: 60 })[0]!.closed).toBe(true);
  });
});

describe('shatter', () => {
  it.each(['impact', 'voronoi', 'crystal', 'random'])('%s: pieces put back together make the whole', (pattern) => {
    const s = sample(), out = change('shatter', s, { pattern, gap: 0, scatter: 0, turn: 0, size: 0 });
    expect(totalLength(out)).toBeCloseTo(totalLength(s), 2);
    expect(out.length).toBeGreaterThan(s.length);
  });
  it('a gap parts the pieces, and nothing else is lost', () => {
    const s = sample(), some = totalLength(change('shatter', s, { gap: 0.8, scatter: 0, turn: 0, size: 0 }));
    expect(some).toBeLessThan(totalLength(s)); expect(some).toBeGreaterThan(totalLength(s) * 0.7);
  });
});

it('trimming to the page leaves nothing outside', () => {
  for (const t of TOOLS) { const out = clipToBox(run(t, { size: 400 }), { x0: 15, y0: 15, x1: 195, y1: 282 }), b = boundsOf(out); if (!b) continue; expect(b.x0 >= 15 && b.y0 >= 15 && b.x1 <= 195 && b.y1 <= 282, t.id).toBe(true); }
});
