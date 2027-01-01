import { boundsOfShapes, distanceField, gridStep, outlinesAt, shapesOf } from '../../geo/field';
import { assertSize, drawn, lengthOf, ToolError, type Path, type XY } from '../../geo/paths';
import { resample } from '../../geo/pieces';
import { choice, mm, modifier, num, pen, toggle } from '../contract';

/** The same points, starting where they lie closest to another line's: two closed lines then blend without a twist. */
function lineUp(from: XY[], to: XY[]): XY[] {
  const n = from.length, step = Math.max(1, Math.floor(n / 60));
  let best = to, least = Infinity;
  const look = (list: XY[], k: number) => { let d = 0; for (let i = 0; i < n; i += step) { const a = from[i]!, b = list[(i + k) % n]!; d += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; if (d >= least) return; } least = d; best = [...list.slice(k), ...list.slice(0, k)]; };
  // compared as if they lay on top of each other, so distance apart does not matter
  const mid = (l: XY[]): XY => [l.reduce((s, p) => s + p[0], 0) / n, l.reduce((s, p) => s + p[1], 0) / n], [fx, fy] = mid(from), [tx, ty] = mid(to), there = to.map(([x, y]): XY => [x - tx + fx, y - ty + fy]), back = [...there].reverse();
  for (const list of [there, back]) for (let k = 0; k < n; k++) look(list, k);
  return best.map(([x, y]): XY => [x + tx - fx, y + ty - fy]);
}

export const blend = modifier({
  id: 'blend', version: 1, name: 'Blend', category: 'Combine', seeded: false,
  description: 'Fills the space between lines with steps from each one to the next.', keywords: 'morph interpolate tween between steps',
  params: {
    steps: num('Steps between', 10, 0, 400), ease: choice('Spread', 'even', [['even', 'Even'], ['in', 'Close at the start'], ['out', 'Close at the end'], ['both', 'Close at both ends']]),
    detail: num('Points in each', 160, 4, 2000, 1), loop: toggle('Join the last to the first', false), keep: toggle('Keep the lines themselves', true),
  },
  thumb: { params: { steps: 3 }, on: 'circle-packing', onParams: { min: 10, max: 22, tries: 10 } },
  run(paths, p): Path[] {
    const src = paths.filter((q) => lengthOf(drawn(q)) > 0), n = Math.round(p.steps), detail = Math.round(p.detail), out: Path[] = [], pairs = src.length < 2 ? 0 : p.loop && src.length > 2 ? src.length : src.length - 1;
    assertSize(pairs * n * detail);
    const ease = (t: number) => (p.ease === 'in' ? t * t : p.ease === 'out' ? 1 - (1 - t) ** 2 : p.ease === 'both' ? t * t * (3 - 2 * t) : t);
    src.forEach((a, i) => {
      if (p.keep) out.push(a);
      if (i >= pairs || !n) return;
      const b = src[(i + 1) % src.length]!, closed = a.closed && b.closed, one = resample({ ...a, closed: closed && a.closed }, detail);
      let two = resample({ ...b, closed: closed && b.closed }, detail);
      if (closed) two = lineUp(one, two);
      else { const d = (l: XY[]) => Math.hypot(l[0]![0] - one[0]![0], l[0]![1] - one[0]![1]) + Math.hypot(l[detail - 1]![0] - one[detail - 1]![0], l[detail - 1]![1] - one[detail - 1]![1]), turned = [...two].reverse(); if (d(turned) < d(two)) two = turned; }
      for (let k = 1; k <= n; k++) { const t = ease(k / (n + 1)); out.push({ pts: one.map(([x, y], j): XY => [x + (two[j]![0] - x) * t, y + (two[j]![1] - y) * t]), closed, pen: t < 0.5 ? a.pen : b.pen }); }
    });
    return out;
  },
});

export const stitch = modifier({
  id: 'stitch', version: 1, name: 'Stitch', category: 'Combine', seeded: false,
  description: 'Runs straight threads between two lines, like string art. A single line is threaded to itself.', keywords: 'string art thread envelope nail cardioid',
  params: {
    count: num('Threads', 60, 1, 3000), times: num('Far end speed', 1, 0.1, 60, 0.1, '×', { hint: 'A single line threads to itself, one round ahead: 1 on a circle makes a heart, 2 a kidney' }), skip: num('Start further on', 0, 0, 100, 0.5, '%'), reverse: toggle('Run the other way', false),
    zigzag: toggle('In one stroke', false, { hint: 'Back and forth without lifting the pen' }), keep: toggle('Keep the lines themselves', true), pen: pen('Thread pen', 0),
  },
  thumb: { params: { count: 110 }, onParams: { size: 115 } },
  run(paths, p): Path[] {
    const src = paths.filter((q) => lengthOf(drawn(q)) > 0), n = Math.round(p.count), made: Path[] = [];
    if (!src.length) return paths;
    const pairs: [Path, Path][] = src.length === 1 ? [[src[0]!, src[0]!]] : src.slice(1).map((q, i) => [src[i]!, q]), fine = Math.min(4000, Math.max(200, n * 4));
    assertSize(pairs.length * (fine + n * 2));
    // threading a line to itself at the same speed would join every place to itself
    const times = src.length === 1 ? p.times + 1 : p.times;
    for (const [a, b] of pairs) {
      const on = (q: Path) => { const line = drawn(q), at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1])); const total = at[at.length - 1]!;
        return (t: number): XY => { const s = Math.max(0, Math.min(1, t)) * total; let lo = 1, hi = line.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (at[m]! < s) lo = m + 1; else hi = m; } const u = line[lo - 1]!, v = line[lo]!, f = at[lo]! > at[lo - 1]! ? (s - at[lo - 1]!) / (at[lo]! - at[lo - 1]!) : 0; return [u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f]; }; };
      const A = on(a), B = on(b), whole = a.closed ? n : Math.max(1, n - 1), stroke: XY[] = [];
      for (let k = 0; k < n; k++) {
        const t = k / whole, raw = (p.reverse ? 1 - t : t) * times + p.skip / 100, u = raw > 1 && !(raw === times && times === 1) ? raw % 1 : raw, s = A(t), e = B(u);
        if (p.zigzag) stroke.push(...(k % 2 ? [e, s] : [s, e])); else if (Math.hypot(s[0] - e[0], s[1] - e[1]) > 1e-6) made.push({ pts: [s, e], closed: false, pen: p.pen });
      }
      if (stroke.length > 1) made.push({ pts: stroke, closed: false, pen: p.pen });
    }
    return p.keep ? [...paths, ...made] : made;
  },
});

export const softMerge = modifier({
  id: 'soft-merge', version: 1, name: 'Soft Merge', category: 'Combine', seeded: false,
  description: 'Melts nearby shapes into one rounded outline, with rings round it if you like.', keywords: 'union join blob metaball outline offset contour',
  params: {
    distance: mm('Merge within', 6, 0, 100, 0.5, { hint: 'Shapes closer than this become one' }), radius: mm('Round the corners', 1, 0, 50, 0.1), grow: mm('Grow', 0, -50, 100, 0.5),
    rings: num('Rings', 0, 0, 100), spacing: mm('Ring spacing', 2, 0.2, 50, 0.1, { when: (p) => p.rings !== 0 }), inward: toggle('Rings inside', false, { when: (p) => p.rings !== 0 }), keep: toggle('Keep the shapes', false),
  },
  thumb: { params: { distance: 7, rings: 2, spacing: 3 }, on: 'circle-packing', onParams: { min: 6, max: 14, tries: 3, width: 75, height: 75, gap: 4 } },
  run(paths, p): Path[] {
    const shapes = shapesOf(paths), pen = paths.find((q) => q.closed)?.pen ?? '', n = Math.round(p.rings);
    if (!shapes.length) throw new ToolError('This needs closed shapes to merge.');
    const pad = Math.max(0, p.distance, p.grow + (p.inward ? 0 : n * p.spacing)) + 2 * p.radius + 3, b = boundsOfShapes(shapes, pad), step = gridStep(b, 0.25, 90_000);
    // first the plain outline of everything together; no two of its shapes overlap
    let now = outlinesAt(...at0(shapes)), out: Path[] = [];
    function at0(s: XY[][][]): [ReturnType<typeof distanceField>, Float64Array, number] { const f = distanceField(s, b, step); return [f, f.d, 0]; }
    if (p.distance > 0 && now.length > 1) {
      const f = distanceField(now, b, step), k = 2 * p.distance, d = new Float64Array(f.d.length).fill(Infinity), e = new Float64Array(f.d.length).fill(Infinity);
      // the two nearest shapes at every place, looked for only where they can matter
      now.forEach((s) => {
        const q = boundsOfShapes([s], k + step), i0 = Math.max(0, Math.floor((q.x0 - b.x0) / step)), j0 = Math.max(0, Math.floor((q.y0 - b.y0) / step));
        const g = distanceField([s], { x0: b.x0 + i0 * step, y0: b.y0 + j0 * step, x1: Math.min(b.x1, q.x1), y1: Math.min(b.y1, q.y1) }, step);
        for (let j = 0; j < g.h && j0 + j < f.h; j++) for (let i = 0; i < g.w && i0 + i < f.w; i++) { const v = g.d[j * g.w + i]!, to = (j0 + j) * f.w + i0 + i; if (v < d[to]!) { e[to] = d[to]!; d[to] = v; } else if (v < e[to]!) e[to] = v; }
      });
      // a smooth minimum: halfway between two shapes it falls below 0 just when they are closer than the distance
      const soft = Float64Array.from(f.d, (own, i) => { const lo = Number.isFinite(d[i]!) ? d[i]! : own, hi = e[i]!; if (!Number.isFinite(hi)) return lo; const h = Math.max(k - (hi - lo), 0) / k; return lo - (h * h * k) / 4; });
      now = outlinesAt(f, soft, 0);
    }
    const shift = (by: number) => { if (!by || !now.length) return; const f = distanceField(now, b, step); now = outlinesAt(f, f.d, by); };
    if (p.radius > 0) { shift(p.radius); shift(-2 * p.radius); shift(p.radius); }
    shift(p.grow);
    let group = 0;
    const add = (list: XY[][][]) => { for (const s of list) { for (const pts of s) out.push({ pts, closed: true, pen, group }); group++; } };
    add(now);
    if (n && now.length) { const f = distanceField(now, b, step); for (let k = 1; k <= n; k++) { const more = outlinesAt(f, f.d, (p.inward ? -k : k) * p.spacing); if (!more.length) break; add(more); } }
    if (p.keep) out = [...paths.map((q) => (q.group === undefined ? q : { ...q, group: q.group + group })), ...out];
    return out;
  },
});
