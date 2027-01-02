import { arcPts, assertSize, circlePts, clipPaths, joinPaths, type Path, type XY } from '../../geo/paths';
import { region } from '../../geo/region';
import { areaOf, areaParams } from '../area';
import { choice, generator, marks, num, pen, toggle, type Ctx, type Mark } from '../contract';

interface Grid { width: number; height: number; style: string; cols: number; rows: number }
/** How many ways a tile can lie. */
const ways = (style: string) => (style === 'triangles' ? 3 : style === 'split' ? 4 : 2);
/** Where the tiles are, and the tile at a place. */
function grid(p: Grid, ctx: Pick<Ctx, 'box' | 'centre'>) {
  const b = areaOf(p, ctx as Ctx), w = b.x1 - b.x0, h = b.y1 - b.y0, cols = Math.round(p.cols);
  if (p.style === 'triangles') {
    const s = w / (cols + 0.5), high = (s * Math.sqrt(3)) / 2, rows = Math.max(1, Math.floor(h / high)), x0 = b.x0, y0 = ctx.centre[1] - (rows * high) / 2;
    return { s, high, x0, y0, rows, cols: cols * 2, at: ([x, y]: XY): XY | null => {
      const j = Math.floor((y - y0) / high), v = (y - y0) / high - j, u = (x - x0) / (s / 2), k = Math.floor(u), f = u - k;
      // between two neighbours the slanting side decides
      const i = (k + j) % 2 === 0 ? (f > 1 - v ? k : k - 1) : f > v ? k : k - 1;
      return j >= 0 && j < rows && i >= 0 && i < cols * 2 ? [i, j] : null;
    } };
  }
  const rows = Math.round(p.rows), s = Math.min(w / cols, h / rows), x0 = ctx.centre[0] - (cols * s) / 2, y0 = ctx.centre[1] - (rows * s) / 2;
  return { s, high: s, x0, y0, rows, cols, at: ([x, y]: XY): XY | null => { const i = Math.floor((x - x0) / s), j = Math.floor((y - y0) / s); return i >= 0 && i < cols && j >= 0 && j < rows ? [i, j] : null; } };
}
/** How each tile lies: by chance, or as it was set by hand. */
function lie(p: Grid, ctx: Ctx, fixed: Mark[]): { way: number; over: boolean }[] {
  const g = grid(p, ctx), rand = ctx.random(), set = new Map(fixed.map(([i, j, v]) => [`${i},${j}`, v % ways(p.style)]));
  return Array.from({ length: g.rows * g.cols }, (_, k) => {
    let way: number, over = false;
    if (p.style === 'triangles') way = Math.floor(rand() * 3);
    else { way = rand() < 0.5 ? 1 : 0; if (p.style === 'split') way += rand() < 0.5 ? 2 : 0; else if (p.style === 'arcs') over = rand() < 0.5; }
    return { way: set.get(`${k % g.cols},${Math.floor(k / g.cols)}`) ?? way, over };
  });
}

export const truchet = generator({
  id: 'truchet', version: 1, name: 'Truchet Tiles', category: 'Patterns', seeded: true,
  description: 'One simple tile, turned at random, whose lines meet to make long wandering paths.',
  keywords: 'tiles maze arcs smith labyrinth',
  params: {
    ...areaParams,
    style: choice('Tile', 'arcs', [['arcs', 'Arcs'], ['diagonals', 'Diagonals'], ['split', 'Striped halves'], ['triangles', 'Triangles']]),
    cols: num('Tiles across', 12, 1, 120), rows: num('Tiles down', 12, 1, 120, 1, undefined, { when: (p) => p.style !== 'triangles', hint: 'Fewer are drawn if they do not fit' }),
    lines: num('Lines in a tile', 1, 1, 9, 1, undefined, { when: (p) => p.style === 'arcs' || p.style === 'split' }),
    border: toggle('Border', false), pen: pen(),
    fixed: marks('Tiles set by hand', (p, ctx, at) => { const q = p as unknown as Grid & { fixed: Mark[] }, t = grid(q, ctx).at(at); return t && [t[0], t[1], (lie(q, ctx, q.fixed)[t[1] * grid(q, ctx).cols + t[0]]!.way + 1) % ways(q.style)]; }, { hint: 'They stay as they are whatever the seed' }),
  },
  thumb: { params: { cols: 8, rows: 8 } },
  run(p, ctx): Path[] {
    const g = grid(p, ctx), lines = Math.round(p.lines), cols = Math.round(p.cols), out: Path[] = [], lies = lie(p, ctx, p.fixed);
    const add = (pts: XY[]) => out.push({ pts, closed: false, pen: p.pen });

    if (p.style === 'triangles') {
      const { s, high, rows, y0 } = g;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols * 2; i++) {
        // rows of triangles, alternately pointing up and down, each row shifted by half a side
        const x = g.x0 + (i * s) / 2, up = (i + j) % 2 === 0, top = y0 + j * high, low = top + high;
        const t: XY[] = up ? [[x, low], [x + s, low], [x + s / 2, top]] : [[x, top], [x + s, top], [x + s / 2, low]];
        const k = lies[j * cols * 2 + i]!.way, a = t[k]!, c = t[(k + 1) % 3]!, d = t[(k + 2) % 3]!;
        const from = (q: XY, o: XY) => Math.atan2(q[1] - o[1], q[0] - o[0]);
        const turn = (x0: number, x1: number) => { let v = x1 - x0; while (v > Math.PI) v -= 2 * Math.PI; while (v < -Math.PI) v += 2 * Math.PI; return x0 + v; };
        const a0 = from(c, a), a1 = turn(a0, from(d, a));
        for (const r of [s / 3, (2 * s) / 3]) add(arcPts(a[0], a[1], r, a0, a1));
        // the far side's two ends are joined by a half circle bulging into the tile
        const m: XY = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2], e0 = from(c, m), mid = turn(e0, from(a, m));
        add(arcPts(m[0], m[1], s / 6, e0, e0 + 2 * (mid - e0)));
      }
    } else {
      const { s, rows, x0, y0 } = g;
      assertSize(cols * rows * lines * 24);
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const x = x0 + i * s, y = y0 + j * s, { way, over: swap } = lies[j * cols + i]!, flip = way % 2 === 1;
        if (p.style === 'diagonals') { add(flip ? [[x, y], [x + s, y + s]] : [[x + s, y], [x, y + s]]); continue; }
        if (p.style === 'split') {
          // stripes on one side of a diagonal, across it on the other
          const top = way >= 2;
          for (let k = 1; k <= lines; k++) {
            const t = (k * s) / (lines + 1);
            const along = flip ? t : s - t; // where the diagonal is at this distance
            add(top ? [[x + t, y], [x + t, y + along]] : [[x + t, y + along], [x + t, y + s]]);
            add(top === flip ? [[x, y + t], [x + along, y + t]] : [[x + along, y + t], [x + s, y + t]]);
          }
          continue;
        }
        // two corners' arcs; the first corner lies on top, and hides the other's arcs where they would cross
        const corners: [number, number, number][] = flip ? [[x, y, 0], [x + s, y + s, Math.PI]] : [[x + s, y, Math.PI / 2], [x, y + s, -Math.PI / 2]];
        if (swap) corners.reverse();
        const [over, under] = [corners[0]!, corners[1]!];
        const arcs = ([cx, cy, a]: [number, number, number]) => Array.from({ length: lines }, (_, k): Path => ({ pts: arcPts(cx, cy, ((k + 1) * s) / (lines + 1), a, a + Math.PI / 2), closed: false, pen: p.pen }));
        out.push(...arcs(over));
        const far = (lines * s) / (lines + 1);
        out.push(...(2 * far > s * Math.SQRT2 ? clipPaths(arcs(under), region([circlePts(over[0], over[1], far + s / (lines + 1) / 2)], false), 'out') : arcs(under)));
      }
      if (p.border) out.push({ pts: [[x0, y0], [x0 + cols * s, y0], [x0 + cols * s, y0 + rows * s], [x0, y0 + rows * s]], closed: true, pen: p.pen });
    }
    return joinPaths(out);
  },
});
