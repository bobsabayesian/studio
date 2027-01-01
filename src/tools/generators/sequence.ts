import { arcPts, assertSize, type Path, type XY } from '../../geo/paths';
import { FACES, textWidth, write } from '../../geo/strokefont';
import { choice, deg, generator, mm, num, pen, point, text, toggle } from '../contract';

export interface Sequence { start: number; op: string; step: number; count: number; decimals: number; before: string; after: string; every: number; blank: string; own: string }
/** The labels, '' where one is left out. "3,7" in `blank` leaves out the third and seventh; "5=Start" in `own` puts words in place of the fifth. */
export function sequenceOf(p: Sequence): string[] {
  const blank = new Set(p.blank.split(/[\s,;]+/).filter(Boolean).map(Number)), own = new Map(p.own.split(/[\n;]/).flatMap((l): [number, string][] => { const m = /^\s*(\d+)\s*[=:]\s?(.*)$/.exec(l); return m ? [[Number(m[1]), m[2]!.trim()]] : []; }));
  return Array.from({ length: Math.round(p.count) }, (_, i) => {
    if (own.has(i + 1)) return own.get(i + 1)!;
    if (blank.has(i + 1) || i % Math.round(p.every)) return '';
    const v = p.op === 'times' ? p.start * p.step ** i : p.start + p.step * i, s = Math.abs(v) >= 1e15 ? v.toExponential(2) : v.toFixed(Math.round(p.decimals));
    return p.before + (Number(s) === 0 ? s.replace('-', '') : s) + p.after;
  });
}

const along = (p: Record<string, unknown>) => p.layout !== 'grid', grid = (p: Record<string, unknown>) => p.layout === 'grid', arc = (p: Record<string, unknown>) => p.layout === 'arc';
export const textSequence = generator({
  id: 'text-sequence', version: 1, name: 'Text Sequence', category: 'Layouts', seeded: false,
  description: 'Numbered labels that count up by a rule, set on a line, a grid or an arc.', keywords: 'numbers labels count scale ruler counting table letters text',
  params: {
    start: num('First number', 0, -1e6, 1e6, 0.01), op: choice('Then', 'add', [['add', 'Add'], ['times', 'Multiply by']]), step: num('This much', 5, -1e5, 1e5, 0.01), count: num('Labels', 13, 1, 2000), decimals: num('Decimals', 0, 0, 6),
    before: text('Before each', '', { max: 20 }), after: text('After each', '', { max: 20 }), every: num('Show one in', 1, 1, 50), blank: text('Leave out', '', { max: 500, hint: 'Which ones, such as 3, 7' }), own: text('Your own words', '', { max: 5000, lines: true, hint: '5=Start puts Start in place of the fifth' }),
    layout: choice('Set on', 'line', [['line', 'A line'], ['grid', 'A grid'], ['arc', 'An arc']]), space: mm('Spacing', 13, 0.5, 500, 0.5, { when: (p) => !arc(p) }), turn: deg('Direction', 0, -180, 180, 1, { when: (p) => p.layout === 'line' }), cols: num('Across', 5, 1, 200, 1, undefined, { when: grid }), rowSpace: mm('Row spacing', 12, 0.5, 500, 0.5, { when: grid }),
    radius: mm('Radius', 70, 2, 1000, 0.5, { when: arc }), from: deg('Starts at', -135, -360, 360, 1, { when: arc, hint: '0 is straight up' }), sweep: deg('Goes round', 270, -360, 360, 1, { when: arc }), upright: toggle('Keep letters level', false, { when: (p) => arc(p) || (p.layout === 'line' && !!p.turn) }),
    size: mm('Letter height', 4, 0.5, 200, 0.1), face: choice('Letters', 'sans', FACES), ticks: mm('Tick marks', 3, 0, 50, 0.5, { when: along }), line: toggle('Draw the line', true, { when: along }), at: point('Middle'), pen: pen(),
  },
  thumb: { params: { layout: 'arc', radius: 44, size: 7, count: 9, step: 1 } },
  run(p, ctx): Path[] {
    const labels = sequenceOf(p), n = labels.length, c: XY = [ctx.centre[0] + p.at[0], ctx.centre[1] + p.at[1]], out: Path[] = [], ink = p.pen, rad = Math.PI / 180;
    assertSize(labels.join('').length * 20 + n);
    if (p.layout === 'grid') {
      const cols = Math.min(n, Math.round(p.cols)), rows = Math.ceil(n / cols);
      labels.forEach((t, i) => out.push(...write(t, [c[0] + ((i % cols) - (cols - 1) / 2) * p.space, c[1] + (Math.floor(i / cols) - (rows - 1) / 2) * p.rowSpace], { size: p.size, pen: ink, face: p.face, align: 'middle', stand: 'middle' })));
      return out;
    }
    const gap = p.size * 0.5;
    // a full turn has one place fewer to fill, as its ends meet
    const full = Math.abs(p.sweep) >= 360, spot = (i: number): { q: XY; a: number } => {
      if (p.layout === 'line') { const a = p.turn * rad, d = (i - (n - 1) / 2) * p.space; return { q: [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d], a: a - Math.PI / 2 }; }
      const a = (p.from - 90 + (n > 1 ? (p.sweep * i) / (full ? n : n - 1) : 0)) * rad;
      return { q: [c[0] + Math.cos(a) * p.radius, c[1] + Math.sin(a) * p.radius], a };
    };
    labels.forEach((t, i) => {
      const { q, a } = spot(i), dx = Math.cos(a), dy = Math.sin(a), tick = t ? p.ticks : p.ticks / 2;
      if (p.ticks > 0) out.push({ pts: [q, [q[0] + dx * tick, q[1] + dy * tick]], closed: false, pen: ink });
      if (!t) return;
      // level letters need more room where they stand side on
      const w = textWidth(t, p.size, p.face), off = p.ticks + gap + (p.upright ? (Math.abs(dx) * w + Math.abs(dy) * p.size) / 2 : p.size / 2);
      out.push(...write(t, [q[0] + dx * off, q[1] + dy * off], { size: p.size, pen: ink, face: p.face, align: 'middle', stand: 'middle', turn: p.upright ? 0 : a / rad + 90 }));
    });
    if (p.line && n > 1) {
      if (p.layout === 'line') out.push({ pts: [spot(0).q, spot(n - 1).q], closed: false, pen: ink });
      else { const a = (p.from - 90) * rad, pts = arcPts(c[0], c[1], p.radius, a, a + p.sweep * rad); out.push(full ? { pts: pts.slice(0, -1), closed: true, pen: ink } : { pts, closed: false, pen: ink }); }
    }
    return out;
  },
});
