import { hatch } from '../../geo/hatch';
import { swirl } from '../../geo/noise';
import { packCircles } from '../../geo/pack';
import { arcPts, assertSize, boundsOf, circlePts, clipPaths, copies, countPoints, joinPaths, multiply, ToolError, translate, turnAbout, type Matrix, type Path, type XY } from '../../geo/paths';
import { middle, rect, sharedEdges, shrink, voronoiCells } from '../../geo/polygon';
import { region } from '../../geo/region';
import { simplifyXY } from '../../geo/simplify';
import { areaOf, areaParams } from '../area';
import { choice, deg, generator, layer, mm, num, pen, point, points, text, toggle, type Ctx } from '../contract';

const EASES = { steady: (t: number) => t, slow: (t: number) => t * t, quick: (t: number) => 1 - (1 - t) ** 2, both: (t: number) => t * t * (3 - 2 * t) };
export const patternMaker = generator({
  id: 'pattern-maker', version: 1, name: 'Pattern Maker', category: 'Patterns', seeded: true,
  description: 'One shape repeated, with every copy a little further along, turned or smaller.', keywords: 'repeat copies step spiral tunnel geometric op art',
  params: {
    source: layer('Repeat', 'A simple shape'), shape: choice('Shape', 'polygon', [['polygon', 'Polygon'], ['circle', 'Circle'], ['star', 'Star'], ['line', 'Line'], ['arc', 'Half circle']], { when: (p) => !p.source }),
    sides: num('Sides', 4, 3, 24, 1, undefined, { when: (p) => !p.source && (p.shape === 'polygon' || p.shape === 'star') }), size: mm('Size', 150, 0.5, 1000, 0.5, { when: (p) => !p.source }),
    count: num('Copies', 60, 1, 1000), dx: mm('Across, each', 0, -100, 100, 0.1), dy: mm('Down, each', 0, -100, 100, 0.1), turn: deg('Turn, each', 3, -180, 180, 0.1), scale: num('Size, each', 96, 50, 150, 0.1, '%'), bend: deg('Bend the row', 0, -90, 90, 0.1, { hint: 'Turns the direction of the steps', when: (p) => !!(p.dx || p.dy) }),
    ease: choice('Steps', 'steady', [['steady', 'Steady'], ['slow', 'Slow at first'], ['quick', 'Quick at first'], ['both', 'Slow at both ends']]), jitter: mm('Unevenness', 0, 0, 50, 0.1), at: point('First copy'), pen: pen('Pen', 0, { when: (p) => !p.source }),
  },
  thumb: { params: { size: 105, count: 30 } },
  run(p, ctx): Path[] {
    const chosen = ctx.layer(p.source), at: XY = [ctx.centre[0] + p.at[0], ctx.centre[1] + p.at[1]], r = p.size / 2, n = Math.round(p.sides), count = Math.round(p.count), rand = ctx.random();
    const round = (k: number, q: (i: number) => number): XY[] => Array.from({ length: k }, (_, i): XY => { const a = (i / k) * 2 * Math.PI - Math.PI / 2 - (n % 2 || p.shape === 'star' ? 0 : Math.PI / k); return [at[0] + q(i) * Math.cos(a), at[1] + q(i) * Math.sin(a)]; });
    const one = (pts: XY[], closed = true): Path[] => [{ pts, closed, pen: p.pen }];
    let base: Path[], mid = at;
    if (chosen) { const b = boundsOf(chosen); if (!b) return []; mid = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; base = chosen; }
    else base = p.shape === 'circle' ? one(circlePts(at[0], at[1], r)) : p.shape === 'line' ? one([[at[0] - r, at[1]], [at[0] + r, at[1]]], false) : p.shape === 'arc' ? one(arcPts(at[0], at[1], r, Math.PI, 2 * Math.PI), false) : p.shape === 'star' ? one(round(n * 2, (i) => (i % 2 ? r * 0.45 : r))) : one(round(n, () => r));
    assertSize(countPoints(base) * count);
    const steps: Matrix[] = [], along = (k: number): XY => {
      // the row turns steadily as it goes, so a bent row is part of a circle
      const b = (p.bend * Math.PI) / 180;
      if (Math.abs(b) < 1e-9) return [p.dx * k, p.dy * k];
      const s = Math.sin(b * k) / b, c = (1 - Math.cos(b * k)) / b;
      return [p.dx * s - p.dy * c, p.dx * c + p.dy * s];
    };
    for (let i = 0; i < count; i++) {
      const k = count > 1 ? EASES[p.ease](i / (count - 1)) * (count - 1) : 0, size = (p.scale / 100) ** k, [x, y] = along(k), j = (): number => (rand() - 0.5) * 2 * p.jitter;
      if (size < 1e-4 || size > 1e4) continue;
      steps.push(multiply(translate(x + j() + at[0] - mid[0], y + j() + at[1] - mid[1]), turnAbout(mid, p.turn * k, size)));
    }
    return copies(base, steps);
  },
});

/** Where the cells of a mosaic are when none were placed by hand. */
function scatter(p: { width: number; height: number; cells: number; relax: number }, ctx: Ctx): XY[] {
  const b = areaOf(p, ctx), r = ctx.random(), n = Math.round(p.cells);
  let sites = Array.from({ length: n }, (): XY => [b.x0 + r() * (b.x1 - b.x0), b.y0 + r() * (b.y1 - b.y0)]);
  // Lloyd's relaxation, as in moire/src/hatch/stipple.ts: each site moves to the middle of its cell
  for (let i = 0; i < Math.round(p.relax); i++) sites = voronoiCells(b, sites).map((c, k) => (c.length ? middle(c) : sites[k]!));
  return sites;
}
const scattered = (p: Record<string, unknown>) => !(p.sites as XY[]).length;
export const cellularMosaic = generator({
  id: 'cellular-mosaic', version: 1, name: 'Cellular Mosaic', category: 'Patterns', seeded: true,
  description: 'Cells like cracked mud or stained glass, with outlines nested inside each.', keywords: 'voronoi cells stained glass crackle giraffe nested inset facets',
  params: {
    ...areaParams, sites: points('Cells placed by hand', [], { max: 400, hint: 'Take over the cells to move, add or remove them', from: (q, ctx) => { const p = q as { width: number; height: number; cells: number; relax: number }; return scatter(p, ctx).map(([x, y]): XY => [+(x - ctx.centre[0]).toFixed(2), +(y - ctx.centre[1]).toFixed(2)]); } }),
    cells: num('Cells', 60, 1, 400, 1, undefined, { when: scattered }), relax: num('Evenness', 2, 0, 30, 1, undefined, { when: scattered }),
    gap: mm('Gap between cells', 1.5, 0, 30, 0.1), nest: num('Outlines in each', 4, 1, 60), inset: mm('Space between them', 1.6, 0.2, 30, 0.1, { when: (p) => (p.nest as number) > 1 }),
    fill: choice('Shade', 'none', [['none', 'Nothing'], ['lines', 'Whole cells'], ['facets', 'Facets, like a cut stone']]), share: num('Cells shaded', 50, 0, 100, 1, '%', { when: (p) => p.fill !== 'none' }), spacing: mm('Shading spacing', 1, 0.2, 20, 0.1, { when: (p) => p.fill !== 'none' }),
    pens: num('Pens used in turn', 1, 1, 12), pen: pen('First pen'),
  },
  thumb: { params: { cells: 14, nest: 3, inset: 3 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), sites = p.sites.length ? p.sites.map(([x, y]): XY => [ctx.centre[0] + x, ctx.centre[1] + y]).filter(([x, y]) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) : scatter(p, ctx), cells = voronoiCells(b, sites), out: Path[] = [], from = Math.max(0, ctx.pens.indexOf(p.pen)), n = Math.max(1, Math.min(Math.round(p.pens), ctx.pens.length || 1)), deep = Math.round(p.nest);
    // without a gap, neighbours share an edge, which is drawn once
    if (p.gap <= 0) out.push(...sharedEdges(cells.filter((c) => c.length), p.pen));
    cells.forEach((cell, k) => {
      // each cell's chances are its own, so changing one cell leaves the others alone
      const r = ctx.random(100 + k), ink = ctx.pens[(from + Math.floor(r() * n)) % Math.max(1, ctx.pens.length)] ?? p.pen, shade = p.fill !== 'none' && r() * 100 < p.share, angle = r() * 180;
      let inner = cell;
      for (let i = 0; i < deep; i++) {
        const q = cell.length ? shrink(cell, p.gap / 2 + i * p.inset) : [];
        if (!q.length) { if (i) inner = []; break; }
        inner = q;
        if (i || p.gap > 0) out.push({ pts: q, closed: true, pen: ink, group: k * deep + i });
      }
      if (!shade || inner.length < 3) return;
      const add = (poly: XY[], a: number) => { for (const pts of hatch([poly], false, p.spacing, a)) out.push({ pts, closed: false, pen: ink }); };
      if (p.fill === 'lines') add(inner, angle);
      else { const c = middle(inner); inner.forEach((a, i) => { const d = inner[(i + 1) % inner.length]!; if (i % 2 === 0 || i === inner.length - 1) add([a, d, c], (Math.atan2(d[1] - a[1], d[0] - a[0]) * 180) / Math.PI + 90); else out.push({ pts: [a, c], closed: false, pen: ink }); }); }
      assertSize(out.length * 2);
    });
    return out;
  },
});

export const pebbleGarden = generator({
  id: 'pebble-garden', version: 1, name: 'Pebble Garden', category: 'Patterns', seeded: true,
  description: 'Rounded stones of many sizes fitted side by side, each with rings inside it.', keywords: 'stones rocks zen cobble beach pebbles agate',
  params: {
    ...areaParams, min: mm('Smallest stone', 3, 0.5, 100, 0.1, { hint: 'Measured from its middle' }), max: mm('Largest stone', 14, 1, 200, 0.5), fill: num('Fullness', 60, 1, 100, 1, '%'), uneven: num('Unevenness', 45, 0, 100, 1, '%'),
    gap: mm('Gap', 1.2, 0, 20, 0.1), rings: num('Rings', 4, 1, 60), drift: num('Rings off centre', 40, 0, 100, 1, '%'), pen: pen(),
  },
  thumb: { params: { min: 5, max: 16, rings: 3 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), w = b.x1 - b.x0, h = b.y1 - b.y0, max = Math.max(p.min, p.max), rings = Math.round(p.rings), r = ctx.random();
    const found = packCircles(b, r, { min: p.min, max, gap: 0, tries: Math.min(200_000, Math.ceil((w * h * p.fill) / (p.min * p.min * 6))), most: 6000 }, (x, y) => Math.min(x - b.x0, b.x1 - x, y - b.y0, b.y1 - y));
    assertSize(found.length * rings * 48);
    // every stone keeps inside its own cell, and big stones get big cells
    const cells = voronoiCells(b, found.map((c): XY => [c.x, c.y]), found.map((c) => c.r)), seed = Math.floor(r() * 1e6), n = 48, out: Path[] = [];
    found.forEach((c, k) => {
      const cell = cells[k]!.length ? shrink(cells[k]!, Math.max(p.gap / 2, 0.01)) : [];
      if (!cell.length || !cell.every((a, i) => { const d = cell[(i + 1) % cell.length]!; return (d[0] - a[0]) * (c.y - a[1]) - (d[1] - a[1]) * (c.x - a[0]) > 0; })) return;
      const own = ctx.random(50 + k), edge = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a);
        let far = Infinity;
        cell.forEach((q, j) => { const s = cell[(j + 1) % cell.length]!, ex = s[0] - q[0], ey = s[1] - q[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-12) return; const t = ((q[0] - c.x) * ey - (q[1] - c.y) * ex) / den; if (t > 0) far = Math.min(far, t); });
        return Math.min(far, c.r * 1.8);
      });
      // corners are worn off by letting each direction reach no further than its neighbours allow
      let worn = edge;
      for (let pass = 0; pass < 7; pass++) worn = worn.map((v, i) => Math.min(edge[i]!, (worn[(i + n - 1) % n]! + 2 * v + worn[(i + 1) % n]!) / 4));
      const dent = worn.map((v, i) => { const a = (i / n) * 2 * Math.PI; return v * (1 - (p.uneven / 100) * 0.35 * (0.5 + 0.5 * swirl(Math.cos(a) * 1.2 + k * 3.1, Math.sin(a) * 1.2, 1, seed))); });
      const shift = (p.drift / 100) * 0.45 * Math.min(...dent), way = own() * 2 * Math.PI, ox = Math.cos(way) * shift, oy = Math.sin(way) * shift;
      for (let j = 0; j < rings; j++) { const s = (rings - j) / rings, t = 1 - s; out.push({ pts: simplifyXY(dent.map((v, i): XY => { const a = (i / n) * 2 * Math.PI; return [c.x + Math.cos(a) * v * s + ox * t, c.y + Math.sin(a) * v * s + oy * t]; }), 0.01), closed: true, pen: p.pen, group: k * rings + j }); }
    });
    return out;
  },
});

export const pixelDrift = generator({
  id: 'pixel-drift', version: 1, name: 'Pixel Drift', category: 'Patterns', seeded: true,
  description: 'Level lines knocked up and down in square steps, like a signal breaking up.', keywords: 'glitch steps blocks data scan lines stairs quantised',
  params: {
    ...areaParams, pitch: mm('Line spacing', 2.5, 0.3, 50, 0.1), block: mm('Block width', 5, 0.3, 100, 0.1), step: mm('Step height', 1.25, 0.1, 50, 0.05), high: num('Most steps', 6, 0, 60), scale: mm('Size of the drifts', 45, 2, 500, 1), bands: num('Quiet bands', 25, 0, 100, 1, '%', { hint: 'How much of the page stays level' }), slant: mm('Slant', 0, 0, 50, 0.1, { hint: 'Steps lean over this far' }), pen: pen(),
  },
  thumb: { params: { pitch: 4, block: 7, step: 2, scale: 35 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), w = b.x1 - b.x0, h = b.y1 - b.y0, rows = Math.max(1, Math.floor(h / p.pitch)), cols = Math.max(1, Math.ceil(w / p.block)), seed = Math.floor(ctx.random()() * 1e6), slant = Math.min(p.slant, p.block), top = b.y0 + (h - (rows - 1) * p.pitch) / 2;
    assertSize(rows * cols * 2);
    return Array.from({ length: rows }, (_, j): Path => {
      const y = top + j * p.pitch, pts: XY[] = [];
      let was: number | null = null;
      for (let i = 0; i < cols; i++) {
        const x = b.x0 + i * p.block, n = swirl(x, y * 0.6, p.scale, seed), loud = Math.max(0, (Math.abs(swirl(x * 0.35 + 900, y, p.scale, seed + 7)) * 2.2 - p.bands / 100) / (1.3 - p.bands / 100)), up = Math.round(n * Math.min(1, loud) * 1.6 * p.high) * p.step || 0;
        if (was === null) pts.push([x, y + up]);
        else if (up !== was) pts.push([x - (i ? slant / 2 : 0), y + was], [x + slant / 2, y + up]);
        was = up;
      }
      pts.push([b.x1, y + was!]);
      return { pts: simplifyXY(pts.map(([x, v]): XY => [Math.min(b.x1, x), Math.min(b.y1, Math.max(b.y0, v))]), 1e-6), closed: false, pen: p.pen };
    });
  },
});

/** "B3/S23" as the numbers of neighbours that bring a cell to life, and that keep it alive. */
export function readRule(rule: string): { born: boolean[]; stay: boolean[] } {
  const m = /^\s*b?([0-8]*)\s*\/\s*s?([0-8]*)\s*$/i.exec(rule);
  if (!m) throw new ToolError('Write the rule like B3/S23: how many neighbours start a cell, and how many keep it.');
  const has = (s: string) => Array.from({ length: 9 }, (_, i) => s.includes(String(i)));
  return { born: has(m[1]!), stay: has(m[2]!) };
}
/** One generation on; the grid's edges join up with each other. */
export function nextLife(now: Uint8Array, w: number, h: number, { born, stay }: ReturnType<typeof readRule>): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let n = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (a || b) n += now[((j + b + h) % h) * w + ((i + a + w) % w)]!;
    out[j * w + i] = (now[j * w + i] ? stay : born)[n] ? 1 : 0;
  }
  return out;
}
const SEEDS: Record<string, [number, number][]> = {
  glider: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]], rpent: [[1, 0], [2, 0], [0, 1], [1, 1], [1, 2]], acorn: [[1, 0], [3, 1], [0, 2], [1, 2], [4, 2], [5, 2], [6, 2]],
  gun: [[24, 0], [22, 1], [24, 1], [12, 2], [13, 2], [20, 2], [21, 2], [34, 2], [35, 2], [11, 3], [15, 3], [20, 3], [21, 3], [34, 3], [35, 3], [0, 4], [1, 4], [10, 4], [16, 4], [20, 4], [21, 4], [0, 5], [1, 5], [10, 5], [14, 5], [16, 5], [17, 5], [22, 5], [24, 5], [10, 6], [16, 6], [24, 6], [11, 7], [15, 7], [12, 8], [13, 8]],
};
const life = (p: Record<string, unknown>) => p.kind === 'life';
export const cellularAutomata = generator({
  id: 'cellular-automata', version: 1, name: 'Cellular Automata', category: 'Patterns', seeded: true,
  description: 'Cells that live or die by how many neighbours they have, drawn at one moment or stacked through time.', keywords: 'conway game of life wolfram rule 30 glider generations simulation',
  params: {
    ...areaParams, kind: choice('World', 'life', [['life', 'Life, on a grid'], ['line', 'One row, growing down']]), rule: text('Rule', 'B3/S23', { when: life, max: 24, hint: 'B3/S23 is Conway’s Life. Try B36/S23 or B3/S12345.' }), number: num('Rule', 30, 0, 255, 1, undefined, { when: (p) => p.kind === 'line', hint: 'Wolfram’s numbers: try 30, 90, 110 or 150' }),
    cols: num('Cells across', 40, 4, 300), start: choice('Starts from', 'random', [['random', 'Chance'], ['one', 'One cell'], ['glider', 'A glider'], ['rpent', 'R-pentomino'], ['acorn', 'Acorn'], ['gun', 'Glider gun']]), density: num('Alive at first', 30, 1, 99, 1, '%', { when: (p) => p.start === 'random' }), step: num('Generation', 24, 0, 2000, 1, undefined, { when: life }),
    stack: num('Generations shown', 1, 1, 60, 1, undefined, { when: life }), dx: mm('Each one across', 1.2, -50, 50, 0.1, { when: (p) => life(p) && (p.stack as number) > 1 }), dy: mm('Each one down', -1.2, -50, 50, 0.1, { when: (p) => life(p) && (p.stack as number) > 1 }),
    glyph: choice('Cells as', 'square', [['square', 'Squares'], ['circle', 'Circles'], ['cross', 'Crosses'], ['edge', 'Outlines round groups'], ['solid', 'Hatched squares']]), size: num('Cell size', 80, 5, 100, 1, '%', { when: (p) => p.glyph !== 'edge' }), hatch: mm('Hatch spacing', 0.6, 0.1, 10, 0.1, { when: (p) => p.glyph === 'solid' }), pen: pen('Pen'), old: pen('Older generations', 1, { when: (p) => life(p) && (p.stack as number) > 1 }),
  },
  thumb: { params: { cols: 24, glyph: 'edge', step: 12 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), w = Math.round(p.cols), one = p.kind === 'line', stack = one ? 1 : Math.round(p.stack), lean: XY = [p.dx * (stack - 1), p.dy * (stack - 1)];
    const s = (b.x1 - b.x0 - Math.abs(lean[0])) / w, h = Math.floor((b.y1 - b.y0 - Math.abs(lean[1])) / s);
    if (!(s > 0.1) || h < 1) throw new ToolError('There is no room for the cells. Use fewer, or a smaller shift between generations.');
    if (w * h * (one ? 1 : p.step + stack) > 3e7) throw new ToolError('That is too long to work out. Use fewer cells or an earlier generation.');
    const r = ctx.random(), first = new Uint8Array(w * h), tall = one ? 1 : h;
    if (p.start === 'random') for (let k = 0; k < w * tall; k++) first[k] = r() * 100 < p.density ? 1 : 0;
    else { const cells = one || p.start === 'one' ? [[0, 0] as [number, number]] : SEEDS[p.start]!, mx = Math.max(...cells.map((c) => c[0])), my = Math.max(...cells.map((c) => c[1])); for (const [i, j] of cells) { const x = Math.floor((w - mx) / 2) + i, y = (one ? 0 : Math.floor((h - my) / 2)) + j; if (x >= 0 && x < w && y >= 0 && y < tall) first[y * w + x] = 1; } }
    const shown: Uint8Array[] = [];
    if (one) { for (let j = 1; j < h; j++) for (let i = 0; i < w; i++) { const k = (first[(j - 1) * w + ((i + w - 1) % w)]! << 2) | (first[(j - 1) * w + i]! << 1) | first[(j - 1) * w + ((i + 1) % w)]!; first[j * w + i] = (Math.round(p.number) >> k) & 1; } shown.push(first); }
    else { const rule = readRule(p.rule); let now: Uint8Array = first; for (let k = 0; k < Math.round(p.step) + stack; k++) { if (k >= Math.round(p.step)) shown.push(now); now = nextLife(now, w, h, rule); } }
    const ox = ctx.centre[0] - (w * s + lean[0]) / 2, oy = ctx.centre[1] - (h * s + lean[1]) / 2, q = (p.size / 100) * s, pad = (s - q) / 2, out: Path[] = [], alive = (g: Uint8Array, i: number, j: number) => i >= 0 && j >= 0 && i < w && j < h && g[j * w + i] === 1;
    shown.forEach((g, k) => {
      // the first shown lies at the back; each later one is in front of it and hides it
      const at = (n: number): XY => [ox + p.dx * n, oy + p.dy * n], [x0, y0] = one ? [ox, oy] : at(k), ink = k === stack - 1 ? p.pen : p.old, made: Path[] = [];
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        if (!g[j * w + i]) continue;
        const x = x0 + i * s, y = y0 + j * s, cell: Path[] = [], sq = rect({ x0: x + pad, y0: y + pad, x1: x + pad + q, y1: y + pad + q });
        if (p.glyph === 'edge') { for (const [a, c, u, v] of [[0, -1, [x, y], [x + s, y]], [1, 0, [x + s, y], [x + s, y + s]], [0, 1, [x + s, y + s], [x, y + s]], [-1, 0, [x, y + s], [x, y]]] as [number, number, XY, XY][]) if (!alive(g, i + a, j + c)) cell.push({ pts: [u, v], closed: false, pen: ink }); }
        else if (p.glyph === 'circle') cell.push({ pts: circlePts(x + s / 2, y + s / 2, q / 2), closed: true, pen: ink });
        else if (p.glyph === 'cross') cell.push({ pts: [sq[0]!, sq[2]!], closed: false, pen: ink }, { pts: [sq[1]!, sq[3]!], closed: false, pen: ink });
        else { cell.push({ pts: sq, closed: true, pen: ink }); if (p.glyph === 'solid') for (const pts of hatch([sq], false, p.hatch, 45)) cell.push({ pts, closed: false, pen: ink }); }
        let left = cell;
        for (let n = k + 1; n < stack && left.length; n++) {
          const [u, v] = at(n), i0 = Math.floor((x - u) / s + 1e-9), j0 = Math.floor((y - v) / s + 1e-9);
          for (let jj = j0; jj <= j0 + 1; jj++) for (let ii = i0; ii <= i0 + 1; ii++) {
            if (!alive(shown[n]!, ii, jj) || !left.length) continue;
            const px = u + ii * s, py = v + jj * s, pd = p.glyph === 'edge' ? 0 : pad, hide = p.glyph === 'circle' ? circlePts(px + s / 2, py + s / 2, q / 2) : rect({ x0: px + pd, y0: py + pd, x1: px + s - pd, y1: py + s - pd });
            left = clipPaths(left, region([hide], false), 'out');
          }
        }
        for (const l of left) made.push(l);
      }
      assertSize(countPoints(made) * (stack - k));
      for (const l of p.glyph === 'edge' ? joinPaths(made).map((l) => ({ ...l, pts: simplifyXY(l.pts, 1e-6) })) : made) out.push(l);
    });
    if (!out.length) throw new ToolError('Nothing is alive at this moment. Choose an earlier generation or another start.');
    return out;
  },
});
