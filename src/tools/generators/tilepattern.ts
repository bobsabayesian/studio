import { assertSize, clipPath, clipToBox, joinPaths, type Path, type XY } from '../../geo/paths';
import { region } from '../../geo/region';
import { simplifyXY } from '../../geo/simplify';
import { areaOf, areaParams } from '../area';
import { choice, generator, links, mm, num, pen, toggle, type Link } from '../contract';

type Shape = 'square' | 'triangle' | 'hexagon';
type Style = 'arcs' | 'curves' | 'lines';
/** the middle of a line across a tile, with the way it is heading */
interface Step { p: XY; t: XY }
const SIDES = { square: 4, triangle: 3, hexagon: 6 } as const;
const add = (a: XY, b: XY, k = 1): XY => [a[0] + b[0] * k, a[1] + b[1] * k], sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]], dot = (a: XY, b: XY) => a[0] * b[0] + a[1] * b[1], cross = (a: XY, b: XY) => a[0] * b[1] - a[1] * b[0], unit = (a: XY): XY => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l]; };

/** A tile one unit to a side, about its middle. */
export function cornersOf(shape: Shape): XY[] {
  const n = SIDES[shape], r = 0.5 / Math.sin(Math.PI / n), a0 = shape === 'square' ? (-3 * Math.PI) / 4 : -Math.PI / 2;
  return Array.from({ length: n }, (_, i): XY => [r * Math.cos(a0 + (2 * Math.PI * i) / n), r * Math.sin(a0 + (2 * Math.PI * i) / n)]);
}
/** The marks round a tile: where each is, the way along its edge, and the way in. They lie evenly about the middle of each edge, so they meet those of any neighbour. */
export function portsOf(corners: XY[], n: number): { at: XY; along: XY; into: XY }[] {
  return corners.flatMap((a, i) => { const edge = sub(corners[(i + 1) % corners.length]!, a), along = unit(edge), into: XY = [-along[1], along[0]]; return Array.from({ length: n }, (_, k) => ({ at: add(a, edge, (k + 0.5) / n), along, into })); });
}
type Port = ReturnType<typeof portsOf>[number];

/** The middle of the line from one mark to another. Arcs and curves leave and arrive square to the edges, so they run on smoothly next door. */
function middleLine(a: Port, b: Port, style: Style, steps: number): Step[] {
  const v = sub(b.at, a.at), t0 = a.into, t1: XY = [-b.into[0], -b.into[1]], l = Math.hypot(...v);
  if (style === 'lines') { const t = unit(v); return Array.from({ length: steps + 1 }, (_, i) => ({ p: add(a.at, v, i / steps), t })); }
  if (style === 'curves') {
    const c1 = add(a.at, t0, l / 2), c2 = add(b.at, t1, -l / 2), q = [a.at, c1, c2, b.at] as const;
    return Array.from({ length: steps + 1 }, (_, i) => { const s = i / steps, u = 1 - s, w = [u * u * u, 3 * u * u * s, 3 * u * s * s, s * s * s], d = [u * u, 2 * u * s, s * s], k = (j: 0 | 1) => q.reduce((n, p, m) => n + p[j] * w[m]!, 0), e = (j: 0 | 1) => d.reduce((n, h, m) => n + h * (q[m + 1]![j] - q[m]![j]), 0); return { p: [k(0), k(1)], t: unit([e(0), e(1)]) }; });
  }
  // two arcs that share a direction where they meet; between marks as far from a corner as each other they are one
  const t = add(t0, t1), vt = dot(v, t), flat = 2 * (1 - dot(t0, t1)), d = flat < 1e-9 ? (l * l) / (4 * dot(v, t0)) : (-vt + Math.sqrt(vt * vt + flat * l * l)) / flat, m: XY = [(a.at[0] + b.at[0] + d * (t0[0] - t1[0])) / 2, (a.at[1] + b.at[1] + d * (t0[1] - t1[1])) / 2];
  const arc = (p: XY, dir: XY, to: XY, n: number): Step[] => {
    const w = sub(to, p), side: XY = [-dir[1], dir[0]], k = (2 * dot(w, side)) / dot(w, w); // one over the radius
    if (Math.abs(k) < 1e-9) return Array.from({ length: n + 1 }, (_, i) => ({ p: add(p, w, i / n), t: dir }));
    const c = add(p, side, 1 / k); let turn = 2 * Math.atan2(cross(dir, w), dot(dir, w));
    if (Math.abs(turn) < 1e-12) turn = 0;
    return Array.from({ length: n + 1 }, (_, i) => { const a = (turn * i) / n, ca = Math.cos(a), sa = Math.sin(a), from = sub(p, c); return { p: [c[0] + from[0] * ca - from[1] * sa, c[1] + from[0] * sa + from[1] * ca], t: [dir[0] * ca - dir[1] * sa, dir[0] * sa + dir[1] * ca] }; });
  };
  const half = Math.max(1, Math.round(steps / 2)), one = arc(a.at, t0, m, half), two = arc(b.at, [-t1[0], -t1[1]], m, half).reverse().map(({ p, t: [x, y] }): Step => ({ p, t: [-x, -y] }));
  return [...one, ...two.slice(1)];
}
/** A line beside the middle one. Straight ones run from edge to edge at the same places as the rest of their kind, so they meet too. */
function beside(line: Step[], a: Port, b: Port, style: Style, o: number): XY[] {
  if (style !== 'lines') return line.map(({ p, t }) => [p[0] - t[1] * o, p[1] + t[0] * o]);
  const p0 = add(a.at, a.along, -o), p1 = add(b.at, b.along, o), n = line.length - 1;
  return line.map((_, i) => [p0[0] + ((p1[0] - p0[0]) * i) / n, p0[1] + ((p1[1] - p0[1]) * i) / n]);
}

/** Every mark joined to another by chance, seldom along one edge. With an odd number, the last one branches off a line. */
export function matching(shape: Shape, n: number, rand: () => number): Link[] {
  const all = SIDES[shape] * n, edge = (k: number) => Math.floor(k / n);
  let best: Link[] = [], least = Infinity;
  for (let tries = 0; tries < 40 && least > 0; tries++) {
    const order = Array.from({ length: all }, (_, i) => i);
    for (let i = all - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
    const out: Link[] = [];
    for (let i = 0; i + 1 < all; i += 2) out.push([order[i]!, order[i + 1]!]);
    if (all % 2) { const last = order[all - 1]!; out.push([last, order.find((k) => edge(k) !== edge(last))!]); }
    const same = out.filter(([a, b]) => edge(a) === edge(b)).length;
    if (same < least) { least = same; best = out; }
  }
  return best;
}
const perEdge = (p: Record<string, unknown>) => Math.round(p.ports as number);
/** The joins in play: those made by hand that this tile has the marks for, or else the tool's own. */
const joins = (p: { shape: Shape; ports: number; links: Link[] }, rand: () => number): Link[] => { const all = SIDES[p.shape] * Math.round(p.ports), own = p.links.filter(([a, b]) => a < all && b < all); return own.length ? own : matching(p.shape, Math.round(p.ports), rand); };

export const tilePattern = generator({
  id: 'tile-pattern', version: 1, name: 'Tile Pattern', category: 'Tiles', seeded: true,
  description: 'Design one tile by joining the marks on its edges, and repeat it into knots, weaves and long winding lines.', keywords: 'celtic knot weave interlace square triangle hexagon studio',
  params: {
    ...areaParams,
    shape: choice('Tile', 'square', [['square', 'Square'], ['triangle', 'Triangle'], ['hexagon', 'Hexagon']]), side: mm('Side of a tile', 30, 4, 300, 0.5), ports: num('Marks on an edge', 2, 1, 5),
    links: links('Design', { hint: 'Drag from mark to mark. Press a line to take it away.', start: (p, ctx) => matching(p.shape as Shape, perEdge(p), ctx.random()), face: (p) => {
      const corners = cornersOf(p.shape as Shape), ports = portsOf(corners, perEdge(p));
      return { corners, ports: ports.map((q) => q.at), draw: (list) => list.flatMap(([a, b]) => (ports[a] && ports[b] ? [middleLine(ports[a], ports[b], p.style as Style, 24).map((s) => s.p)] : [])) };
    } }),
    style: choice('Lines', 'arcs', [['arcs', 'Arcs'], ['curves', 'Curves'], ['lines', 'Straight']]),
    turn: choice('Turn the tiles', 'none', [['none', 'All the same way'], ['alternate', 'Each a step further'], ['random', 'By chance']]), mirror: choice('Mirror the tiles', 'none', [['none', 'None'], ['alternate', 'Every other one'], ['random', 'By chance']]),
    tracks: num('Parallel lines', 3, 1, 9), gap: mm('Between them', 1.5, 0.1, 50, 0.05, { when: (p) => p.tracks !== 1, hint: 'Brought closer where the marks leave no room' }),
    weave: toggle('Over and under', true), space: mm('Space at crossings', 1, 0, 20, 0.05, { when: (p) => !!p.weave }), edges: toggle('Draw the tiles', false), pen: pen(),
  },
  thumb: { params: { side: 40, gap: 3, space: 2 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), shape = p.shape as Shape, style = p.style as Style, n = Math.round(p.ports), m = SIDES[shape], all = m * n, s = p.side, tracks = Math.round(p.tracks);
    const list = joins(p as never, ctx.random()), rand = ctx.random(1), half = Math.min(((tracks - 1) / 2) * p.gap, (0.44 * s) / n), steps = Math.max(24, Math.min(160, 2 * Math.ceil(s / 2)));
    const offsets = tracks === 1 ? [0] : Array.from({ length: tracks }, (_, i) => half * ((2 * i) / (tracks - 1) - 1));
    const base = cornersOf(shape).map(([x, y]): XY => [x * s, y * s]), made = new Map<string, XY[][]>();

    /** the lines of one tile about its middle; `odd` swaps what goes over, which keeps every line going over and under by turns from tile to tile */
    const tile = (down: boolean, turn: number, mirrored: boolean, odd: boolean): XY[][] => {
      const key = [down, turn, mirrored, odd].join(), had = made.get(key);
      if (had) return had;
      const corners = down ? base.map(([x, y]): XY => [-x, -y]) : base, ports = portsOf(corners, n), place = (k: number) => { const q = (k + turn * n) % all; return mirrored ? all - 1 - q : q; };
      const lines = list.map(([x, y]) => { const a = ports[place(x)]!, c = ports[place(y)]!, mid = middleLine(a, c, style, steps); return { a, c, mid, ends: [place(x), place(y)], over: [] as { at: number; under: number }[], along: [] as number[] }; });
      if (p.weave) lines.forEach((u, i) => lines.slice(i + 1).forEach((v, k) => {
        const j = i + 1 + k, shared = u.ends.filter((q) => v.ends.includes(q)).map((q) => ports[q]!.at);
        for (const x of meetings(u.mid, v.mid)) {
          if (shared.some((q) => Math.hypot(q[0] - x.p[0], q[1] - x.p[1]) < s * 0.02)) continue;
          // the faces between the lines can be coloured like a chequerboard; which colour lies ahead says which line is on top
          const du = u.mid[Math.floor(x.i)]!.t, dv = v.mid[Math.floor(x.j)]!.t, face = add(x.p, unit(add(du, dv)), s * 1e-3);
          const crossed = lines.reduce((q, l) => q + meetings([{ p: corners[0]!, t: du }, { p: face, t: du }], l.mid).length, 0), top = (crossed % 2 === 1) !== (cross(du, dv) > 0) !== odd;
          u.along.push(x.i); v.along.push(x.j);
          if (top) u.over.push({ at: x.i, under: j }); else v.over.push({ at: x.j, under: i });
        }
      }));
      const cuts = new Map<number, ReturnType<typeof region>[]>();
      for (const l of lines) for (const { at, under } of l.over) {
        // the stretch of the upper band round the crossing, no further than halfway to the next
        const size = Math.hypot(...sub(l.mid[1]!.p, l.mid[0]!.p)) || 1, reach = ((half + p.space) * 3 + s * 0.02) / size, others = l.along.filter((q) => Math.abs(q - at) > 1e-6), lo = Math.max(0, at - reach, ...others.filter((q) => q < at).map((q) => (q + at) / 2)), hi = Math.min(l.mid.length - 1, at + reach, ...others.filter((q) => q > at).map((q) => (q + at) / 2));
        const side = (o: number) => beside(l.mid, l.a, l.c, style, o), wide = half + p.space, spot = (pts: XY[], q: number): XY => { const i = Math.min(pts.length - 2, Math.floor(q)), f = q - i; return [pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * f, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * f]; };
        const run = (pts: XY[]) => [spot(pts, lo), ...pts.filter((_, i) => i > lo && i < hi), spot(pts, hi)];
        if (wide > 0) cuts.set(under, [...(cuts.get(under) ?? []), region([[...run(side(wide)), ...run(side(-wide)).reverse()]], false)]);
      }
      const out = lines.flatMap((l, i) => offsets.flatMap((o) => (cuts.get(i) ?? []).reduce<Path[]>((q, r) => q.flatMap((w) => clipPath(w, r, 'out')), [{ pts: beside(l.mid, l.a, l.c, style, o), closed: false, pen: '' }]).map((q) => simplifyXY(q.pts, 0.004))));
      made.set(key, out);
      return out;
    };

    const spots: { at: XY; i: number; j: number; down: boolean }[] = [], [cx, cy] = ctx.centre, w = b.x1 - b.x0, h = b.y1 - b.y0, r3 = Math.sqrt(3), high = (r3 / 2) * s;
    const [dx, dy] = shape === 'square' ? [s, s] : shape === 'hexagon' ? [r3 * s, 1.5 * s] : [s, high], I = Math.ceil(w / 2 / dx) + 1, J = Math.ceil(h / 2 / dy) + 1;
    assertSize((2 * I + 1) * (2 * J + 1) * list.length * tracks * 6);
    for (let j = -J; j <= J; j++) for (let i = -I; i <= I; i++) {
      const x = cx + i * dx + (shape !== 'square' && j % 2 ? dx / 2 : 0), y = cy + j * dy;
      if (shape !== 'triangle') spots.push({ at: [x, y], i, j, down: false });
      // an upright triangle and the one upside down to its right; the middle of each is a third of the way up from its flat side
      else spots.push({ at: [x, y + high / 6], i: 2 * i, j, down: false }, { at: [x + s / 2, y - high / 6], i: 2 * i + 1, j, down: true });
    }
    const out: Path[] = [], outer = Math.hypot(...base[0]!);
    for (const { at, i, j, down } of spots) {
      const chance = [rand(), rand()], k = (((i + j) % m) + m) % m, turn = p.turn === 'alternate' ? k : p.turn === 'random' ? Math.floor(chance[0]! * m) : 0, mirrored = p.mirror === 'alternate' ? (i + j) % 2 !== 0 : p.mirror === 'random' && chance[1]! < 0.5;
      if (at[0] + outer < b.x0 || at[0] - outer > b.x1 || at[1] + outer < b.y0 || at[1] - outer > b.y1) continue;
      for (const pts of tile(down, turn, mirrored, shape === 'square' && n % 2 === 1 && (i + j) % 2 !== 0)) out.push({ pts: pts.map(([x, y]) => [x + at[0], y + at[1]]), closed: false, pen: p.pen });
      // each edge once: the far ones belong to the neighbours
      if (p.edges) base.forEach((c, e) => { if (shape === 'triangle' ? down : e >= m / 2) return; const d = base[(e + 1) % m]!; out.push({ pts: [add(c, at), add(d, at)], closed: false, pen: p.pen }); });
    }
    return clipToBox(joinPaths(out), b);
  },
});
/** Where two lines cross, with how far along each, counted in steps. */
function meetings(u: Step[], v: Step[]): { p: XY; i: number; j: number }[] {
  const out: { p: XY; i: number; j: number }[] = [];
  for (let i = 1; i < u.length; i++) for (let j = 1; j < v.length; j++) {
    const a = u[i - 1]!.p, r = sub(u[i]!.p, a), c = v[j - 1]!.p, q = sub(v[j]!.p, c), k = cross(r, q);
    if (Math.abs(k) < 1e-12) continue;
    const o = sub(c, a), t = cross(o, q) / k, w = cross(o, r) / k;
    if (t >= 0 && t < 1 && w >= 0 && w < 1) out.push({ p: add(a, r, t), i: i - 1 + t, j: j - 1 + w });
  }
  return out;
}
