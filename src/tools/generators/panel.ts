import { arcPts, circlePts, ToolError, type Path, type XY } from '../../geo/paths';
import { write } from '../../geo/strokefont';
import { areaOf, areaParams } from '../area';
import { choice, generator, num, pen, text, toggle } from '../contract';

export type Kind = 'dial' | 'meter' | 'recorder' | 'knob' | 'switch' | 'lamp' | 'slider' | 'digits';
const SIZES: Record<Kind, [number, number][]> = { dial: [[2, 2], [2, 2], [3, 3]], meter: [[3, 2]], recorder: [[4, 2]], knob: [[1, 1]], switch: [[1, 1]], lamp: [[1, 1]], slider: [[1, 2], [1, 3]], digits: [[2, 1]] };
export interface Place { kind: Kind; x: number; y: number; w: number; h: number }
/** Instruments on a grid of squares, never two in one square. The squares are made as large as they can be. */
export function setOut(W: number, H: number, count: number, weights: Record<Kind, number>, r: () => number): { unit: number; cols: number; rows: number; places: Place[] } {
  const kinds = (Object.keys(SIZES) as Kind[]).filter((k) => weights[k] > 0), sum = kinds.reduce((n, k) => n + weights[k], 0);
  if (!sum) throw new ToolError('Every kind of instrument is set to none. Turn at least one up.');
  const want = Array.from({ length: count }, () => { let v = r() * sum; const kind = kinds.find((k) => (v -= weights[k]) < 0) ?? kinds[0]!, s = SIZES[kind][Math.floor(r() * SIZES[kind].length)]!; return { kind, w: s[0], h: s[1] }; }).sort((a, b) => b.w * b.h - a.w * a.h), squares = want.reduce((n, q) => n + q.w * q.h, 0);
  for (let unit = Math.sqrt((W * H) / squares) * 1.02; unit > 0.4; unit *= 0.965) {
    const cols = Math.floor(W / unit), rows = Math.floor(H / unit);
    if (cols * rows < squares) continue;
    const used = new Uint8Array(cols * rows), places: Place[] = [], order = Array.from({ length: cols * rows }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
    const fits = want.every((q) => {
      const at = order.find((k) => { const x = k % cols, y = (k - x) / cols; if (x + q.w > cols || y + q.h > rows) return false; for (let j = 0; j < q.h; j++) for (let i = 0; i < q.w; i++) if (used[(y + j) * cols + x + i]) return false; return true; });
      if (at === undefined) return false;
      const x = at % cols, y = (at - x) / cols;
      for (let j = 0; j < q.h; j++) for (let i = 0; i < q.w; i++) used[(y + j) * cols + x + i] = 1;
      places.push({ ...q, x, y });
      return true;
    });
    if (fits) return { unit, cols, rows, places };
  }
  throw new ToolError('There is no room for so many instruments. Use fewer or a larger panel.');
}
const WORDS = {
  flight: ['ALT', 'IAS', 'HDG', 'FUEL', 'OIL', 'EGT', 'RPM', 'TRIM', 'FLAP', 'GEAR', 'PITOT', 'NAV', 'COM', 'APU', 'V/S', 'BUS A', 'BUS B', 'ICE', 'MACH', 'CABIN'],
  lab: ['GAIN', 'BIAS', 'FREQ', 'PHASE', 'SCAN', 'TIME', 'VOLTS', 'AMPS', 'TEMP', 'FLUX', 'ZERO', 'RANGE', 'TRIG', 'SYNC', 'OHMS', 'HOLD', 'NULL', 'GATE', 'DRIVE', 'LEVEL'],
  sound: ['GAIN', 'BASS', 'MID', 'TREBLE', 'PAN', 'SEND', 'MUTE', 'SOLO', 'ATTACK', 'DECAY', 'TONE', 'WET', 'DRY', 'CUTOFF', 'RES', 'LFO', 'DRIVE', 'LEVEL', 'CUE', 'PHASE'],
};
const share = (name: string, def: number) => num(name, def, 0, 10);

export const controlPanel = generator({
  id: 'control-panel', version: 1, name: 'Control Panel', category: 'Layouts', seeded: true,
  description: 'A faceplate crowded with dials, meters, switches and lamps.', keywords: 'instruments cockpit dials gauges knobs switches synthesizer machine dashboard',
  params: {
    ...areaParams, theme: choice('From', 'flight', [['flight', 'A cockpit'], ['lab', 'A laboratory'], ['sound', 'A sound desk']]), count: num('Instruments', 60, 1, 600), dial: share('Dials', 4), meter: share('Meters', 2), recorder: share('Chart recorders', 1), digits: share('Number displays', 2), knob: share('Knobs', 5), switch: share('Switches', 5), lamp: share('Lamps', 3), slider: share('Sliders', 2),
    title: text('Nameplate', 'MODEL 7', { max: 40 }), labels: toggle('Labels', true), frames: toggle('Plate round each', false), screws: toggle('Screws', true), pen: pen('Pen'), hands: pen('Hands and traces', 1), word: pen('Words', 0),
  },
  thumb: { params: { count: 12, labels: false, title: '' } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), W = b.x1 - b.x0, H = b.y1 - b.y0, edge = Math.min(W, H) * 0.045, plate = p.title ? Math.min(H * 0.08, 14) : 0, r = ctx.random(), out: Path[] = [], line = (pts: XY[], ink = p.pen, closed = false) => out.push({ pts, closed, pen: ink }), ring = (x: number, y: number, q: number, ink = p.pen) => line(circlePts(x, y, q), ink, true), say = (w: string, at: XY, size: number, fit: number) => out.push(...write(w, at, { size, pen: p.word, align: 'middle', stand: 'middle', fit }));
    const box = (x0: number, y0: number, x1: number, y1: number, q: number, ink = p.pen) => { const c = Math.min(q, (x1 - x0) / 2, (y1 - y0) / 2), h = Math.PI / 2; line(c > 0.05 ? [...arcPts(x1 - c, y0 + c, c, -h, 0), ...arcPts(x1 - c, y1 - c, c, 0, h), ...arcPts(x0 + c, y1 - c, c, h, 2 * h), ...arcPts(x0 + c, y0 + c, c, 2 * h, 3 * h)] : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], ink, true); };
    const { unit: u, cols, rows, places } = setOut(W - 2 * edge, H - 2 * edge - plate, Math.round(p.count), p, r), ox = (b.x0 + b.x1 - cols * u) / 2, oy = b.y0 + edge + plate + (H - 2 * edge - plate - rows * u) / 2, words = WORDS[p.theme], soft = p.theme === 'sound' ? 0.16 : p.theme === 'lab' ? 0 : 0.08;
    box(b.x0, b.y0, b.x1, b.y1, edge * (p.theme === 'lab' ? 0 : 1));
    if (p.screws) for (const x of [b.x0 + edge * 0.55, b.x1 - edge * 0.55]) for (const y of [b.y0 + edge * 0.55, b.y1 - edge * 0.55]) { const q = edge * 0.24, a = r() * Math.PI; ring(x, y, q); line([[x - Math.cos(a) * q, y - Math.sin(a) * q], [x + Math.cos(a) * q, y + Math.sin(a) * q]]); }
    if (p.title) { const s = plate * 0.42, mid = (b.x0 + b.x1) / 2, y = b.y0 + edge * 0.7 + plate / 2; say(p.title, [mid, y], s, W * 0.7); }
    for (const q of places) {
      const pad = u * 0.1, x0 = ox + q.x * u + pad, y0 = oy + q.y * u + pad, x1 = ox + (q.x + q.w) * u - pad, room = p.labels ? u * 0.17 : 0, y1 = oy + (q.y + q.h) * u - pad, low = y1 - room, cx = (x0 + x1) / 2, cy = (y0 + low) / 2, w = x1 - x0, h = low - y0, R = Math.min(w, h) / 2;
      if (p.frames) box(x0 - pad * 0.5, y0 - pad * 0.5, x1 + pad * 0.5, y1 + pad * 0.5, u * soft);
      if (p.labels) say(words[Math.floor(r() * words.length)]!, [cx, y1 - room * 0.35], u * 0.11, w);
      const ray = (a: number, d: number, c: XY = [cx, cy]): XY => [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d];
      if (q.kind === 'dial') {
        const n = [8, 10, 12][Math.floor(r() * 3)]!, a0 = Math.PI * 0.75, turn = Math.PI * 1.5, a = a0 + turn * r();
        ring(cx, cy, R); ring(cx, cy, R * 0.92);
        for (let i = 0; i <= n * 4; i++) { const t = a0 + (turn * i) / (n * 4); line([ray(t, R * 0.86), ray(t, R * (i % 4 ? 0.78 : 0.68))]); }
        if (q.w > 2) for (let i = 0; i <= n; i += 2) { const at = ray(a0 + (turn * i) / n, R * 0.54); say(String(i), at, R * 0.1, R * 0.3); }
        if (r() < 0.5) { const s = a0 + turn * 0.78; line(arcPts(cx, cy, R * 0.9, s, a0 + turn), p.hands); }
        line([ray(a + Math.PI / 2, R * 0.05), ray(a, R * 0.74), ray(a - Math.PI / 2, R * 0.05)], p.hands); ring(cx, cy, R * 0.09);
      } else if (q.kind === 'meter') {
        box(x0, y0, x1, low, u * soft);
        const c: XY = [cx, low - h * 0.12], far = Math.min(w * 0.44, h * 0.74), a0 = -Math.PI * 0.82, turn = Math.PI * 0.64, a = a0 + turn * (0.1 + 0.8 * r());
        line(arcPts(c[0], c[1], far, a0, a0 + turn)); for (let i = 0; i <= 20; i++) { const t = a0 + (turn * i) / 20; line([ray(t, far, c), ray(t, far * (i % 5 ? 1.07 : 1.13), c)]); }
        line([ray(a, far * 0.12, c), ray(a, far * 0.97, c)], p.hands); line(arcPts(c[0], c[1], far * 0.12, Math.PI, 2 * Math.PI)); line([[x0 + w * 0.06, c[1]], [x1 - w * 0.06, c[1]]]);
      } else if (q.kind === 'recorder') {
        box(x0, y0, x1, low, u * soft);
        const m = u * 0.12, X0 = x0 + m, X1 = x1 - m * 2.2, Y0 = y0 + m, Y1 = low - m, n = 120, f = [1 + r() * 3, 4 + r() * 5, 11 + r() * 12], ph = [r() * 7, r() * 7, r() * 7];
        line([[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]], p.pen, true);
        for (let i = 1; i < 12; i++) line([[X0 + ((X1 - X0) * i) / 12, Y0], [X0 + ((X1 - X0) * i) / 12, Y1]]); for (let i = 1; i < 4; i++) line([[X0, Y0 + ((Y1 - Y0) * i) / 4], [X1, Y0 + ((Y1 - Y0) * i) / 4]]);
        line(Array.from({ length: n + 1 }, (_, i): XY => { const t = i / n, v = 0.5 * Math.sin(t * f[0]! * 6.28 + ph[0]!) + 0.3 * Math.sin(t * f[1]! * 6.28 + ph[1]!) + 0.2 * Math.sin(t * f[2]! * 6.28 + ph[2]!); return [X0 + (X1 - X0) * t, (Y0 + Y1) / 2 + v * (Y1 - Y0) * 0.44]; }), p.hands);
        for (const y of [Y0 + m, (Y0 + Y1) / 2, Y1 - m]) ring((X1 + x1) / 2, y, m * 0.4);
      } else if (q.kind === 'knob') {
        const a = Math.PI * (0.75 + 1.5 * r()), k = R * 0.62, n = 11;
        for (let i = 0; i < n; i++) { const t = Math.PI * (0.75 + (1.5 * i) / (n - 1)); line([ray(t, R * 0.8), ray(t, R * (i % 5 ? 0.9 : 1))]); }
        if (p.theme === 'sound') line(Array.from({ length: 48 }, (_, i): XY => ray((i / 24) * Math.PI, k * (i % 4 < 2 ? 1 : 0.93))), p.pen, true); else ring(cx, cy, k);
        ring(cx, cy, k * 0.72); line([ray(a, k * 0.3), ray(a, k * 0.95)], p.hands);
      } else if (q.kind === 'switch') {
        if (r() < 0.5) { const up = r() < 0.5 ? -1 : 1; line(Array.from({ length: 6 }, (_, i): XY => ray((i / 3) * Math.PI, R * 0.5)), p.pen, true); ring(cx, cy, R * 0.28); line([[cx - R * 0.14, cy], [cx - R * 0.2, cy + up * R * 0.85], [cx + R * 0.2, cy + up * R * 0.85], [cx + R * 0.14, cy]], p.hands); }
        else { const up = r() < 0.5 ? 0 : 1; box(cx - R * 0.5, cy - R * 0.9, cx + R * 0.5, cy + R * 0.9, R * 0.1); line([[cx - R * 0.5, cy], [cx + R * 0.5, cy]]); const y = cy + (up ? 0.45 : -0.45) * R; for (const d of [-0.16, 0, 0.16]) line([[cx - R * 0.3, y + d * R], [cx + R * 0.3, y + d * R]], p.hands); }
      } else if (q.kind === 'lamp') {
        ring(cx, cy, R * 0.72); ring(cx, cy, R * 0.55);
        if (r() < 0.5) for (let i = 0; i < 8; i++) line([ray((i / 4) * Math.PI, R * 0.8), ray((i / 4) * Math.PI, R)], p.hands); else line(arcPts(cx, cy, R * 0.38, Math.PI * 1.05, Math.PI * 1.45));
      } else if (q.kind === 'slider') {
        const t = 0.12 + 0.76 * r(), y = y0 + h * t, k = Math.min(w * 0.3, u * 0.28);
        line([[cx - u * 0.03, y - u * 0.1], [cx - u * 0.03, y0], [cx + u * 0.03, y0], [cx + u * 0.03, y - u * 0.1]]); line([[cx - u * 0.03, y + u * 0.1], [cx - u * 0.03, low], [cx + u * 0.03, low], [cx + u * 0.03, y + u * 0.1]]);
        for (let i = 0; i <= 10; i++) { const v = y0 + (h * i) / 10, d = i % 5 ? 0.06 : 0.12; if (Math.abs(v - y) > u * 0.11) for (const s of [-1, 1]) line([[cx + s * u * 0.12, v], [cx + s * u * (0.12 + d), v]]); }
        box(cx - k, y - u * 0.1, cx + k, y + u * 0.1, u * soft * 0.4, p.hands); line([[cx - k, y], [cx + k, y]], p.hands);
      } else {
        box(x0, cy - h * 0.34, x1, cy + h * 0.34, u * soft);
        // seven strokes to a figure
        const n = 4, gap = (w * 0.9) / n, dw = gap * 0.55, dh = Math.min(h * 0.24, dw);
        for (let i = 0; i < n; i++) { const on = [0b1110111, 0b0100100, 0b1011101, 0b1101101, 0b0101110, 0b1101011, 0b1111011, 0b0100101, 0b1111111, 0b1101111][Math.floor(r() * 10)]!, x = x0 + w * 0.05 + gap * (i + 0.5) - dw / 2, y = cy, e = dw * 0.1, S: [XY, XY][] = [[[x + e, y - dh], [x + dw - e, y - dh]], [[x, y - dh + e], [x, y - e]], [[x + dw, y - dh + e], [x + dw, y - e]], [[x + e, y], [x + dw - e, y]], [[x, y + e], [x, y + dh - e]], [[x + dw, y + e], [x + dw, y + dh - e]], [[x + e, y + dh], [x + dw - e, y + dh]]]; S.forEach((l, k) => { if ((on >> k) & 1) line(l, p.hands); }); }
      }
    }
    return out;
  },
});
