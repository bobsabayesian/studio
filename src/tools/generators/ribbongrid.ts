import { arcPts, assertSize, clipPaths, drawn, subdivide, ToolError, type Path, type XY } from '../../geo/paths';
import { region } from '../../geo/region';
import { simplifyXY } from '../../geo/simplify';
import { areaOf, areaParams } from '../area';
import { choice, generator, layer, mm, num, pen, points, toggle } from '../contract';

const same = (a: XY, b: XY) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
/** A line moved onto the grid, going only across and down. Steps that go straight back on themselves are dropped. */
export function onGrid(line: XY[], g: number, closed = false): XY[] {
  const at = line.map(([x, y]): XY => [Math.round(x / g) * g, Math.round(y / g) * g]), way: XY[] = [];
  for (const q of closed ? [...at, at[0]!] : at) {
    const last = way[way.length - 1];
    if (last && last[0] !== q[0] && last[1] !== q[1]) way.push([q[0], last[1]]);
    if (!last || !same(way[way.length - 1]!, q)) way.push(q);
  }
  let out = closed ? way.slice(0, -1) : way, n = -1;
  const inLine = (a: XY, b: XY, c: XY) => (a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1]);
  while (n !== out.length) { n = out.length; for (let i = 0; i < out.length && out.length > 2; i++) { if (!closed && (i === 0 || i === out.length - 1)) continue; const a = out[(i + out.length - 1) % out.length]!, c = out[(i + 1) % out.length]!; if (inLine(a, out[i]!, c) || same(a, c)) { out = out.filter((q, k) => k !== i && !(k === (i + 1) % out.length && same(a, c))); i = -1; } } }
  return out;
}
/** A line beside a right-angled one, `o` to its side, with its corners rounded about the same centres. */
function track(c: XY[], closed: boolean, o: number, radius: number): XY[] {
  const n = c.length, dir = (i: number): XY => { const a = c[i]!, b = c[(i + 1) % n]!; return [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])]; }, long = (i: number) => { const a = c[i]!, b = c[(i + 1) % n]!; return Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]); };
  return c.flatMap((q, i): XY[] => {
    const first = !closed && i === 0, last = !closed && i === n - 1, d = first ? dir(0) : dir((i + n - 1) % n), e = last ? d : dir(i);
    if (first || last) return [[q[0] - e[1] * o, q[1] + e[0] * o]];
    const turn = d[0] * e[1] - d[1] * e[0], corner: XY = [q[0] - (d[1] + e[1]) * o, q[1] + (d[0] + e[0]) * o];
    if (!turn) return [[q[0] - d[1] * o, q[1] + d[0] * o], [q[0] - e[1] * o, q[1] + e[0] * o]];
    const r = Math.min(radius, long((i + n - 1) % n) / 2, long(i) / 2) - turn * o;
    if (radius <= 0 || r <= 1e-6) return [corner];
    const x = corner[0] - d[0] * r - d[1] * turn * r, y = corner[1] - d[1] * r + d[0] * turn * r, a0 = Math.atan2(corner[1] - d[1] * r - y, corner[0] - d[0] * r - x);
    return arcPts(x, y, r, a0, a0 + (turn * Math.PI) / 2);
  });
}
/** The outline round a right-angled line, `o` to each side, with its ends square or round. */
function around(c: XY[], o: number, radius: number, round: boolean): XY[] {
  const end = (q: XY, from: XY): XY[] => { const d: XY = [Math.sign(q[0] - from[0]), Math.sign(q[1] - from[1])], a = Math.atan2(d[0], -d[1]); return round ? arcPts(q[0], q[1], o, a, a - Math.PI).slice(1, -1) : [[q[0] - d[1] * o + d[0] * o, q[1] + d[0] * o + d[1] * o], [q[0] + d[1] * o + d[0] * o, q[1] - d[0] * o + d[1] * o]]; };
  const one = track(c, false, o, radius), two = track(c, false, -o, radius), n = c.length, trim = (t: XY[]) => (round ? t : t.slice(1, -1));
  return [...trim(one), ...end(c[n - 1]!, c[n - 2]!), ...trim(two.reverse()), ...end(c[0]!, c[1]!)];
}

export const ribbonGrid = generator({
  id: 'ribbon-grid', version: 1, name: 'Ribbon Grid', category: 'Patterns', seeded: true,
  description: 'Paths that turn only at right angles on a grid, each drawn as a band of parallel lines.', keywords: 'circuit maze pipes metro tracks orthogonal bands',
  params: {
    ...areaParams,
    from: choice('Paths', 'random', [['random', 'By chance'], ['points', 'One, through points'], ['layer', 'From another layer']]), line: points('Path', [[-60, -60], [20, -60], [20, 20], [-30, 20], [-30, 70], [60, 70]], { min: 2, line: true, when: (p) => p.from === 'points', hint: 'Its points are moved onto the grid' }), source: layer('Layer', 'None', { when: (p) => p.from === 'layer', hint: 'Draw paths by hand in a Drawing layer, and hide it' }),
    grid: mm('Grid', 5, 0.5, 100, 0.5), count: num('How many', 30, 1, 300, 1, undefined, { when: (p) => p.from === 'random', hint: 'Fewer when the page is full' }), length: num('Longest', 30, 2, 400, 1, undefined, { when: (p) => p.from === 'random', hint: 'In steps' }), straight: num('Keep straight', 70, 0, 100, 1, '%', { when: (p) => p.from === 'random' }),
    tracks: num('Parallel lines', 3, 1, 30), gap: mm('Between them', 1.5, 0.1, 30, 0.05, { when: (p) => p.tracks !== 1 }), radius: mm('Round corners', 3, 0, 100, 0.25), caps: choice('Ends', 'round', [['open', 'Open'], ['square', 'Square'], ['round', 'Round']]),
    over: toggle('Later paths cover earlier ones', true, { when: (p) => p.from === 'layer' }), pen: pen(),
  },
  thumb: { params: { count: 9, length: 12, grid: 10, gap: 3, radius: 5 } },
  run(p, ctx): Path[] {
    // counted from the page's corner, as the editor's own grid is
    const g = p.grid, tracks = Math.round(p.tracks), half = ((tracks - 1) / 2) * p.gap, b = areaOf(p, ctx), rand = ctx.random(), lines: { c: XY[]; closed: boolean }[] = [];
    if (p.from === 'points') lines.push({ c: onGrid(p.line.map(([x, y]) => [ctx.centre[0] + x, ctx.centre[1] + y]), g), closed: false });
    else if (p.from === 'layer') {
      const got = ctx.layer(p.source);
      if (!got) throw new ToolError('Choose the layer whose lines the ribbons follow.');
      for (const q of got) lines.push({ c: onGrid(subdivide(simplifyXY(q.closed ? drawn(q) : q.pts, 0.02), g).slice(0, q.closed ? -1 : undefined), g, q.closed), closed: q.closed });
    } else {
      // on a coarser grid, wide enough that neighbours do not touch
      const step = g * Math.max(1, Math.ceil((2 * half + Math.max(p.gap, 0.5)) / g - 1e-9)), x0 = Math.ceil((b.x0 + half) / g - 1e-9) * g, y0 = Math.ceil((b.y0 + half) / g - 1e-9) * g, nx = Math.floor((b.x1 - half - x0) / step + 1e-9) + 1, ny = Math.floor((b.y1 - half - y0) / step + 1e-9) + 1;
      if (nx < 2 || ny < 2) throw new ToolError('The ribbons are too wide for this area. Use fewer lines or a larger area.');
      assertSize(nx * ny);
      const used = new Uint8Array(nx * ny), free = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && !used[j * nx + i], ways: XY[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      for (let tries = 0; tries < p.count * 12 && lines.length < p.count; tries++) {
        let i = Math.floor(rand() * nx), j = Math.floor(rand() * ny), d = Math.floor(rand() * 4);
        const most = 2 + Math.floor(rand() * (p.length - 1)), cells: XY[] = [];
        if (!free(i, j)) continue;
        cells.push([i, j]); used[j * nx + i] = 1;
        while (cells.length <= most) {
          const side = rand() < 0.5 ? 1 : 3, order = rand() * 100 < p.straight ? [d, (d + side) % 4, (d + 4 - side) % 4] : [(d + side) % 4, (d + 4 - side) % 4, d], go = order.find((w) => free(i + ways[w]![0], j + ways[w]![1]));
          if (go === undefined) break;
          d = go; i += ways[d]![0]; j += ways[d]![1]; cells.push([i, j]); used[j * nx + i] = 1;
        }
        if (cells.length < 2) { used[j * nx + i] = 0; continue; }
        lines.push({ c: onGrid(cells.map(([x, y]) => [x0 + x * step, y0 + y * step]), g), closed: false });
      }
    }
    const offsets = Array.from({ length: tracks }, (_, i) => half - i * p.gap), list = lines.filter((l) => l.c.length > (l.closed ? 3 : 1));
    const bands = list.map(({ c, closed }): Path[] => {
      const open = (o: number): Path => ({ pts: track(c, closed, o, p.radius), closed, pen: p.pen });
      if (closed || p.caps === 'open' || tracks === 1) return offsets.map(open);
      // the outer lines are joined round the ends in pairs, one inside the other
      return offsets.flatMap((o): Path[] => (o > 1e-9 ? [{ pts: around(c, o, p.radius, p.caps === 'round'), closed: true, pen: p.pen }] : o > -1e-9 ? [open(0)] : []));
    });
    if (p.from !== 'layer' || !p.over) return bands.flat();
    const cover = list.map(({ c, closed }) => { const o = half + Math.max(p.gap, 0.3) / 2; return closed ? region([track(c, true, o, p.radius), track(c, true, -o, p.radius)], true) : region([around(c, o, p.radius, p.caps === 'round')], false); });
    assertSize(list.length * list.length * 40);
    return bands.flatMap((band, i) => cover.slice(i + 1).reduce((q, r) => clipPaths(q, r, 'out'), band)).filter((q) => drawn(q).length > 1);
  },
});
