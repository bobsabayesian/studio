import { assertSize, boundsOf, clipPath, transformPaths, multiply, translate, turnAbout, type Bounds, type Path, type XY } from '../../geo/paths';
import { region } from '../../geo/region';
import { choice, deg, mm, modifier, num, pen, point, toggle } from '../contract';

type Rand = () => number;
const area = (q: XY[]) => q.reduce((n, [x, y], i) => { const [u, v] = q[(i + 1) % q.length]!; return n + (x * v - u * y) / 2; }, 0);
const centroid = (q: XY[]): XY => { const n = q.length; return [q.reduce((s, v) => s + v[0], 0) / n, q.reduce((s, v) => s + v[1], 0) / n]; };

/** The part of a convex polygon on the side of a line where n·p <= d. */
function halfPlane(poly: XY[], nx: number, ny: number, d: number): XY[] {
  const out: XY[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]!, da = a[0] * nx + a[1] * ny - d, db = b[0] * nx + b[1] * ny - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  });
  return out.length >= 3 ? out : [];
}
const rect = (b: Bounds): XY[] => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];

function voronoi(b: Bounds, n: number, vary: number, r: Rand): XY[][] {
  // sites on a jittered grid: even cells with no variation, wild ones with a lot
  const w = b.x1 - b.x0, h = b.y1 - b.y0, cols = Math.max(1, Math.round(Math.sqrt((n * w) / h))), rows = Math.max(1, Math.round(n / cols));
  const sites: XY[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) sites.push([b.x0 + ((i + 0.5 + (j % 2 ? 0.2 : -0.2) + (r() - 0.5) * 1.6 * vary) * w) / cols, b.y0 + ((j + 0.5 + (r() - 0.5) * 1.6 * vary) * h) / rows]);
  return sites.map((s, i) => sites.reduce((cell, t, j) => (i === j || !cell.length ? cell : halfPlane(cell, t[0] - s[0], t[1] - s[1], (t[0] ** 2 + t[1] ** 2 - s[0] ** 2 - s[1] ** 2) / 2)), rect(b)));
}
function impact(b: Bounds, at: XY, n: number, rings: number, vary: number, r: Rand): XY[][] {
  const spokes = Math.max(3, Math.round(n / rings)), far = 1.6 * Math.max(...rect(b).map(([x, y]) => Math.hypot(x - at[0], y - at[1])), 1);
  const angles = Array.from({ length: spokes }, (_, i) => ((i + (r() - 0.5) * 0.9 * vary) / spokes) * 2 * Math.PI);
  // rings are closer together near the hit; the last lies outside everything
  const v = Array.from({ length: rings }, (_, j) => angles.map((a): XY => { const q = j === rings - 1 ? far * 2 : far * 0.62 * ((j + 1) / rings) ** 1.5 * (1 + (r() - 0.5) * 0.5 * vary); return [at[0] + q * Math.cos(a), at[1] + q * Math.sin(a)]; }));
  const out: XY[][] = [];
  for (let i = 0; i < spokes; i++) {
    const k = (i + 1) % spokes;
    out.push([at, v[0]![i]!, v[0]![k]!]);
    for (let j = 1; j < rings; j++) out.push([v[j - 1]![i]!, v[j]![i]!, v[j]![k]!, v[j - 1]![k]!]);
  }
  return out;
}
/** Break the largest piece in two, again and again; `facets` keeps the breaks to a few directions, like a crystal. */
function splits(b: Bounds, n: number, vary: number, facets: boolean, r: Rand): XY[][] {
  const pieces = [rect(b)], tilt = r() * Math.PI;
  while (pieces.length < n) {
    let k = 0;
    pieces.forEach((q, i) => { if (Math.abs(area(q)) > Math.abs(area(pieces[k]!))) k = i; });
    const q = pieces[k]!, [cx, cy] = centroid(q), a = facets ? tilt + (Math.floor(r() * 3) * Math.PI) / 3 : r() * Math.PI, off = (r() - 0.5) * 0.6 * vary * Math.sqrt(Math.abs(area(q)));
    const nx = Math.cos(a), ny = Math.sin(a), d = cx * nx + cy * ny + off, one = halfPlane(q, nx, ny, d), two = halfPlane(q, -nx, -ny, -d);
    if (!one.length || !two.length) break;
    pieces.splice(k, 1, one, two);
  }
  return pieces;
}
/** The piece with `d` taken off all round; empty when nothing would be left. */
function inset(poly: XY[], d: number): XY[] {
  if (d <= 0) return poly;
  const s = Math.sign(area(poly)) || 1, n = poly.length;
  const edges = poly.map((a, i) => { const b = poly[(i + 1) % n]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (s * -(b[1] - a[1])) / l, ny = (s * (b[0] - a[0])) / l; return { nx, ny, c: a[0] * nx + a[1] * ny + d }; });
  const out = edges.map((e, i): XY => { const p = edges[(i + n - 1) % n]!, det = p.nx * e.ny - p.ny * e.nx; return Math.abs(det) < 1e-9 ? [poly[i]![0] + e.nx * d, poly[i]![1] + e.ny * d] : [(p.c * e.ny - e.c * p.ny) / det, (p.nx * e.c - e.nx * p.c) / det]; });
  // turned inside out, or an edge running backwards: the piece was thinner than the gap
  const back = out.some((a, i) => { const b = out[(i + 1) % n]!, p = poly[i]!, q = poly[(i + 1) % n]!; return (b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]) < 0; });
  return back || Math.sign(area(out)) !== s ? [] : out;
}

export const shatter = modifier({
  id: 'shatter', version: 1, name: 'Shatter', category: 'Cut', seeded: true,
  description: 'Breaks the drawing into fragments and lets them drift apart.', keywords: 'glass break voronoi crack pieces explode',
  params: {
    pattern: choice('Breaks like', 'impact', [['impact', 'Struck glass'], ['voronoi', 'Cells'], ['crystal', 'Crystal'], ['random', 'Random cuts']]),
    pieces: num('Pieces', 36, 2, 600), rings: num('Rings', 5, 1, 30, 1, undefined, { when: (p) => p.pattern === 'impact' }),
    vary: num('Variation', 55, 0, 100, 1, '%'), gap: mm('Gap', 0.8, 0, 30, 0.1), scatter: mm('Scatter', 4, 0, 300, 0.5),
    turn: deg('Turn', 7, 0, 180), size: num('Vary the size', 5, 0, 80, 1, '%'),
    guide: toggle('Draw the breaks', false), guidePen: pen('Break pen', 1, { when: (p) => !!p.guide }), at: point('Point of impact'),
  },
  thumb: { on: 'truchet', onParams: { cols: 10, rows: 10 } },
  run(paths, p, { centre, random }): Path[] {
    const found = boundsOf(paths);
    if (!found) return [];
    const b = { x0: found.x0 - 1, y0: found.y0 - 1, x1: found.x1 + 1, y1: found.y1 + 1 }; // no break runs along the drawing's own edge
    const at: XY = [centre[0] + p.at[0], centre[1] + p.at[1]], vary = p.vary / 100, n = Math.round(p.pieces), r = random();
    const cells = p.pattern === 'impact' ? impact(b, at, n, Math.max(1, Math.min(Math.round(p.rings), Math.floor(n / 3) || 1)), vary, r) : p.pattern === 'voronoi' ? voronoi(b, n, vary, r) : splits(b, n, vary, p.pattern === 'crystal', r);
    const move = random(1), out: Path[] = [];
    let points = 0;
    cells.forEach((cell) => {
      const go = move(), spin = move() * 2 - 1, grow = move() * 2 - 1;
      const shape = cell.length ? inset(cell, p.gap / 2) : [];
      if (!shape.length) return;
      const c = centroid(shape), away: XY = [c[0] - at[0], c[1] - at[1]], l = Math.hypot(...away) || 1, d = p.scatter * (1 - vary * go);
      const m = multiply(translate((away[0] / l) * d, (away[1] / l) * d), turnAbout(c, spin * p.turn, 1 + (grow * p.size) / 100));
      const zone = region([shape], false);
      const mine = paths.flatMap((q) => clipPath(q, zone));
      if (p.guide) mine.push(...clipPath({ pts: shape, closed: true, pen: p.guidePen }, region([rect(b)], false)));
      points += mine.reduce((k, q) => k + q.pts.length, 0);
      assertSize(points);
      out.push(...transformPaths(mine, m));
    });
    return out;
  },
});
