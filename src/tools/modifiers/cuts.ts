import { boundsOf, circlePts, drawn, multiply, transformPaths, translate, turnAbout, type Path, type XY } from '../../geo/paths';
import { crossCircle, crossLine, cutUp, throughPoints } from '../../geo/pieces';
import { locate, region } from '../../geo/region';
import { shapesOf } from '../../geo/field';
import { choice, deg, layer, mm, modifier, num, pen, point, points, toggle } from '../contract';

const byLine = (p: Record<string, unknown>) => !p.cutter;
/** Pieces keep the numbers of their shapes only when they are whole, so no shape is taken for another's hole. */
export const knife = modifier({
  id: 'knife', version: 1, name: 'Knife', category: 'Cut', seeded: false,
  description: 'Cuts the drawing along a line or round a shape, and moves, recolours or drops one side.', keywords: 'slice cut divide trim mask clip crop',
  params: {
    cutter: layer('Cut with', 'A line'), line: points('Cut', [[-90, 25], [0, -20], [90, 25]], { min: 2, line: true, when: byLine }), smooth: toggle('Smooth', true, { when: byLine }),
    keep: choice('Keep', 'both', [['both', 'Both sides'], ['a', 'One side'], ['b', 'The other side']], { hint: 'With a shape, one side is the inside' }),
    dx: mm('Move across', 0, -500, 500, 0.5, { when: (p) => p.keep !== 'b' }), dy: mm('Move up or down', -8, -500, 500, 0.5, { when: (p) => p.keep !== 'b' }), turn: deg('Turn', 0, -180, 180, 1, { when: (p) => p.keep !== 'b' }),
    repen: toggle('Another pen for that side', false, { when: (p) => p.keep !== 'b' }), pen: pen('Pen', 1, { when: (p) => p.keep !== 'b' && !!p.repen }), show: toggle('Draw the cut', false),
  },
  thumb: { params: { line: [[-60, 14], [0, -12], [60, 14]], dy: -12 } },
  guide: (p) => (p.cutter ? {} : { line: p.smooth ? throughPoints(p.line) : p.line }),
  run(paths, p, ctx): Path[] {
    const b = boundsOf(paths);
    if (!b) return [];
    const c = ctx.centre, chosen = ctx.layer(p.cutter), shapes = chosen ? shapesOf(chosen) : [];
    let edges: XY[][], side: (q: XY) => number | null, shown: Path[];
    if (shapes.length) {
      const zones = shapes.map((s) => region(s, true));
      edges = shapes.flatMap((s) => s.map((r) => [...r, r[0]!]));
      side = ([x, y]) => { const at = zones.map((z) => locate(z, x, y)); return at.includes('in') ? 0 : at.includes('on') ? null : 1; };
      shown = shapes.flatMap((s) => s.map((pts): Path => ({ pts, closed: true, pen: p.pen })));
    } else {
      const own = p.line.map(([x, y]): XY => [c[0] + x, c[1] + y]), open = chosen?.find((q) => q.pts.length > 1);
      const cut = open ? drawn(open) : p.smooth ? throughPoints(own) : own;
      // the line runs on past everything at both ends; the far way round on one side closes it into an area
      const mid: XY = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], far = 3 * Math.max(b.x1 - b.x0, b.y1 - b.y0, ...cut.map(([x, y]) => Math.hypot(x - mid[0], y - mid[1])), 10);
      const beyond = (from: XY, to: XY): XY => { const dx = to[0] - from[0], dy = to[1] - from[1], l = Math.hypot(dx, dy) || 1, fx = to[0] - mid[0], fy = to[1] - mid[1], ux = dx / l, uy = dy / l, k = fx * ux + fy * uy, t = -k + Math.sqrt(Math.max(0, k * k - fx * fx - fy * fy + far * far)); return [to[0] + ux * t, to[1] + uy * t]; };
      const e0 = beyond(cut[1]!, cut[0]!), e1 = beyond(cut[cut.length - 2]!, cut[cut.length - 1]!), long = [e0, ...cut, e1];
      const a1 = Math.atan2(e1[1] - mid[1], e1[0] - mid[0]);
      let sweep = Math.atan2(e0[1] - mid[1], e0[0] - mid[0]) - a1;
      while (sweep >= 0) sweep -= 2 * Math.PI;
      const round = Array.from({ length: 47 }, (_, i): XY => [mid[0] + far * 1.01 * Math.cos(a1 + (sweep * (i + 1)) / 48), mid[1] + far * 1.01 * Math.sin(a1 + (sweep * (i + 1)) / 48)]);
      const zone = region([[...long, ...round]], true);
      edges = [long]; side = ([x, y]) => { const at = locate(zone, x, y); return at === 'in' ? 0 : at === 'on' ? null : 1; };
      shown = [{ pts: cut, closed: false, pen: p.pen }];
    }
    const sides = cutUp(paths, { crossings: (a, q) => edges.flatMap((e) => crossLine(a, q, e)), piece: side }), one = sides.get(0) ?? [], other = sides.get(1) ?? [], m1 = boundsOf(one);
    const move = multiply(translate(p.dx, p.dy), turnAbout(m1 ? [(m1.x0 + m1.x1) / 2, (m1.y0 + m1.y1) / 2] : c, p.turn));
    const moved = p.keep === 'b' ? [] : transformPaths(one, move).map((q) => (p.repen ? { ...q, pen: p.pen } : q));
    return [...moved, ...(p.keep === 'a' ? [] : other), ...(p.show ? shown : [])];
  },
});

export const split = modifier({
  id: 'split', version: 1, name: 'Split', category: 'Cut', seeded: true,
  description: 'Cuts the drawing into strips or tiles and slides them apart.', keywords: 'grid strips rows columns checker glitch slice shift',
  params: {
    rows: num('Rows', 8, 1, 200), cols: num('Columns', 1, 1, 200), angle: deg('Angle', 0, -90, 90), jag: num('Jagged cuts', 0, 0, 100, 1, '%'),
    which: choice('Move', 'all', [['all', 'Every piece'], ['odd', 'Every other row'], ['oddcol', 'Every other column'], ['checker', 'A chequerboard'], ['some', 'Some, by chance']]),
    how: choice('Shift', 'alternate', [['alternate', 'Back and forth'], ['same', 'All one way'], ['step', 'Further each row'], ['wave', 'In a wave'], ['random', 'By chance']]),
    dx: mm('Shift across', 6, -500, 500, 0.5), dy: mm('Shift down', 0, -500, 500, 0.5), gap: mm('Gap', 0, 0, 100, 0.1), turn: deg('Turn each', 0, -180, 180), scale: num('Size of each', 100, 10, 200, 1, '%'),
  },
  thumb: { params: { rows: 7, dx: 6 }, on: 'spirograph' },
  run(paths, p, { random }): Path[] {
    const still = p.gap === 0 && p.turn === 0 && p.scale === 100 && ((p.dx === 0 && p.dy === 0));
    const found = boundsOf(paths);
    if (still || !found) return paths;
    const mid: XY = [(found.x0 + found.x1) / 2, (found.y0 + found.y1) / 2], flat = p.angle ? transformPaths(paths, turnAbout(mid, -p.angle)) : paths, b = boundsOf(flat)!;
    const rows = Math.round(p.rows), cols = Math.round(p.cols), w = (b.x1 - b.x0) / cols || 1, h = (b.y1 - b.y0) / rows || 1, rand = random();
    // a jagged cut zigzags across its strip but never reaches the next one
    const cut = (across: boolean, at: number, size: number, length: number, from: number): XY[] => {
      const n = p.jag ? Math.max(2, Math.round(length / Math.max(4, size / 2))) : 1;
      return Array.from({ length: n + 3 }, (_, i): XY => { const u = from + (length * (i - 1)) / n + (i === 0 ? -length : i === n + 2 ? length : 0), v = at + (p.jag / 100) * 0.42 * size * (rand() * 2 - 1); return across ? [u, v] : [v, u]; });
    };
    const across = Array.from({ length: rows - 1 }, (_, j) => cut(true, b.y0 + (j + 1) * h, h, b.x1 - b.x0, b.x0)), down = Array.from({ length: cols - 1 }, (_, i) => cut(false, b.x0 + (i + 1) * w, w, b.y1 - b.y0, b.y0));
    const level = (l: XY[], u: number, k: 0 | 1) => { let i = 1; while (i < l.length - 1 && l[i]![k] < u) i++; const s = l[i - 1]!, e = l[i]!, o = k ? 0 : 1; return s[o] + ((e[o] - s[o]) * (u - s[k])) / (e[k] - s[k] || 1); };
    const index = (q: number, size: number, from: number, n: number, line: (k: number) => number) => { let k = Math.max(0, Math.min(n - 1, Math.floor((q - from) / size))); while (k > 0 && q < line(k - 1)) k--; while (k < n - 1 && q > line(k)) k++; return k; };
    const cells = cutUp(flat, {
      crossings: ([ax, ay], [bx, by]) => {
        const near = (l: XY[][], u: number, v: number, from: number, size: number) => l.slice(Math.max(0, Math.floor((Math.min(u, v) - from) / size) - 1), Math.max(0, Math.ceil((Math.max(u, v) - from) / size) + 1));
        return [...near(across, ay, by, b.y0, h), ...near(down, ax, bx, b.x0, w)].flatMap((l) => crossLine([ax, ay], [bx, by], l));
      },
      piece: ([x, y]) => index(y, h, b.y0, rows, (k) => level(across[k]!, x, 0)) * cols + index(x, w, b.x0, cols, (k) => level(down[k]!, y, 1)),
    });
    const luck = Array.from({ length: rows * cols }, () => [rand(), rand() * 2 - 1, rand() * 2 - 1] as const), rowLuck = Array.from({ length: rows }, () => rand() * 2 - 1), out: Path[] = [];
    for (const [k, list] of [...cells].sort((a, c) => a[0] - c[0])) {
      const j = Math.floor(k / cols), i = k % cols, on = p.which === 'all' || (p.which === 'odd' ? j % 2 === 1 : p.which === 'oddcol' ? i % 2 === 1 : p.which === 'checker' ? (i + j) % 2 === 1 : luck[k]![0] < 0.5);
      const f = !on ? 0 : p.how === 'same' ? 1 : p.how === 'alternate' ? ((cols > 1 ? i + j : j) % 2 ? 1 : -1) : p.how === 'step' ? j - (rows - 1) / 2 : p.how === 'wave' ? Math.sin((2 * Math.PI * (j + 0.5)) / Math.max(4, rows / 2)) : cols > 1 ? luck[k]![1] : rowLuck[j]!;
      const at: XY = [b.x0 + (i + 0.5) * w, b.y0 + (j + 0.5) * h];
      out.push(...transformPaths(list, multiply(translate(f * p.dx + (i - (cols - 1) / 2) * p.gap, f * p.dy + (j - (rows - 1) / 2) * p.gap), turnAbout(at, on ? p.turn : 0, on ? p.scale / 100 : 1))));
    }
    return p.angle ? transformPaths(out, turnAbout(mid, p.angle)) : out;
  },
});

export const decoderWheel = modifier({
  id: 'decoder-wheel', version: 1, name: 'Decoder Wheel', category: 'Cut', seeded: true,
  description: 'Slices the drawing into rings and turns each one.', keywords: 'rings rotate circles cipher dial scramble',
  params: {
    rings: num('Rings', 8, 1, 200), radius: mm('Radius', 75, 1, 1000, 0.5, { hint: 'What lies outside stays as it is' }), how: choice('Turn', 'step', [['step', 'Each a little further'], ['alternate', 'Back and forth'], ['random', 'By chance']]), angle: deg('Angle', 12, -180, 180, 0.5), edges: toggle('Draw the cuts', false), centre: point('Centre'),
  },
  thumb: { params: { rings: 6, radius: 55, angle: 15 }, on: 'truchet', onParams: { cols: 10, rows: 10 } },
  guide: (p) => ({ circle: { at: p.centre, r: p.radius } }),
  run(paths, p, { centre, random }): Path[] {
    const c: XY = [centre[0] + p.centre[0], centre[1] + p.centre[1]], n = Math.round(p.rings), w = p.radius / n, rand = random();
    const turns = Array.from({ length: n }, (_, k) => (p.how === 'step' ? (n - 1 - k) * p.angle : p.how === 'alternate' ? (k % 2 ? 1 : -1) * p.angle : (rand() * 2 - 1) * p.angle));
    const pen = paths[0]?.pen ?? '', cuts = p.edges ? Array.from({ length: n }, (_, k): Path => ({ pts: circlePts(c[0], c[1], (k + 1) * w), closed: true, pen })) : [];
    if (p.angle === 0) return p.edges ? [...paths, ...cuts] : paths;
    const rings = cutUp(paths, {
      crossings: (a, b) => {
        const ra = Math.hypot(a[0] - c[0], a[1] - c[1]), rb = Math.hypot(b[0] - c[0], b[1] - c[1]), lo = Math.max(1, Math.floor(Math.max(0, Math.min(ra, rb) - Math.hypot(a[0] - b[0], a[1] - b[1])) / w)), hi = Math.min(n, Math.ceil(Math.max(ra, rb) / w)), out: number[] = [];
        for (let k = lo; k <= hi; k++) out.push(...crossCircle(a, b, c, k * w));
        return out;
      },
      piece: (q) => Math.min(n, Math.floor(Math.hypot(q[0] - c[0], q[1] - c[1]) / w)),
    });
    return [...[...rings].sort((a, b) => a[0] - b[0]).flatMap(([k, list]) => (k >= n ? list : transformPaths(list, turnAbout(c, turns[k]!)))), ...cuts];
  },
});
