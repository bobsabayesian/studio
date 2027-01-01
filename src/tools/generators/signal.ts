import { arcPts, assertSize, circlePts, ToolError, type Path, type XY } from '../../geo/paths';
import { textWidth, write } from '../../geo/strokefont';
import { areaOf, areaParams } from '../area';
import { choice, generator, mm, num, pen, text, toggle } from '../contract';

/** A part's symbol, in grid steps from the corner of the space it takes; `pins` are on the edge of that space, each with the way its wire leaves. */
interface Part { code: string; w: number; h: number; pins: { at: XY; out: XY }[]; draw: () => { pts: XY[]; closed?: boolean }[]; value: (r: () => number) => string }
const L: XY = [-1, 0], R: XY = [1, 0], U: XY = [0, -1], D: XY = [0, 1];
const two = (code: string, draw: Part['draw'], value: Part['value']): Part => ({ code, w: 4, h: 2, pins: [{ at: [0, 1], out: L }, { at: [4, 1], out: R }], draw, value });
const ends = (a: number, b: number): { pts: XY[] }[] => [{ pts: [[0, 1], [a, 1]] }, { pts: [[b, 1], [4, 1]] }];
const E = ['10', '22', '33', '47', '68', '100', '220', '330', '470'], pick = <T>(list: readonly T[], r: () => number): T => list[Math.floor(r() * list.length)]!;
const PARTS: Record<string, Part> = {
  resistor: two('R', () => [{ pts: [[0, 1], [0.8, 1], [1, 0.5], [1.4, 1.5], [1.8, 0.5], [2.2, 1.5], [2.6, 0.5], [3, 1.5], [3.2, 1], [4, 1]] }], (r) => pick(E, r) + pick(['', 'k', 'k'], r)),
  capacitor: two('C', () => [...ends(1.8, 2.2), { pts: [[1.8, 0.2], [1.8, 1.8]] }, { pts: [[2.2, 0.2], [2.2, 1.8]] }], (r) => pick(E, r) + pick(['n', 'p', 'µ'], r)),
  inductor: two('L', () => [{ pts: [[0, 1], [0.8, 1], ...[1.1, 1.7, 2.3, 2.9].flatMap((x) => arcPts(x, 1, 0.3, Math.PI, 2 * Math.PI, 0.02)), [4, 1]] }], (r) => pick(E, r) + 'µ'),
  diode: two('D', () => [...ends(1.4, 2.6), { pts: [[1.4, 0.4], [2.6, 1], [1.4, 1.6]], closed: true }, { pts: [[2.6, 0.4], [2.6, 1.6]] }], (r) => `1N${4001 + Math.floor(r() * 7)}`),
  lamp: two('LED', () => [...ends(1.4, 2.6), { pts: [[1.4, 0.4], [2.6, 1], [1.4, 1.6]], closed: true }, { pts: [[2.6, 0.4], [2.6, 1.6]] }, { pts: [[2.1, 0.35], [2.6, -0.1]] }, { pts: [[2.6, 0.35], [3.1, -0.1]] }], (r) => pick(['RED', 'GRN', 'AMB'], r)),
  switch: two('S', () => [...ends(1.1, 2.9), { pts: circlePts(1.25, 1, 0.15, 0.01), closed: true }, { pts: circlePts(2.75, 1, 0.15, 0.01), closed: true }, { pts: [[1.36, 0.9], [2.7, 0.3]] }], () => 'SPST'),
  transistor: { code: 'Q', w: 3, h: 4, pins: [{ at: [0, 2], out: L }, { at: [2, 0], out: U }, { at: [2, 4], out: D }], draw: () => [{ pts: circlePts(1.6, 2, 1.25, 0.01), closed: true }, { pts: [[0, 2], [1.2, 2]] }, { pts: [[1.2, 1.2], [1.2, 2.8]] }, { pts: [[1.2, 1.7], [2, 1.2], [2, 0]] }, { pts: [[1.2, 2.3], [2, 2.8], [2, 4]] }, { pts: [[1.55, 2.72], [1.85, 2.71], [1.7, 2.43]] }], value: (r) => pick(['BC547', '2N3904', 'BC557'], r) },
};
const chip = (rows: number, name: string): Part => {
  const h = rows * 2, pins = Array.from({ length: rows }, (_, i) => i * 2 + 1);
  return { code: 'U', w: 7, h, pins: [...pins.map((y) => ({ at: [0, y] as XY, out: L })), ...pins.map((y) => ({ at: [7, y] as XY, out: R }))], draw: () => [{ pts: [[1, 0], [6, 0], [6, h], [1, h]], closed: true }, { pts: arcPts(3.5, 0, 0.5, Math.PI, 0, 0.01) }, ...pins.flatMap((y) => [{ pts: [[0, y], [1, y]] as XY[] }, { pts: [[6, y], [7, y]] as XY[] }])], value: () => name };
};
/** Turned a quarter: across becomes down. */
const upright = (q: Part): Part => { const t = ([x, y]: XY): XY => [q.h - y, x]; const o = ([x, y]: XY): XY => [-y || 0, x]; return { ...q, w: q.h, h: q.w, pins: q.pins.map((a) => ({ at: t(a.at), out: o(a.out) })), draw: () => q.draw().map((l) => ({ ...l, pts: l.pts.map(t) })) }; };
const SETS: Record<string, string[]> = { mixed: ['resistor', 'resistor', 'capacitor', 'capacitor', 'diode', 'inductor', 'transistor', 'lamp', 'switch', 'chip'], digital: ['chip', 'chip', 'resistor', 'capacitor', 'lamp'], analogue: ['resistor', 'resistor', 'capacitor', 'inductor', 'transistor', 'transistor', 'diode'] };

export interface Board { w: number; h: number; parts: { part: Part; x: number; y: number; name: string; value: string }[]; wires: XY[][]; loose: { at: XY; out: XY }[] }
/** Parts set out on a grid, and wires between them that keep to free corners of it: no wire meets a part or another wire. */
export function wireUp(w: number, h: number, p: { density: number; set: string; labels: boolean }, r: () => number): Board {
  const used = new Uint8Array((w + 1) * (h + 1)), at = (x: number, y: number) => y * (w + 1) + x, parts: Board['parts'] = [], counts: Record<string, number> = {}, head = p.labels ? 2 : 0;
  const want = Math.round(((w * h) / 60) * (p.density / 100)), set = SETS[p.set]!;
  for (let go = 0; go < want * 25 && parts.length < want; go++) {
    const kind = pick(set, r), rows = 3 + Math.floor(r() * 4);
    let part = kind === 'chip' ? chip(rows, pick(['74HC00', '74HC595', 'NE555', 'LM324', '4017', '4093'], r)) : PARTS[kind]!;
    if (kind !== 'chip' && kind !== 'transistor' && r() < 0.4) part = upright(part);
    // the space round a part is kept for wires, and above it for its name
    const x = 2 + Math.floor(r() * (w - part.w - 3)), y = 2 + head + Math.floor(r() * (h - part.h - 3 - head));
    if (x < 2 || y < 2 + head || x + part.w > w - 2 || y + part.h > h - 2) continue;
    let free = true;
    for (let j = y - 2 - head; free && j <= y + part.h + 2; j++) for (let i = x - 2; i <= x + part.w + 2; i++) if (used[at(Math.max(0, Math.min(w, i)), Math.max(0, Math.min(h, j)))]) { free = false; break; }
    if (!free) continue;
    for (let j = y - head; j <= y + part.h; j++) for (let i = x; i <= x + part.w; i++) used[at(i, j)] = 1;
    counts[part.code] = (counts[part.code] ?? 0) + 1;
    parts.push({ part, x, y, name: `${part.code}${counts[part.code]}`, value: part.value(r) });
  }
  const pins = parts.flatMap((q, k) => q.part.pins.map((a) => ({ k, at: [q.x + a.at[0], q.y + a.at[1]] as XY, out: a.out }))), open = new Set(pins.map((_, i) => i)), wires: XY[][] = [];
  // the shortest joins first, so they do not get boxed in by long ones
  const pairs = pins.flatMap((a, i) => pins.slice(i + 1).flatMap((b, j) => (a.k === b.k ? [] : [{ i, j: i + 1 + j, d: Math.abs(a.at[0] - b.at[0]) + Math.abs(a.at[1] - b.at[1]) + r() * 8 }])).sort((a2, b2) => a2.d - b2.d).slice(0, 8)).sort((a, b) => a.d - b.d);
  const DIR = [R, D, L, U], best = new Int32Array((w + 1) * (h + 1) * 4), from = new Int32Array(best.length);
  for (const { i, j, d } of pairs) {
    if (!open.has(i) || !open.has(j)) continue;
    const a = pins[i]!, b = pins[j]!, s: XY = [a.at[0] + a.out[0], a.at[1] + a.out[1]], t: XY = [b.at[0] + b.out[0], b.at[1] + b.out[1]];
    if (used[at(...s)] || used[at(...t)]) continue;
    const room = 10, x0 = Math.max(1, Math.min(s[0], t[0]) - room), x1 = Math.min(w - 1, Math.max(s[0], t[0]) + room), y0 = Math.max(1, Math.min(s[1], t[1]) - room), y1 = Math.min(h - 1, Math.max(s[1], t[1]) + room);
    for (let y = y0; y <= y1; y++) best.fill(1e9, at(x0, y) * 4, at(x1, y) * 4 + 4);
    // cheapest first, where a turn costs as much as three steps
    const first = DIR.findIndex((q) => q[0] === a.out[0] && q[1] === a.out[1]), last = DIR.findIndex((q) => q[0] === -b.out[0] && q[1] === -b.out[1]), todo: number[][] = [[at(...s) * 4 + first]];
    best[at(...s) * 4 + first] = 0; from[at(...s) * 4 + first] = -1;
    let end = -1;
    for (let c = 0; c < todo.length && end < 0 && c < d * 3 + 60; c++) for (const q of todo[c] ?? []) {
      if (best[q]! < c) continue;
      const way = q % 4, n = (q - way) / 4, x = n % (w + 1), y = (n - x) / (w + 1);
      if (x === t[0] && y === t[1] && way === last) { end = q; break; }
      for (let v = 0; v < 4; v++) {
        if (v === (way + 2) % 4) continue;
        const e = DIR[v]!, turn = v !== way;
        // a turn is made on the spot, and then the wire goes on
        const nx = turn ? x : x + e[0], ny = turn ? y : y + e[1], m = at(nx, ny), cost = c + (turn ? 3 : 1);
        if (nx < x0 || ny < y0 || nx > x1 || ny > y1 || used[m] || best[m * 4 + v]! <= cost) continue;
        best[m * 4 + v] = cost; from[m * 4 + v] = q; (todo[cost] ??= []).push(m * 4 + v);
      }
    }
    if (end < 0) continue;
    const line: XY[] = [b.at];
    for (let q = end; q >= 0; q = from[q]!) { const n = Math.floor(q / 4), x = n % (w + 1); used[n] = 1; line.push([x, (n - x) / (w + 1)]); }
    line.push(a.at);
    // a turn leaves the same place twice, and only the corners are kept
    const once = line.filter((q, k) => !k || q[0] !== line[k - 1]![0] || q[1] !== line[k - 1]![1]);
    wires.push(once.filter((q, k) => { const o = once[k - 1], n = once[k + 1]; return !o || !n || (q[0] - o[0]) * (n[1] - q[1]) !== (q[1] - o[1]) * (n[0] - q[0]); }));
    open.delete(i); open.delete(j);
  }
  return { w, h, parts, wires, loose: [...open].map((i) => pins[i]!) };
}

export const signalFlow = generator({
  id: 'signal-flow', version: 1, name: 'Signal Flow', category: 'Layouts', seeded: true,
  description: 'An invented circuit: parts on a grid with wires that find their way between them.', keywords: 'circuit schematic electronics pcb wires routing traces chip board diagram',
  params: {
    ...areaParams, style: choice('Style', 'schematic', [['schematic', 'Circuit diagram'], ['board', 'Circuit board']]), set: choice('Parts', 'mixed', [['mixed', 'A mixture'], ['digital', 'Mostly chips'], ['analogue', 'No chips']]), grid: mm('Grid', 3, 0.8, 30, 0.1), density: num('How full', 70, 5, 100, 1, '%'),
    labels: toggle('Names of parts', true), values: toggle('Values of parts', false, { when: (p) => !!p.labels }), border: toggle('Drawing border', true), title: text('Title', 'Signal Flow', { max: 60, when: (p) => !!p.border }), pen: pen('Parts'), wire: pen('Wires', 0), word: pen('Words and border', 0),
  },
  thumb: { params: { grid: 3.2, labels: false, border: false, density: 100 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), g = p.grid, pad = p.border ? Math.min(6, (b.x1 - b.x0) * 0.04) : 0, foot = p.border ? pad * 2 : 0, w = Math.floor((b.x1 - b.x0 - 2 * pad) / g), h = Math.floor((b.y1 - b.y0 - 2 * pad - foot) / g), out: Path[] = [];
    if (w < 9 || h < 9) throw new ToolError('There is no room for a circuit. Use a finer grid or a larger area.');
    if (w * h > 60_000) throw new ToolError('The grid is too fine for this area. Make it coarser.');
    const made = wireUp(w, h, p, ctx.random()), ox = (b.x0 + b.x1 - w * g) / 2, oy = b.y0 + pad + (b.y1 - b.y0 - 2 * pad - foot - h * g) / 2, to = ([x, y]: XY): XY => [ox + x * g, oy + y * g], board = p.style === 'board';
    assertSize(made.parts.length * 200);
    for (const q of made.parts) {
      const t = ([x, y]: XY): XY => to([q.x + x, q.y + y]);
      if (board) {
        // a board shows each part's outline and its pads
        const side = q.part.code === 'U' ? 1 : 0.7, tall = q.part.h > q.part.w && q.part.code !== 'U', [x0, x1, y0, y1] = tall ? [0.3, q.part.w - 0.3, side, q.part.h - side] : [side, q.part.w - side, q.part.code === 'U' ? 0 : 0.3, q.part.h - (q.part.code === 'U' ? 0 : 0.3)];
        out.push(q.part.code === 'Q' ? { pts: circlePts(...t([1.6, 2]), 1.25 * g), closed: true, pen: p.pen } : { pts: [t([x0, y0]), t([x1, y0]), t([x1, y1]), t([x0, y1])], closed: true, pen: p.pen });
        for (const a of q.part.pins) { const c = t(a.at); out.push({ pts: circlePts(c[0], c[1], 0.38 * g), closed: true, pen: p.pen }, { pts: circlePts(c[0], c[1], 0.16 * g), closed: true, pen: p.pen }); }
      } else for (const l of q.part.draw()) out.push({ pts: l.pts.map(t), closed: !!l.closed, pen: p.pen });
      if (p.labels) { const word = p.values ? `${q.name} ${q.value}` : q.name; out.push(...write(word, t([q.part.w / 2, -0.45]), { size: g * 0.8, pen: p.word, align: 'middle', fit: (q.part.w + 1.5) * g })); }
    }
    for (const l of made.wires) {
      // a board's traces cut their corners
      const pts = board ? l.flatMap((q, i): XY[] => { const a = l[i - 1], c = l[i + 1]; if (!a || !c) return [q]; const near = (v: XY): XY => { const d = Math.hypot(v[0] - q[0], v[1] - q[1]); return [q[0] + ((v[0] - q[0]) / d) * 0.45, q[1] + ((v[1] - q[1]) / d) * 0.45]; }; return [near(a), near(c)]; }) : l;
      // a trace starts at the rim of its pad
      if (board) for (const [e, n] of [[0, 1], [pts.length - 1, pts.length - 2]] as const) { const a = pts[e]!, c = pts[n]!, d = Math.hypot(c[0] - a[0], c[1] - a[1]); if (d > 0.4) pts[e] = [a[0] + ((c[0] - a[0]) / d) * 0.38, a[1] + ((c[1] - a[1]) / d) * 0.38]; }
      out.push({ pts: pts.map(to), closed: false, pen: p.wire });
    }
    // pins left over end in an open ring
    if (!board) for (const q of made.loose) { const c = to([q.at[0] + q.out[0] * 0.2, q.at[1] + q.out[1] * 0.2]); out.push({ pts: circlePts(c[0], c[1], 0.2 * g), closed: true, pen: p.wire }); }
    if (p.border) {
      const box = (d: number): Path => ({ pts: [[b.x0 + d, b.y0 + d], [b.x1 - d, b.y0 + d], [b.x1 - d, b.y1 - d], [b.x0 + d, b.y1 - d]], closed: true, pen: p.word }), s = pad * 0.5, line = (...pts: XY[]) => out.push({ pts, closed: false, pen: p.word }), cols = Math.max(2, Math.round((b.x1 - b.x0) / 45)), rows = Math.max(2, Math.round((b.y1 - b.y0) / 45));
      out.push(box(0), box(pad));
      for (let i = 0; i < cols; i++) { const u = (b.x1 - b.x0) / cols, x = b.x0 + i * u; for (const y of [b.y0, b.y1 - pad]) { if (i) line([x, y], [x, y + pad]); out.push(...write(String(i + 1), [x + u / 2, y + pad / 2], { size: s, pen: p.word, align: 'middle', stand: 'middle' })); } }
      for (let j = 0; j < rows; j++) { const u = (b.y1 - b.y0) / rows, y = b.y0 + j * u; for (const x of [b.x0, b.x1 - pad]) { if (j) line([x, y], [x + pad, y]); out.push(...write(String.fromCharCode(65 + (j % 26)), [x + pad / 2, y + u / 2], { size: s, pen: p.word, align: 'middle', stand: 'middle' })); } }
      if (p.title) { const wide = Math.min((b.x1 - b.x0) / 2, textWidth(p.title, s * 1.2) + pad * 2), x = b.x1 - pad - wide, y = b.y1 - pad - foot * 0.9; line([x, b.y1 - pad], [x, y], [b.x1 - pad, y]); out.push(...write(p.title, [x + wide / 2, y + (foot * 0.9) / 2], { size: s * 1.2, pen: p.word, align: 'middle', stand: 'middle', fit: wide - pad })); }
    }
    return out;
  },
});
