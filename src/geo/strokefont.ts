// Letters a pen draws with single lines. After hike-plot/src/export/strokefont.ts.
import { SANS, SCRIPT, SERIF } from './hersheyData';
import type { Path, XY } from './paths';

export type Face = 'sans' | 'serif' | 'script';
export const FACES = [['sans', 'Plain'], ['serif', 'Serif'], ['script', 'Script']] as const;
const SETS: Record<Face, string[]> = { sans: SANS, serif: SERIF, script: SCRIPT };
interface Glyph { adv: number; strokes: XY[][] }
const BASELINE = 22, CAP = 21, SPACE = 16;

function parse(row: string): Glyph {
  const bar = row.indexOf('|'), strokes: XY[][] = [];
  for (const tok of row.slice(bar + 1).split(/\s+/)) {
    if (!tok) continue;
    if (tok[0] === 'M') strokes.push([]);
    strokes[strokes.length - 1]!.push((/^[ML]/.test(tok) ? tok.slice(1) : tok).split(',').map(Number) as XY);
  }
  return { adv: 2 * Number(row.slice(0, bar)), strokes };
}
const ring = (cx: number, cy: number, r: number): XY[] => Array.from({ length: 13 }, (_, i): XY => [cx + r * Math.cos((i / 6) * Math.PI), cy + r * Math.sin((i / 6) * Math.PI)]);
const EXTRA: Record<string, Glyph> = {
  '°': { adv: 12, strokes: [ring(6, 5, 3)] }, '·': { adv: 8, strokes: [[[4, 12], [4, 13]]] }, '•': { adv: 12, strokes: [ring(6, 13, 2)] },
  '–': { adv: 24, strokes: [[[2, 13], [22, 13]]] }, '—': { adv: 32, strokes: [[[1, 13], [31, 13]]] }, '×': { adv: 20, strokes: [[[4, 8], [16, 20]], [[16, 8], [4, 20]]] },
  'µ': { adv: 20, strokes: [[[4, 8], [4, 29]], [[4, 18], [5, 21], [7, 22], [10, 22], [12, 21], [15, 18]], [[15, 8], [15, 22]]] },
  'Ω': { adv: 22, strokes: [[[3, 22], [8, 22], [8, 20], [5, 16], [4, 12], [4, 8], [6, 4], [9, 1], [13, 1], [16, 4], [18, 8], [18, 12], [17, 16], [14, 20], [14, 22], [19, 22]]] },
  '£': { adv: 20, strokes: [[[16, 5], [14, 2], [11, 1], [8, 2], [7, 5], [7, 18], [5, 21], [3, 22], [17, 22]], [[4, 12], [13, 12]]] },
  '€': { adv: 20, strokes: [[[17, 4], [15, 2], [12, 1], [9, 2], [6, 6], [5, 11], [6, 17], [9, 21], [12, 22], [15, 21], [17, 19]], [[2, 9], [13, 9]], [[2, 14], [13, 14]]] },
  'ß': { adv: 20, strokes: [[[4, 22], [4, 6], [5, 3], [8, 1], [11, 1], [14, 3], [14, 6], [12, 9], [9, 10], [13, 11], [16, 14], [16, 18], [14, 21], [11, 22], [8, 22]]] },
  'ø': { adv: 20, strokes: [[[8, 8], [5, 10], [4, 14], [4, 16], [5, 20], [8, 22], [11, 22], [14, 20], [16, 16], [16, 14], [14, 10], [11, 8], [8, 8]], [[3, 24], [17, 6]]] },
  'Ø': { adv: 22, strokes: [[[9, 1], [6, 3], [4, 7], [4, 16], [6, 20], [9, 22], [13, 22], [16, 20], [18, 16], [18, 7], [16, 3], [13, 1], [9, 1]], [[3, 24], [19, -1]]] },
};
const SAME: Record<string, string> = { '‘': "'", '’': "'", '“': '"', '”': '"', '−': '–', '…': '...', 'Æ': 'AE', 'æ': 'ae', 'Œ': 'OE', 'œ': 'oe', '\u00a0': ' ', 'ı': 'i', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D' };
/** Accents, as strokes about the middle of a letter; the third number is how far down the accent reaches from a letter's top. */
const MARKS: Record<string, XY[][]> = {
  '\u0300': [[[-4, -6], [1, -2]]], '\u0301': [[[4, -6], [-1, -2]]], '\u0302': [[[-4, -2], [0, -6], [4, -2]]], '\u030c': [[[-4, -6], [0, -2], [4, -6]]],
  '\u0303': [[[-5, -3], [-3, -5], [-1, -5], [1, -3], [3, -3], [5, -5]]], '\u0308': [[[-3, -4], [-3, -3]], [[3, -4], [3, -3]]], '\u030a': [ring(0, -4, 2)], '\u0304': [[[-4, -4], [4, -4]]], '\u0306': [[[-4, -6], [-2, -3], [2, -3], [4, -6]]], '\u0307': [[[0, -4], [0, -3]]], '\u030b': [[[-1, -6], [-4, -2]], [[4, -6], [1, -2]]],
};
const UNDER: Record<string, XY[][]> = { '\u0327': [[[0, 22], [2, 24], [1, 27], [-2, 27]]], '\u0328': [[[3, 22], [1, 25], [2, 27], [4, 27]]], '\u0323': [[[0, 26], [0, 27]]] };
/** shown in place of a letter the set does not have */
const BLANK: Glyph = { adv: 20, strokes: [[[4, 1], [16, 1], [16, 22], [4, 22], [4, 1]]] };

const kept = new Map<string, Glyph>();
function glyph(face: Face, ch: string): Glyph {
  const key = face + ch, have = kept.get(key);
  if (have) return have;
  const code = ch.charCodeAt(0);
  let g: Glyph;
  if (/\s/.test(ch)) g = { adv: SPACE, strokes: [] };
  else if (code > 32 && code < 127) g = parse(SETS[face][code - 33]!);
  else if (EXTRA[ch]) g = EXTRA[ch]!;
  else {
    const [base = '', ...marks] = [...ch.normalize('NFD')], under = base.charCodeAt(0);
    if (marks.length && under > 32 && under < 127) {
      const b = glyph(face, base === 'i' ? 'i' : base), xs = b.strokes.flat().map(([x]) => x), mid = (Math.min(...xs) + Math.max(...xs)) / 2, top = Math.min(...b.strokes.flat().map(([, y]) => y));
      // the accent takes the place of the dot of an i or j
      const body = (base === 'i' || base === 'j') && marks.some((m) => MARKS[m]) ? b.strokes.filter((s) => s.some(([, y]) => y > 7)) : b.strokes, high = body === b.strokes ? top : 8;
      g = { adv: b.adv, strokes: [...body, ...marks.flatMap((m) => (MARKS[m] ?? []).map((s) => s.map(([x, y]): XY => [mid + x, high + y])).concat((UNDER[m] ?? []).map((s) => s.map(([x, y]): XY => [mid + x, y]))))] };
    } else g = BLANK;
  }
  kept.set(key, g);
  return g;
}
const letters = (text: string, face: Face) => [...text.normalize('NFC')].flatMap((c) => [...(SAME[c] ?? c)]).map((c) => glyph(face, c));

/** How wide a line of text is, mm; `size` is the height of a capital. */
export const textWidth = (text: string, size: number, face: Face = 'sans'): number => (letters(text, face).reduce((n, g) => n + g.adv, 0) * size) / CAP;

export interface Write { /** the height of a capital, mm */ size: number; pen: string; face?: Face; /** which part of the text `at` is */ align?: 'left' | 'middle' | 'right'; /** `at` is on the baseline, or the middle of the capitals, or their top */ stand?: 'base' | 'middle' | 'top'; /** degrees, clockwise */ turn?: number; /** made smaller to fit, mm */ fit?: number }
/** One line of text. */
export function write(text: string, [x, y]: XY, o: Write): Path[] {
  const { face = 'sans', align = 'left', stand = 'base', turn = 0 } = o, gs = letters(text, face);
  let k = o.size / CAP;
  const wide = gs.reduce((n, g) => n + g.adv, 0);
  if (o.fit && wide * k > o.fit) k = o.fit / wide;
  const a = (turn * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), up = stand === 'base' ? BASELINE : stand === 'middle' ? BASELINE - CAP / 2 : BASELINE - CAP;
  let at = align === 'left' ? 0 : align === 'middle' ? -wide / 2 : -wide;
  const out: Path[] = [];
  for (const g of gs) {
    for (const st of g.strokes) out.push({ pts: st.map(([u, v]): XY => { const p = (at + u) * k, q = (v - up) * k; return [x + p * c - q * s, y + p * s + q * c]; }), closed: false, pen: o.pen });
    at += g.adv;
  }
  return out.filter((p) => p.pts.length > 1);
}
