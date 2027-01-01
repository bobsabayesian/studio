import { hatch } from '../../geo/hatch';
import { arcPts, assertSize, circlePts, ToolError, type Path, type XY } from '../../geo/paths';
import { FACES, textWidth, write } from '../../geo/strokefont';
import { areaOf, areaParams } from '../area';
import { choice, generator, mm, num, pen, text, toggle } from '../contract';
import { readNumber, readTable } from '../table';

/** Round numbers that take in the whole range: 0, 20, 40… */
export function roundTicks(lo: number, hi: number, about = 5): number[] {
  if (!(hi > lo)) { const pad = Math.abs(hi) || 1; return roundTicks(Math.min(lo, 0), hi > 0 ? hi : lo + pad, about); }
  const raw = (hi - lo) / about, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * ten).find((s) => s >= raw * 0.999)!, from = Math.floor(lo / step + 1e-9), to = Math.ceil(hi / step - 1e-9);
  return Array.from({ length: to - from + 1 }, (_, i) => +((from + i) * step).toPrecision(12));
}
const show = (v: number) => (Math.abs(v) >= 1e6 || (v && Math.abs(v) < 1e-4) ? v.toExponential(1) : String(v));
const heads = (p: Record<string, unknown>) => readTable(String(p.table)).head, notRadial = (p: Record<string, unknown>) => p.chart !== 'radial';
const SAMPLE = 'Month,Rain,Sun\nJan,78,58\nFeb,61,80\nMar,66,123\nApr,54,165\nMay,57,202\nJun,62,196\nJul,67,212\nAug,71,198\nSep,63,148\nOct,83,111\nNov,85,68\nDec,88,50';

export const dataChart = generator({
  id: 'data', version: 1, name: 'Data', category: 'Layouts', seeded: false,
  description: 'A table of numbers, pasted or from a CSV file, drawn as a chart.', keywords: 'chart graph bar line area scatter radial csv spreadsheet plot table statistics',
  params: {
    ...areaParams, height: { ...areaParams.height, default: 55 }, table: text('Table', SAMPLE, { table: true, max: 200_000, hint: 'Paste from a spreadsheet, or type with commas between cells' }),
    chart: choice('Chart', 'bar', [['bar', 'Bars'], ['line', 'Lines'], ['area', 'Areas'], ['scatter', 'Dots'], ['radial', 'Round']]), labels: num('Names from', 1, 1, 200, 1, undefined, { names: heads, hint: 'For dots, how far across each one is' }), first: num('Values from', 2, 1, 200, 1, undefined, { names: heads }), series: num('Columns of values', 1, 1, 12, 1, undefined, { hint: 'Counting on from that one' }),
    title: text('Title', '', { max: 80 }), zero: toggle('Start at zero', true, { when: (p) => p.chart === 'line' || p.chart === 'scatter' }), axes: toggle('Scale and names', true), rules: toggle('Lines across', true, { when: notRadial }), values: toggle('Write the values', false, { when: (p) => p.chart === 'bar' || p.chart === 'line' }),
    bar: num('Bar width', 70, 5, 100, 1, '%', { when: (p) => p.chart === 'bar' || p.chart === 'radial' }), shade: mm('Shading spacing', 1.2, 0, 20, 0.1, { hint: '0 for none', when: (p) => p.chart !== 'line' && p.chart !== 'scatter' }), dot: mm('Dot size', 2, 0, 20, 0.1, { when: (p) => p.chart === 'line' || p.chart === 'scatter' }), hole: num('Hole in the middle', 25, 0, 90, 1, '%', { when: (p) => p.chart === 'radial' }),
    size: mm('Letter height', 2.8, 0.5, 30, 0.1), face: choice('Letters', 'sans', FACES), pen: pen('Scale and words'), first_pen: pen('First column', 1), more: toggle('Next pen for each column', true, { when: (p) => (p.series as number) > 1 }),
  },
  thumb: { params: { height: 100, axes: false, table: 'a,3\nb,5\nc,4\nd,7\ne,6\nf,9', shade: 4 } },
  run(p, ctx): Path[] {
    const t = readTable(p.table), b = areaOf(p, ctx), out: Path[] = [], wide = t.head.length, from = Math.round(p.first) - 1, n = Math.min(Math.round(p.series), wide - from), name = Math.min(Math.round(p.labels), wide) - 1;
    if (!t.rows.length) throw new ToolError('The table is empty. Paste some rows into it.');
    if (n < 1) throw new ToolError(`The table has only ${wide} ${wide === 1 ? 'column' : 'columns'}. Choose another for the values.`);
    if (t.rows.length * n > 20_000) throw new ToolError('This table is too long to draw. Use at most 20,000 values.');
    const cells = t.rows.map((r) => Array.from({ length: n }, (_, k) => readNumber(r[from + k]!))), all = cells.flat().filter((v): v is number => v !== null);
    if (!all.length) throw new ToolError(`“${t.head[from]}” has no numbers in it. Choose another column for the values.`);
    const start = Math.max(0, ctx.pens.indexOf(p.first_pen)), ink = (k: number) => (p.more && ctx.pens.length ? ctx.pens[(start + k) % ctx.pens.length]! : p.first_pen), s = p.size, say = (w: string, at: XY, o: Partial<Parameters<typeof write>[2]> = {}) => out.push(...write(w, at, { size: s, pen: p.pen, face: p.face, ...o }));
    const line = (pts: XY[], q = p.pen, closed = false) => out.push({ pts, closed, pen: q });
    const shade = (poly: XY[], k: number) => { if (p.shade > 0) for (const pts of hatch([poly], false, p.shade, 45 + 90 * (k % 2) + 20 * Math.floor(k / 2))) line(pts, ink(k)); };
    let top = b.y0;
    if (p.title) { say(p.title, [b.x0, top], { size: s * 1.8, stand: 'top', fit: b.x1 - b.x0 }); top += s * 1.8 * 1.9; }
    if (n > 1 && p.axes) { let x = b.x0; for (let k = 0; k < n; k++) { line([[x, top + s / 2], [x + s * 2, top + s / 2]], ink(k)); say(t.head[from + k]!, [x + s * 2.6, top], { stand: 'top' }); x += s * 4.5 + textWidth(t.head[from + k]!, s, p.face); } top += s * 2.4; }

    if (p.chart === 'radial') {
      const hi = Math.max(...all), rows = cells.length, label = p.axes ? s * 1.6 : 0, R = Math.min(b.x1 - b.x0, b.y1 - top) / 2 - label - (p.axes ? s : 0), c: XY = [(b.x0 + b.x1) / 2, (top + b.y1) / 2], r0 = (R * p.hole) / 100;
      if (!(R > 1)) throw new ToolError('There is no room for the chart. Make it larger or the letters smaller.');
      if (!(hi > 0)) throw new ToolError('A round chart needs numbers above zero.');
      line(circlePts(c[0], c[1], Math.max(r0, 0.3)), p.pen, true);
      cells.forEach((row, i) => {
        const slot = (2 * Math.PI) / rows, w = (slot * p.bar) / 100 / n;
        row.forEach((v, k) => { if (v === null || v <= 0) return; const a = -Math.PI / 2 + i * slot - (w * n) / 2 + k * w, r = r0 + ((R - r0) * v) / hi, poly = [...arcPts(c[0], c[1], r, a, a + w), ...(r0 > 0.3 ? arcPts(c[0], c[1], r0, a + w, a) : [c])]; line(poly, ink(k), true); shade(poly, k); });
        if (p.axes && slot * (R + label) > s * 1.1) { const a = -Math.PI / 2 + i * slot, deg = (a * 180) / Math.PI + 90, under = Math.sin(a) > 0.1; say(t.rows[i]![name]!, [c[0] + Math.cos(a) * (R + label), c[1] + Math.sin(a) * (R + label)], { align: 'middle', stand: 'middle', turn: under ? deg + 180 : deg, fit: slot * (R + label) * 0.95 }); }
      });
      return out;
    }
    const scatter = p.chart === 'scatter', across = scatter ? t.rows.map((r) => readNumber(r[name]!)) : null, seen = across?.filter((v): v is number => v !== null) ?? [], zero = p.chart === 'bar' || p.chart === 'area' || p.zero;
    if (scatter && !seen.length) throw new ToolError(`“${t.head[name]}” has no numbers in it. Dots need a number for how far across they are.`);
    const ticks = roundTicks(zero ? Math.min(0, ...all) : Math.min(...all), zero ? Math.max(0, ...all) : Math.max(...all)), lo = ticks[0]!, hi = ticks[ticks.length - 1]!, xt = scatter ? roundTicks(Math.min(...seen), Math.max(...seen)) : [];
    const left = b.x0 + (p.axes ? Math.max(...ticks.map((v) => textWidth(show(v), s, p.face))) + s : 0), low = b.y1 - (p.axes ? s * 2.2 : 0), high = top + (p.values ? s * 1.8 : p.axes ? s * 0.5 : 0);
    if (!(b.x1 - left > 5) || !(low - high > 5)) throw new ToolError('There is no room for the chart. Make it larger or the letters smaller.');
    const y = (v: number) => low - ((v - lo) / (hi - lo)) * (low - high), slot = (b.x1 - left) / cells.length, x = scatter ? (i: number) => left + ((across![i]! - xt[0]!) / (xt[xt.length - 1]! - xt[0]!)) * (b.x1 - left) : (i: number) => left + (i + 0.5) * slot;
    assertSize(cells.length * n * 30);
    for (const v of ticks) { if (p.rules && v !== 0) line([[left, y(v)], [b.x1, y(v)]]); else if (p.axes && v !== 0) line([[left - s * 0.3, y(v)], [left, y(v)]]); if (p.axes) say(show(v), [left - s * 0.7, y(v)], { align: 'right', stand: 'middle' }); }
    line([[left, high], [left, low]]); line([[left, lo <= 0 && hi >= 0 ? y(0) : low], [b.x1, lo <= 0 && hi >= 0 ? y(0) : low]]);
    if (p.axes) {
      if (scatter) xt.forEach((v, i) => say(show(v), [left + (i / (xt.length - 1)) * (b.x1 - left), low + s], { align: i === xt.length - 1 ? 'right' : 'middle', stand: 'top' }));
      else {
        // as many names as fit without running into each other
        const room = Math.max(...t.rows.map((r) => textWidth(r[name]!.slice(0, 24), s, p.face))) + s, every = Math.max(1, Math.ceil(room / slot));
        t.rows.forEach((r, i) => { if (i % every === 0) say(r[name]!.slice(0, 24), [x(i), low + s], { align: 'middle', stand: 'top', fit: slot * every }); });
      }
    }
    for (let k = 0; k < n; k++) {
      const at = cells.map((r, i) => (r[k] === null || (scatter && across![i] === null) ? null : ([x(i), y(r[k]!)] as XY)));
      if (p.chart === 'bar') {
        const w = (slot * p.bar) / 100 / n;
        at.forEach((q, i) => { if (!q || !cells[i]![k]) return; const x0 = q[0] - (w * n) / 2 + k * w, poly: XY[] = [[x0, y(0)], [x0, q[1]], [x0 + w, q[1]], [x0 + w, y(0)]]; line(poly, ink(k), true); shade(poly, k); if (p.values) say(show(cells[i]![k]!), [x0 + w / 2, cells[i]![k]! < 0 ? q[1] + s * 0.5 : q[1] - s * 0.5], { align: 'middle', stand: cells[i]![k]! < 0 ? 'top' : 'base', fit: w * 1.3 }); });
        continue;
      }
      if (!scatter) {
        // a gap in the numbers is a gap in the line
        const runs: XY[][] = [[]];
        for (const q of at) if (q) runs[runs.length - 1]!.push(q); else if (runs[runs.length - 1]!.length) runs.push([]);
        for (const r of runs) { if (r.length > 1) line(r, ink(k)); if (p.chart === 'area' && r.length > 1) { const poly: XY[] = [[r[0]![0], y(0)], ...r, [r[r.length - 1]![0], y(0)]]; line([r[0]!, poly[0]!], ink(k)); line([r[r.length - 1]!, poly[poly.length - 1]!], ink(k)); shade(poly, k); } }
      }
      at.forEach((q, i) => { if (!q) return; if (p.chart !== 'area' && p.dot > 0) line(circlePts(q[0], q[1], p.dot / 2), ink(k), true); if (p.values && p.chart === 'line') say(show(cells[i]![k]!), [q[0], q[1] - p.dot / 2 - s * 0.5], { align: 'middle' }); });
    }
    return out;
  },
});
