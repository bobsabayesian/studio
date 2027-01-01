import { cubicAt, type Cubic } from '../../geo/fitcurve';
import { hatch } from '../../geo/hatch';
import { arcPts, assertSize, boxRegion, clipPaths, joinPaths, lengthOf, ToolError, type Bounds, type Path, type XY } from '../../geo/paths';
import { area, inset, sharedEdges } from '../../geo/polygon';
import { areaOf, areaParams } from '../area';
import { choice, deg, generator, mm, num, pen, toggle } from '../contract';

/** `type` tells the kinds of tile of one tiling apart. Edges are 1 long (kites and darts: 1 and 1.618) before they are scaled. */
export interface Tile { pts: XY[]; type: number }
const reaches = (pts: XY[], r: number) => pts.some(([x, y]) => Math.hypot(x, y) <= r);

/**
 * Rhombs from families of parallel lines (de Bruijn): every crossing of two lines is a tile. Five families whose shifts
 * add up to a whole number give a Penrose tiling, and four give an Ammann-Beenker tiling. These are the tilings that
 * substitution makes, for any size of page, without its ragged edge.
 */
export function rhombs(n: 4 | 5, shifts: number[], r: number): Tile[] {
  const dir = Array.from({ length: n }, (_, i): XY => { const a = (i * (n === 5 ? 2 : 1) * Math.PI) / n; return [Math.cos(a), Math.sin(a)]; }), out: Tile[] = [], lines = Math.ceil((2 * r) / n) + 5;
  // a place u among the lines lies near 'n/2 u' among the tiles
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const [ax, ay] = dir[a]!, [bx, by] = dir[b]!, det = ax * by - ay * bx;
    for (let i = -lines; i <= lines; i++) for (let j = -lines; j <= lines; j++) {
      const p = i - shifts[a]!, q = j - shifts[b]!, x = (p * by - q * ay) / det, y = (q * ax - p * bx) / det;
      if (Math.hypot(x, y) * (n / 2) > r + n + 1) continue;
      const k = dir.map(([u, v], m) => (m === a ? i : m === b ? j : Math.ceil(x * u + y * v + shifts[m]! - 1e-9)));
      const at = (da: number, db: number): XY => [dir.reduce((s, [u], m) => s + u * (k[m]! + (m === a ? da : m === b ? db : 0)), 0), dir.reduce((s, [, v], m) => s + v * (k[m]! + (m === a ? da : m === b ? db : 0)), 0)];
      const pts = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
      if (reaches(pts, r)) out.push({ pts: area(pts) < 0 ? pts.reverse() : pts, type: n === 5 ? (b - a === 1 || b - a === 4 ? 0 : 1) : b - a === 2 ? 0 : 1 });
    }
  }
  return out;
}

const PHI = (1 + Math.sqrt(5)) / 2;
const between = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/**
 * Kites (0) and darts (1) by substitution. A half tile is [type, side, b, c], where the line b-c cuts the whole tile in
 * two: from a kite's tail b to its front c, or from a dart's hollow b to its tip c. Halves are cut into smaller halves
 * until they are the right size, and then put together in pairs across that line.
 */
export function kites(r: number, off: XY, turn: number): Tile[] {
  type Half = [0 | 1, XY, XY, XY];
  let size = PHI;
  while (size * 0.9 < r + Math.hypot(off[0], off[1]) + 4) size *= PHI;
  const spoke = (k: number): XY => { const a = (k * Math.PI) / 5 + turn; return [size * Math.cos(a) - off[0], size * Math.sin(a) - off[1]]; };
  let halves = Array.from({ length: 10 }, (_, i): Half => (i % 2 ? [0, spoke(i + 1), [-off[0], -off[1]], spoke(i)] : [0, spoke(i), [-off[0], -off[1]], spoke(i + 1)]));
  for (let s = size; s > PHI * 1.01; s /= PHI) {
    halves = halves.flatMap(([t, a, b, c]): Half[] => {
      if (t === 0) { const q = between(a, b, 1 / PHI), w = between(b, c, 1 / PHI); return [[1, w, q, b], [0, q, a, w], [0, c, a, w]]; }
      const q = between(c, a, 1 / PHI);
      return [[1, b, q, a], [0, q, c, b]];
    }).filter(([, a, b, c]) => Math.min(Math.hypot(...a), Math.hypot(...b), Math.hypot(...c)) < r + 2 * s);
    assertSize(halves.length * 3);
  }
  const waiting = new Map<string, Half>(), out: Tile[] = [];
  for (const h of halves) {
    const [t, a, b, c] = h, key = `${t} ${Math.round((b[0] + c[0]) * 500)} ${Math.round((b[1] + c[1]) * 500)}`;
    // a pair may fall either side of a rounding step
    const near = [0, -1, 1].flatMap((i) => [0, -1, 1].map((j) => `${t} ${Math.round((b[0] + c[0]) * 500) + i} ${Math.round((b[1] + c[1]) * 500) + j}`)).find((k) => waiting.has(k));
    if (near === undefined) { waiting.set(key, h); continue; }
    const other = waiting.get(near)![1];
    waiting.delete(near);
    const pts = t === 0 ? [b, a, c, other] : [c, a, b, other];
    if (reaches(pts, r)) out.push({ pts: area(pts) < 0 ? [pts[0]!, pts[3]!, pts[2]!, pts[1]!] : pts, type: t });
  }
  return out;
}

const H = Math.sqrt(3) / 2;
/** The Spectre of Smith, Myers, Kaplan and Goodman-Strauss (2023): one shape that tiles only without repeating. Edges are 1 long; one corner is straight. */
export const SPECTRE: XY[] = [[0, 0], [1, 0], [1.5, -H], [1.5 + H, 0.5 - H], [1.5 + H, 1.5 - H], [2.5 + H, 1.5 - H], [3 + H, 1.5], [3, 2], [3 - H, 1.5], [2.5 - H, 1.5 + H], [1.5 - H, 1.5 + H], [0.5 - H, 1.5 + H], [-H, 1.5], [0, 1]];
type M6 = [number, number, number, number, number, number];
const on = (m: M6, [x, y]: XY): XY => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
const then = (a: M6, b: M6): M6 => [a[0] * b[0] + a[1] * b[3], a[0] * b[1] + a[1] * b[4], a[0] * b[2] + a[1] * b[5] + a[2], a[3] * b[0] + a[4] * b[3], a[3] * b[1] + a[4] * b[4], a[3] * b[2] + a[4] * b[5] + a[5]];
const rot = (d: number): M6 => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0]; };
const SELF: M6 = [1, 0, 0, 0, 1, 0];
/** Which clusters make up the next larger cluster of each kind, in the order they are placed. */
const PARTS: Record<string, (string | null)[]> = {
  Gamma: ['Pi', 'Delta', null, 'Theta', 'Sigma', 'Xi', 'Phi', 'Gamma'], Delta: ['Xi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'], Theta: ['Psi', 'Delta', 'Pi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'],
  Lambda: ['Psi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'], Xi: ['Psi', 'Delta', 'Pi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma'], Pi: ['Psi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma'],
  Sigma: ['Xi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Lambda', 'Gamma'], Phi: ['Psi', 'Delta', 'Psi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'], Psi: ['Psi', 'Delta', 'Psi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma'],
};
/** A single tile, or a cluster of smaller ones; `c` and `r` are a circle round all of it. */
interface Cluster { parts: [Cluster, M6][] | null; type: number; c: XY; r: number }
const around = (parts: [Cluster, M6][]): Cluster => {
  const cs = parts.map(([p, m]) => on(m, p.c)), c: XY = [cs.reduce((s, q) => s + q[0], 0) / cs.length, cs.reduce((s, q) => s + q[1], 0) / cs.length];
  return { parts, type: 0, c, r: Math.max(...parts.map(([p], i) => Math.hypot(cs[i]![0] - c[0], cs[i]![1] - c[1]) + p.r)) };
};
let grown: Record<string, Cluster> | null = null;
/** Clusters of some 1.8 million tiles, held as nested parts and so very small in memory. */
function clusters(): Record<string, Cluster> {
  if (grown) return grown;
  const tile = (type: number): Cluster => ({ parts: null, type, c: [1.37, 0.95], r: 2.7 });
  let now: Record<string, Cluster> = Object.fromEntries(Object.keys(PARTS).map((k) => [k, tile(0)])), quad: XY[] = [SPECTRE[3]!, SPECTRE[5]!, SPECTRE[7]!, SPECTRE[11]!];
  now.Gamma = around([[tile(1), SELF], [tile(1), then([1, 0, SPECTRE[8]![0], 0, 1, SPECTRE[8]![1]], rot(30))]]);
  for (let level = 0; level < 7; level++) {
    const ms: M6[] = [SELF];
    let turned = 0;
    for (const [a, from, to] of [[60, 3, 1], [0, 2, 0], [60, 3, 1], [60, 3, 1], [0, 2, 0], [60, 3, 1], [-120, 3, 3]] as const) {
      turned += a;
      const spin = rot(turned), p = on(ms[ms.length - 1]!, quad[from]!), q = on(spin, quad[to]!);
      ms.push(then([1, 0, p[0] - q[0], 0, 1, p[1] - q[1]], spin));
    }
    // every larger cluster is the mirror image of the way its parts are written down
    const flipped = ms.map((m) => then([-1, 0, 0, 0, 1, 0], m)), old = now;
    now = Object.fromEntries(Object.entries(PARTS).map(([k, parts]) => [k, around(parts.flatMap((name, i): [Cluster, M6][] => (name ? [[old[name]!, flipped[i]!]] : [])))]));
    quad = [on(flipped[6]!, quad[2]!), on(flipped[5]!, quad[1]!), on(flipped[3]!, quad[2]!), on(flipped[0]!, quad[1]!)];
  }
  return (grown = now);
}
/** Which edges of a Spectre its curves run between, so that none cross. */
const ACROSS = [[0, 3], [1, 2], [4, 13], [5, 12], [6, 11], [7, 10], [8, 9]] as const;
/** Edges of tiles that no other tile shares. */
export function looseEdges(tiles: Tile[]): [XY, XY][] {
  const seen = new Map<string, [XY, XY] | null>();
  for (const { pts } of tiles) pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]!, x = (a[0] + b[0]) * 50, y = (a[1] + b[1]) * 50; for (const k of [`${Math.round(x)} ${Math.round(y)}`, `${Math.round(x) + 1} ${Math.round(y)}`, `${Math.round(x) - 1} ${Math.round(y)}`, `${Math.round(x)} ${Math.round(y) + 1}`, `${Math.round(x)} ${Math.round(y) - 1}`]) if (seen.has(k)) { seen.set(k, null); return; } seen.set(`${Math.round(x)} ${Math.round(y)}`, [a, b]); });
  return [...seen.values()].filter((e): e is [XY, XY] => e !== null);
}
export function spectres(r: number, rand: () => number): Tile[] {
  const top = clusters().Delta!;
  for (let go = 0; go < 60; go++) {
    // somewhere inside the large cluster; a place too near its edge is passed over
    let c = top, m: M6 = SELF;
    while (c.parts) { const [next, by] = c.parts[Math.floor(rand() * c.parts.length)]!; m = then(m, by); c = next; }
    const mid = on(m, c.c), out: Tile[] = [];
    const walk = (c2: Cluster, m2: M6) => {
      const q = on(m2, c2.c);
      if (Math.hypot(q[0] - mid[0], q[1] - mid[1]) > r + c2.r) return;
      if (c2.parts) { for (const [p, by] of c2.parts) walk(p, then(m2, by)); return; }
      const pts = SPECTRE.map((v): XY => { const [x, y] = on(m2, v); return [x - mid[0], y - mid[1]]; });
      if (reaches(pts, r)) out.push({ pts: area(pts) < 0 ? pts.reverse() : pts, type: c2.type });
      assertSize(out.length * 14);
    };
    walk(top, SELF);
    if (!looseEdges(out).some(([a, b]) => Math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) < r - 0.6)) return out;
  }
  throw new ToolError('The tiles are too small for this page. Make them larger.');
}

export const aperiodicTiles = generator({
  id: 'aperiodic-tiles', version: 1, name: 'Aperiodic Tiles', category: 'Tiles', seeded: true,
  description: 'Tilings that never repeat: Penrose, Ammann-Beenker and the one-shape Spectre.', keywords: 'penrose rhombs kites darts spectre einstein hat ammann beenker quasicrystal',
  params: {
    ...areaParams, tiling: choice('Tiling', 'penrose', [['penrose', 'Penrose rhombs'], ['kites', 'Penrose kites and darts'], ['ammann', 'Ammann-Beenker'], ['spectre', 'Spectre']]), size: mm('Edge length', 14, 1.5, 200, 0.5), turn: deg('Turn', 0),
    edges: toggle('Draw the edges', true), nest: num('Outlines inside', 0, 0, 30), inset: mm('Space between them', 1.5, 0.2, 30, 0.1, { when: (p) => !!p.nest }),
    style: choice('Decorate with', 'none', [['none', 'Nothing'], ['arcs', 'Arcs that join up'], ['hatch', 'Shading']]), spacing: mm('Shading spacing', 1, 0.2, 20, 0.1, { when: (p) => p.style === 'hatch' }), which: choice('Shade', 'both', [['both', 'Every tile'], ['a', 'First kind'], ['b', 'Second kind']], { when: (p) => p.style === 'hatch' }),
    pen: pen('Edges'), penA: pen('First kind of tile', 1), penB: pen('Second kind of tile', 2),
  },
  thumb: { params: { size: 16, style: 'arcs', edges: true } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), [cx, cy] = ctx.centre, r = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 / p.size + 0.1, rand = ctx.random(), a = (p.turn * Math.PI) / 180, c = Math.cos(a) * p.size, s = Math.sin(a) * p.size;
    // tiles, and corners of them at the least, that the page would hold
    assertSize((Math.PI * r * r) * 8);
    let tiles: Tile[];
    if (p.tiling === 'kites') { const w = rand() * 2 * Math.PI, d = 4 + rand() * 30; tiles = kites(r, [Math.cos(w) * d, Math.sin(w) * d], 0); }
    else if (p.tiling === 'spectre') tiles = spectres(r, rand);
    else { const n = p.tiling === 'penrose' ? 5 : 4, shifts = Array.from({ length: n }, () => rand()); if (n === 5) shifts[4] = -(shifts[0]! + shifts[1]! + shifts[2]! + shifts[3]!); tiles = rhombs(n, shifts, r); }
    const placed = tiles.map((t) => ({ type: t.type, pts: t.pts.map(([x, y]): XY => [cx + x * c - y * s, cy + x * s + y * c]) })), out: Path[] = [], nest = Math.round(p.nest), ink = (t: Tile) => (t.type ? p.penB : p.penA);
    if (p.edges) out.push(...sharedEdges(placed.map((t) => t.pts), p.pen, 1e-3));
    const arcs: Path[] = [];
    for (const t of placed) {
      let inner = t.pts;
      for (let i = 1; i <= nest; i++) { const q = inset(t.pts, i * p.inset); if (!q.length) break; inner = q; out.push({ pts: q, closed: true, pen: ink(t) }); }
      const n = t.pts.length;
      // arcs about every second corner leave each edge at its middle and square to it, and so run on into the next tile
      // a Spectre's corners only ever meet in the same way, which would close every arc into a ring: its edges are paired across it instead
      if (p.style === 'arcs' && n === 14) for (const [i, j] of ACROSS) {
        const half = (k: number): { m: XY; d: XY } => { const v = t.pts[k]!, f = t.pts[(k + 1) % n]!; return { m: [(v[0] + f[0]) / 2, (v[1] + f[1]) / 2], d: [v[1] - f[1], f[0] - v[0]] }; }, u = half(i), w = half(j), far = (0.42 * Math.hypot(u.m[0] - w.m[0], u.m[1] - w.m[1])) / p.size;
        const c4: Cubic = [u.m, [u.m[0] + u.d[0] * far, u.m[1] + u.d[1] * far], [w.m[0] + w.d[0] * far, w.m[1] + w.d[1] * far], w.m];
        arcs.push({ pts: Array.from({ length: 17 }, (_, k) => cubicAt(c4, k / 16)), closed: false, pen: ink(t) });
      } else if (p.style === 'arcs') for (let i = 0; i < n; i += 2) {
        const v = t.pts[i]!, f = t.pts[(i + 1) % n]!, g = t.pts[(i + n - 1) % n]!, a0 = Math.atan2(f[1] - v[1], f[0] - v[0]);
        let sweep = Math.atan2(g[1] - v[1], g[0] - v[0]) - a0;
        while (sweep <= 0) sweep += 2 * Math.PI;
        arcs.push({ pts: arcPts(v[0], v[1], Math.hypot(f[0] - v[0], f[1] - v[1]) / 2, a0, a0 + sweep), closed: false, pen: ink(t) });
      }
      if (p.style === 'hatch' && (p.which === 'both' || (p.which === 'b') === !!t.type)) { const [u, v] = [t.pts[0]!, t.pts[1]!]; for (const pts of hatch([inner], false, p.spacing, (Math.atan2(v[1] - u[1], v[0] - u[0]) * 180) / Math.PI)) out.push({ pts, closed: false, pen: ink(t) }); }
    }
    return clipPaths([...out, ...joinPaths(arcs, 2e-3)], boxRegion(b.x0, b.y0, b.x1, b.y1), 'in').filter((q) => q.closed || lengthOf(q.pts) > 1e-3);
  },
});

/** One round of petals between two radii. */
function petals(at: XY, n: number, r0: number, r1: number, fat: number, turn: number, lean: number, ink: string, layers: number): Path[] {
  const out: Path[] = [], room = (Math.PI / n) * 0.96;
  for (let i = 0; i < n; i++) for (let k = 0; k < layers; k++) {
    const s = 1 - k / layers, a = turn + (i / n) * 2 * Math.PI, left: XY[] = [], right: XY[] = [], m = (r0 + r1) / 2, lo = m - (m - r0) * s, hi = m + (r1 - m) * s;
    for (let j = 0; j <= 16; j++) { const t = j / 16, q = lo + (hi - lo) * t, w = room * fat * s * Math.sin(Math.PI * t) ** 0.8 * (0.75 + 0.25 * t), mid = a + lean * ((q - r0) / (r1 - r0)); left.push([at[0] + q * Math.cos(mid - w), at[1] + q * Math.sin(mid - w)]); if (j && j < 16) right.push([at[0] + q * Math.cos(mid + w), at[1] + q * Math.sin(mid + w)]); }
    out.push({ pts: [...left, ...right.reverse()], closed: true, pen: ink });
  }
  return out;
}
export const rosetteTiles = generator({
  id: 'rosette-tiles', version: 1, name: 'Rosette Tiles', category: 'Tiles', seeded: true,
  description: 'A repeating block of layered flowers, like printed cloth or floor tiles.', keywords: 'floral flower repeat half drop block print azulejo textile encaustic',
  params: {
    ...areaParams, cols: num('Blocks across', 4, 1, 40), petals: num('Petals', 8, 3, 32), rings: num('Rounds of petals', 3, 1, 10), twist: deg('Twist', 15, -90, 90), lines: num('Outlines in a petal', 2, 1, 10), fat: num('Petal width', 85, 10, 100, 1, '%'),
    drop: toggle('Half drop', false, { hint: 'Every other column sits half a block lower' }), corner: toggle('Small flowers at the corners', true), frame: choice('Lines between blocks', 'none', [['none', 'None'], ['square', 'Squares'], ['arches', 'Linked circles']]), pen: pen('Pen'), pen2: pen('Small flowers', 1, { when: (p) => !!p.corner }),
  },
  thumb: { params: { cols: 2, lines: 1, petals: 8 } },
  run(p, ctx): Path[] {
    const b: Bounds = areaOf(p, ctx), cols = Math.round(p.cols), s = (b.x1 - b.x0) / cols, rows = Math.max(1, Math.floor((b.y1 - b.y0) / s + 1e-6)), x0 = b.x0, y0 = ctx.centre[1] - (rows * s) / 2, y1 = y0 + rows * s, r = ctx.random(), rounds = Math.round(p.rings), n = Math.round(p.petals), lean = (p.twist * Math.PI) / 180, lines = Math.round(p.lines), frames: Path[] = [];
    assertSize(cols * (rows + 1) * (rounds + 1) * n * lines * 34);
    const big = s * (p.drop ? 0.38 : 0.46), steps = Array.from({ length: rounds }, () => 0.6 + r()), sum = steps.reduce((a, q) => a + q, 0), fats = steps.map(() => 0.7 + 0.3 * r()), half = r() < 0.5 ? 0 : 1, eye = big * (0.08 + 0.1 * r());
    const flower = (at: XY, size: number, ink: string, all: number): Path[] => {
      const k = size / big, out: Path[] = [{ pts: Array.from({ length: 48 }, (_, i): XY => [at[0] + eye * k * 0.8 * Math.cos((i / 24) * Math.PI), at[1] + eye * k * 0.8 * Math.sin((i / 24) * Math.PI)]), closed: true, pen: ink }];
      let from = eye;
      for (let i = 0; i < all; i++) { const to = i === all - 1 ? big : from + ((big - eye) * steps[i]!) / sum; out.push(...petals(at, n, from * k, to * k, (p.fat / 100) * fats[i]!, ((i % 2 ? 0.5 : 0) + half * 0.5) * ((2 * Math.PI) / n) - Math.PI / 2, lean, ink, lines)); from = to; }
      return out;
    };
    const out: Path[] = [], spots = new Map<string, XY>(), spot = (x: number, y: number) => spots.set(`${Math.round(x * 100)} ${Math.round(y * 100)}`, [x, y]);
    for (let i = 0; i < cols; i++) {
      const down = p.drop && i % 2 ? s / 2 : 0;
      for (let j = down ? -1 : 0; j < rows; j++) {
        const x = x0 + i * s, y = y0 + j * s + down;
        out.push(...flower([x + s / 2, y + s / 2], big, p.pen, rounds));
        // with a half drop a block meets corners halfway down its sides too, so the sides carry a flower there as well
        for (const u of [0, 1]) for (const v of p.drop ? [0, 0.5, 1] : [0, 1]) spot(x + u * s, y + v * s);
        if (p.frame === 'arches') frames.push({ pts: arcPts(x + s / 2, y + s / 2, s / 2, 0, 2 * Math.PI).slice(0, -1), closed: true, pen: p.pen });
      }
      if (p.frame === 'square') for (let j = 0; j <= rows; j++) { const y = y0 + j * s + down; if (y <= y1 + 1e-6) frames.push({ pts: [[x0 + i * s, y], [x0 + (i + 1) * s, y]], closed: false, pen: p.pen }); }
    }
    if (p.frame === 'square') for (let i = 0; i <= cols; i++) frames.push({ pts: [[x0 + i * s, y0], [x0 + i * s, y1]], closed: false, pen: p.pen });
    // as large as the space the big flowers leave
    const small = (p.drop ? s / 2 : s * Math.SQRT1_2) - big - s * 0.01;
    if (p.corner && small > s * 0.02) for (const at of spots.values()) out.push(...flower(at, small, p.pen2, Math.min(rounds, 2)));
    return clipPaths([...out, ...joinPaths(frames)], boxRegion(x0, y0, b.x1, y1), 'in');
  },
});
