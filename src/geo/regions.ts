/** The areas that lines close off between them, whichever lines they are. */
import { drawn, ToolError, type Path, type XY } from './paths';
import { locate, region } from './region';

const SNAP = 0.002;
const MAX_STEPS = 150_000;

/** Every closed-off area, as its outline and the outlines of anything standing free inside it. */
export function enclosed(paths: Path[]): XY[][][] {
  const xs: number[] = [], ys: number[] = [], cells = new Map<string, number[]>();
  /** the number of the corner at this place; places closer than SNAP are one corner */
  const corner = (x: number, y: number): number => {
    const i = Math.round(x / SNAP), j = Math.round(y / SNAP);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const k of cells.get(`${i + di},${j + dj}`) ?? []) if (Math.hypot(xs[k]! - x, ys[k]! - y) <= SNAP) return k;
    xs.push(x); ys.push(y);
    const key = `${i},${j}`, at = cells.get(key);
    if (at) at.push(xs.length - 1); else cells.set(key, [xs.length - 1]);
    return xs.length - 1;
  };
  const steps: { a: number; b: number; at: { t: number; k: number }[] }[] = [];
  for (const p of paths) { const l = drawn(p); for (let i = 1; i < l.length; i++) { const a = corner(...l[i - 1]!), b = corner(...l[i]!); if (a !== b) steps.push({ a, b, at: [] }); } }
  if (steps.length > MAX_STEPS) throw new ToolError('There are too many lines here to find the areas between them.');

  // steps are filed by grid cell; only those that share a cell can meet
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, total = 0;
  for (const s of steps) { for (const k of [s.a, s.b]) { x0 = Math.min(x0, xs[k]!); y0 = Math.min(y0, ys[k]!); x1 = Math.max(x1, xs[k]!); y1 = Math.max(y1, ys[k]!); } total += Math.hypot(xs[s.a]! - xs[s.b]!, ys[s.a]! - ys[s.b]!); }
  const size = Math.max(total / Math.max(1, steps.length), Math.max(x1 - x0, y1 - y0) / 1000, 0.05), grid = new Map<number, number[]>(), wide = Math.ceil((x1 - x0) / size) + 2;
  steps.forEach((s, n) => {
    const ax = xs[s.a]!, ay = ys[s.a]!, bx = xs[s.b]!, by = ys[s.b]!, lo = Math.floor((Math.min(ay, by) - SNAP - y0) / size), hi = Math.floor((Math.max(ay, by) + SNAP - y0) / size);
    for (let j = lo; j <= hi; j++) {
      // the part of the step in this row
      let l = Math.min(ax, bx), r = Math.max(ax, bx);
      if (hi > lo) { const t = [y0 + j * size - SNAP, y0 + (j + 1) * size + SNAP].map((y) => Math.max(0, Math.min(1, (y - ay) / (by - ay)))), q = t.map((v) => ax + (bx - ax) * v); l = Math.min(...q); r = Math.max(...q); }
      for (let i = Math.floor((l - SNAP - x0) / size); i <= Math.floor((r + SNAP - x0) / size); i++) { const k = (j + 1) * wide + i + 1, at = grid.get(k); if (at) at.push(n); else grid.set(k, [n]); }
    }
  });
  const onto = (s: (typeof steps)[number], k: number) => {
    if (k === s.a || k === s.b) return;
    const ax = xs[s.a]!, ay = ys[s.a]!, dx = xs[s.b]! - ax, dy = ys[s.b]! - ay, t = ((xs[k]! - ax) * dx + (ys[k]! - ay) * dy) / (dx * dx + dy * dy);
    if (t > 0 && t < 1 && Math.hypot(ax + t * dx - xs[k]!, ay + t * dy - ys[k]!) <= SNAP) s.at.push({ t, k });
  };
  const met = new Set<number>();
  for (const list of grid.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const m = Math.min(list[i]!, list[j]!), n = Math.max(list[i]!, list[j]!), id = m * steps.length + n;
    if (m === n || met.has(id)) continue;
    met.add(id);
    const s = steps[m]!, q = steps[n]!;
    // an end that rests on the other step is a corner of both; this covers steps lying along each other too
    const before = s.at.length + q.at.length;
    onto(s, q.a); onto(s, q.b); onto(q, s.a); onto(q, s.b);
    if (s.at.length + q.at.length > before || s.a === q.a || s.a === q.b || s.b === q.a || s.b === q.b) continue;
    const ax = xs[s.a]!, ay = ys[s.a]!, dx = xs[s.b]! - ax, dy = ys[s.b]! - ay, px = xs[q.a]!, py = ys[q.a]!, ex = xs[q.b]! - px, ey = ys[q.b]! - py, den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((px - ax) * ey - (py - ay) * ex) / den, u = ((px - ax) * dy - (py - ay) * dx) / den;
    if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
    const k = corner(ax + t * dx, ay + t * dy);
    if (k !== s.a && k !== s.b) s.at.push({ t, k });
    if (k !== q.a && k !== q.b) q.at.push({ t: u, k });
  }

  const next = new Map<number, Set<number>>();
  const link = (a: number, b: number) => { if (a === b) return; for (const [p, q] of [[a, b], [b, a]] as const) { const at = next.get(p); if (at) at.add(q); else next.set(p, new Set([q])); } };
  for (const s of steps) { let last = s.a; for (const { k } of s.at.sort((p, q) => p.t - q.t)) { link(last, k); last = k; } link(last, s.b); }
  // loose ends close nothing off
  const loose = [...next].filter(([, n]) => n.size === 1).map(([k]) => k);
  while (loose.length) { const k = loose.pop()!, n = next.get(k); if (!n || n.size !== 1) continue; const [o] = n; next.delete(k); const at = next.get(o!)!; at.delete(k); if (at.size === 1) loose.push(o!); if (!at.size) next.delete(o!); }

  // walk round every area, always taking the next line round at a corner
  const order = new Map([...next].map(([k, n]) => [k, [...n].sort((p, q) => Math.atan2(ys[p]! - ys[k]!, xs[p]! - xs[k]!) - Math.atan2(ys[q]! - ys[k]!, xs[q]! - xs[k]!))]));
  const group = new Map<number, number>();
  let groups = 0;
  for (const k of next.keys()) { if (group.has(k)) continue; const todo = [k]; group.set(k, groups); while (todo.length) for (const o of next.get(todo.pop()!)!) if (!group.has(o)) { group.set(o, groups); todo.push(o); } groups++; }
  const seen = new Set<string>(), areas: { ring: XY[]; size: number; group: number; holes: XY[][] }[] = [], outer: { ring: XY[]; group: number }[] = [];
  for (const [k, n] of order) for (const o of n) {
    if (seen.has(`${k},${o}`)) continue;
    const ring: XY[] = [];
    let a = k, b = o;
    do { seen.add(`${a},${b}`); ring.push([xs[a]!, ys[a]!]); const round = order.get(b)!, c = round[(round.indexOf(a) + 1) % round.length]!; a = b; b = c; } while (!(a === k && b === o));
    const size = ring.reduce((m, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]!; return m + (x * v - u * y) / 2; }, 0);
    if (size < -1e-6) areas.push({ ring, size: -size, group: group.get(k)!, holes: [] }); else if (size > 1e-6) outer.push({ ring, group: group.get(k)! });
  }
  // a separate figure inside an area is a hole in it: in the smallest area round it
  areas.sort((p, q) => p.size - q.size);
  if (outer.length > 1) {
    const rs = areas.map((a) => region([a.ring], true));
    for (const o of outer) { const [x, y] = o.ring[0]!, i = areas.findIndex((a, k) => a.group !== o.group && locate(rs[k]!, x, y) === 'in'); if (i >= 0) areas[i]!.holes.push(o.ring); }
  }
  return areas.map((a) => [a.ring, ...a.holes]);
}
