import { arcPts, assertSize, circlePts, clipPaths, boxRegion, ToolError, type Path, type XY } from '../../geo/paths';
import { FACES, textWidth, write } from '../../geo/strokefont';
import { areaOf, areaParams } from '../area';
import { choice, deg, generator, mm, num, pen, text, toggle } from '../contract';

const is = (...r: string[]) => (p: Record<string, unknown>) => r.includes(p.recipe as string);
const MONTHS = 'January,February,March,April,May,June,July,August,September,October,November,December', DAYS = 'M,T,W,T,F,S,S';
/** The day of the week of the first of a month (0 Monday), and how many days it has. */
export const monthOf = (year: number, month: number) => ({ first: (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7, days: new Date(Date.UTC(year, month + 1, 0)).getUTCDate() });

export const technicalLayout = generator({
  id: 'technical-layout', version: 1, name: 'Technical Layout', category: 'Layouts', seeded: false,
  description: 'Exact drawings to use as they are: a cutting mat, a ruler, a dial, a calendar or a title block.', keywords: 'cutting mat ruler dial gauge protractor calendar title block drafting template measure',
  params: {
    recipe: choice('Draw', 'mat', [['mat', 'Cutting mat'], ['ruler', 'Ruler'], ['dial', 'Dial'], ['calendar', 'Calendar'], ['block', 'Title block']]),
    width: { ...areaParams.width, when: is('mat', 'calendar', 'block') }, height: { ...areaParams.height, when: is('mat', 'calendar') }, units: choice('Measured in', 'cm', [['cm', 'Centimetres'], ['in', 'Inches']], { when: is('mat', 'ruler') }),
    fine: toggle('Small squares', true, { when: is('mat') }), angles: toggle('Angle lines', true, { when: is('mat') }), long: num('Length', 15, 1, 200, 1, undefined, { when: is('ruler'), hint: 'In centimetres or inches' }), turn: deg('Turn', 0, -180, 180, 1, { when: is('ruler') }),
    radius: mm('Radius', 75, 5, 500, 0.5, { when: is('dial') }), sweep: deg('Goes round', 270, 10, 360, 1, { when: is('dial') }), from: num('From', 0, -1e5, 1e5, 0.1, undefined, { when: is('dial') }), to: num('To', 100, -1e5, 1e5, 0.1, undefined, { when: is('dial') }), parts: num('Numbered steps', 10, 1, 72, 1, undefined, { when: is('dial') }), small: num('Marks in each', 10, 1, 20, 1, undefined, { when: is('dial') }), word: text('Words on the dial', '', { max: 40, when: is('dial') }), hand: num('Hand at', 0, -1e5, 1e5, 0.1, undefined, { when: (p) => is('dial')(p) && !!p.needle }), needle: toggle('Draw a hand', false, { when: is('dial') }),
    year: num('Year', 2027, 1900, 2200, 1, undefined, { when: is('calendar') }), month: num('First month', 1, 1, 12, 1, undefined, { when: is('calendar'), names: () => MONTHS.split(',') }), months: num('Months', 12, 1, 24, 1, undefined, { when: is('calendar') }), cols: num('Across', 3, 1, 12, 1, undefined, { when: is('calendar') }), sunday: toggle('Weeks start on Sunday', false, { when: is('calendar') }), boxes: toggle('Box for each day', false, { when: is('calendar') }),
    monthNames: text('Month names', MONTHS, { max: 300, when: is('calendar'), hint: 'In your own language, from January' }), dayNames: text('Day names', DAYS, { max: 100, when: is('calendar'), hint: 'From Monday' }),
    fields: text('Fields', 'Title: Untitled\nDrawn by:\nDate:\nScale: 1:1\nSheet: 1 of 1', { lines: true, max: 1000, when: is('block'), hint: 'One on each line, as Name: words' }), border: toggle('Border round the page', true, { when: is('block') }), size: mm('Letter height', 2.5, 0.5, 30, 0.1), face: choice('Letters', 'sans', FACES), pen: pen('Main lines'), pen2: pen('Fine lines', 0),
  },
  thumb: { params: { recipe: 'dial', radius: 55, parts: 5, small: 5, to: 5, size: 7, needle: true, hand: 3 } },
  run(p, ctx): Path[] {
    const out: Path[] = [], b = areaOf(p.recipe === 'block' ? { width: p.width, height: 100 } : p, ctx), c = ctx.centre, s = p.size, line = (pts: XY[], ink = p.pen, closed = false) => out.push({ pts, closed, pen: ink }), say = (w: string, at: XY, o: Partial<Parameters<typeof write>[2]> = {}) => out.push(...write(w, at, { size: s, pen: p.pen, face: p.face, ...o }));
    const unit = p.units === 'in' ? 25.4 : 10, parts = p.units === 'in' ? 8 : 10;
    if (p.recipe === 'ruler') {
      const n = Math.round(p.long), L = n * unit, a = (p.turn * Math.PI) / 180, at = (x: number, y: number): XY => [c[0] + (x - L / 2) * Math.cos(a) - y * Math.sin(a), c[1] + (x - L / 2) * Math.sin(a) + y * Math.cos(a)], many = p.units === 'in' ? 16 : 10;
      for (let i = 0; i <= n * many; i++) { const x = (i * unit) / many, k = i % many, d = k === 0 ? 8 : k === many / 2 ? 6 : p.units === 'in' ? (k % 4 === 0 ? 5 : k % 2 === 0 ? 4 : 2.8) : 4; line([at(x, 0), at(x, d)], k ? p.pen2 : p.pen); if (!k) say(String(i / many), at(x, 9 + s / 2), { align: 'middle', stand: 'middle', turn: p.turn }); }
      line([at(0, 0), at(L, 0)]);
      return out;
    }
    if (p.recipe === 'mat') {
      const edge = s * 2.4, cols = Math.floor((b.x1 - b.x0 - 2 * edge) / unit), rows = Math.floor((b.y1 - b.y0 - 2 * edge) / unit);
      if (cols < 1 || rows < 1) throw new ToolError('There is no room for even one square. Make the mat larger or the letters smaller.');
      const W = cols * unit, H = rows * unit, x0 = c[0] - W / 2, y0 = c[1] - H / 2, step = unit / parts;
      assertSize((cols + rows) * parts * 4);
      for (let i = 0; i <= cols; i++) line([[x0 + i * unit, y0], [x0 + i * unit, y0 + H]]);
      for (let j = 0; j <= rows; j++) line([[x0, y0 + j * unit], [x0 + W, y0 + j * unit]]);
      if (p.fine) { for (let i = 0; i < cols; i++) line([[x0 + (i + 0.5) * unit, y0], [x0 + (i + 0.5) * unit, y0 + H]], p.pen2); for (let j = 0; j < rows; j++) line([[x0, y0 + (j + 0.5) * unit], [x0 + W, y0 + (j + 0.5) * unit]], p.pen2); }
      // marks at every millimetre or eighth, outside the squares
      for (const [n, at] of [[cols * parts, (k: number, d: number): [XY, XY][] => [[[x0 + k * step, y0], [x0 + k * step, y0 - d]], [[x0 + k * step, y0 + H], [x0 + k * step, y0 + H + d]]]], [rows * parts, (k: number, d: number): [XY, XY][] => [[[x0, y0 + k * step], [x0 - d, y0 + k * step]], [[x0 + W, y0 + k * step], [x0 + W + d, y0 + k * step]]]]] as [number, (k: number, d: number) => [XY, XY][]][]) for (let k = 0; k <= n; k++) for (const q of at(k, s * (k % parts === 0 ? 0.8 : k % (parts / 2) === 0 ? 0.6 : 0.35))) line(q, p.pen2);
      for (let i = 0; i <= cols; i++) { say(String(i), [x0 + i * unit, y0 - s * 1], { align: 'middle' }); say(String(i), [x0 + i * unit, y0 + H + s * 1], { align: 'middle', stand: 'top' }); }
      for (let j = 0; j <= rows; j++) { say(String(rows - j), [x0 - s, y0 + j * unit], { align: 'right', stand: 'middle' }); say(String(rows - j), [x0 + W + s, y0 + j * unit], { stand: 'middle' }); }
      if (p.angles) { const o: XY = [x0, y0 + H], far = W + H, rays = [30, 45, 60].map((d): Path => { const a = (d * Math.PI) / 180; return { pts: [o, [o[0] + Math.cos(a) * far, o[1] - Math.sin(a) * far]], closed: false, pen: p.pen2 }; }); out.push(...clipPaths(rays, boxRegion(x0, y0, x0 + W, y0 + H), 'in')); for (const d of [30, 45, 60]) { const a = (d * Math.PI) / 180, q = Math.min(W, H) * 0.5; say(`${d}°`, [o[0] + Math.cos(a) * q - Math.sin(a) * s, o[1] - Math.sin(a) * q - Math.cos(a) * s], { align: 'middle', stand: 'middle', turn: -d }); } }
      return out;
    }
    if (p.recipe === 'dial') {
      const R = p.radius, n = Math.round(p.parts), m = Math.round(p.small), full = p.sweep >= 360, a0 = (-90 - p.sweep / 2) * (Math.PI / 180), turn = (p.sweep * Math.PI) / 180, ray = (t: number, r: number): XY => { const a = a0 + turn * t; return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; }, big = R * 0.1, places = Math.min(4, Math.max(0, ...Array.from({ length: n + 1 }, (_, i) => (String(+(p.from + ((p.to - p.from) * i) / n).toFixed(4)).split('.')[1] ?? '').length)));
      line(circlePts(c[0], c[1], R), p.pen, true);
      line(full ? circlePts(c[0], c[1], R * 0.94) : arcPts(c[0], c[1], R * 0.94, a0, a0 + turn), p.pen2, full);
      for (let i = 0; i <= n * m; i++) { if (full && i === n * m) break; const k = i % m, d = k === 0 ? big : m % 2 === 0 && k === m / 2 ? big * 0.7 : big * 0.45; line([ray(i / (n * m), R * 0.94), ray(i / (n * m), R * 0.94 - d)], k ? p.pen2 : p.pen); if (!k) { const label = (p.from + ((p.to - p.from) * i) / (n * m)).toFixed(places); say(label, ray(i / (n * m), R * 0.94 - big - s * 0.6 - Math.max(s, textWidth(label, s, p.face)) / 2), { align: 'middle', stand: 'middle' }); } }
      if (p.word) say(p.word, [c[0], c[1] + R * 0.35], { align: 'middle', stand: 'middle', size: s * 1.2, fit: R * 0.9 });
      if (p.needle) { const t = Math.max(0, Math.min(1, p.to === p.from ? 0 : (p.hand - p.from) / (p.to - p.from))), a = a0 + turn * t, w = R * 0.035, side: XY = [-Math.sin(a) * w, Math.cos(a) * w], tip = ray(t, R * 0.82), hub = R * 0.07; line([[c[0] + side[0] + Math.cos(a) * hub, c[1] + side[1] + Math.sin(a) * hub], tip, [c[0] - side[0] + Math.cos(a) * hub, c[1] - side[1] + Math.sin(a) * hub]]); line(circlePts(c[0], c[1], hub), p.pen, true); }
      return out;
    }
    if (p.recipe === 'calendar') {
      const n = Math.round(p.months), cols = Math.min(n, Math.round(p.cols)), rows = Math.ceil(n / cols), gap = Math.min(s * 3, (b.x1 - b.x0) * 0.04), w = (b.x1 - b.x0 - gap * (cols - 1)) / cols, h = (b.y1 - b.y0 - gap * (rows - 1)) / rows, names = p.monthNames.split(','), days = p.dayNames.split(','), cw = w / 7, rh = h / 8;
      const t = Math.min(s, rh * 0.6, cw * 0.55);
      for (let i = 0; i < n; i++) {
        const k = Math.round(p.month) - 1 + i, year = Math.round(p.year) + Math.floor(k / 12), month = k % 12, { first, days: count } = monthOf(year, month), x0 = b.x0 + (i % cols) * (w + gap), y0 = b.y0 + Math.floor(i / cols) * (h + gap), shift = p.sunday ? (first + 1) % 7 : first;
        say(`${(names[month] ?? '').trim()} ${year}`, [x0 + w / 2, y0 + rh * 0.5], { align: 'middle', stand: 'middle', size: Math.min(t * 1.35, rh * 0.8), fit: w });
        for (let d = 0; d < 7; d++) say((days[p.sunday ? (d + 6) % 7 : d] ?? '').trim(), [x0 + (d + 0.5) * cw, y0 + rh * 1.5], { align: 'middle', stand: 'middle', size: t * 0.85, pen: p.pen2, fit: cw * 0.9 });
        line([[x0, y0 + rh * 2], [x0 + w, y0 + rh * 2]], p.pen2);
        for (let d = 1; d <= count; d++) { const q = shift + d - 1, x = x0 + (q % 7) * cw, y = y0 + (2 + Math.floor(q / 7)) * rh; if (p.boxes) { line([[x, y + rh], [x + cw, y + rh]], p.pen2); line([[x + cw, y], [x + cw, y + rh]], p.pen2); if (q % 7 === 0 || d === 1) line([[x, y], [x, y + rh]], p.pen2); if (d <= 7 && q >= 7) line([[x, y], [x + cw, y]], p.pen2); say(String(d), [x + cw * 0.1, y + rh * 0.12], { stand: 'top', size: Math.min(t, rh * 0.45), fit: cw * 0.8 }); } else say(String(d), [x + cw / 2, y + rh / 2], { align: 'middle', stand: 'middle', size: t, fit: cw * 0.9 }); }
      }
      return out;
    }
    const box = { x0: b.x0, x1: b.x1, y1: b.y1 }, fields = p.fields.split('\n').filter((f) => f.trim()).slice(0, 24).map((f) => { const k = f.indexOf(':'); return k < 0 ? ['', f.trim()] as const : [f.slice(0, k).trim(), f.slice(k + 1).trim()] as const; }), rh = s * 4.2;
    if (p.border) { line([[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]], p.pen, true); for (const [u, v, dx, dy] of [[c[0], b.y0, 0, 1], [c[0], b.y1, 0, -1], [b.x0, c[1], 1, 0], [b.x1, c[1], -1, 0]] as const) line([[u, v], [u + dx * s * 2, v + dy * s * 2]], p.pen2); }
    if (!fields.length) return out;
    // the first field has a row to itself; the others share rows in pairs, in the bottom right corner
    const W = Math.min(box.x1 - box.x0, s * 48), x0 = box.x1 - W, rest = fields.slice(1), rows = 1 + Math.ceil(rest.length / 2), top = box.y1 - rows * rh;
    const put = ([name, words]: readonly [string, string], x: number, y: number, w: number, big: number) => { if (name) say(name, [x + s * 0.6, y + s * 0.5], { stand: 'top', size: s * 0.65, pen: p.pen2, fit: w - s * 1.2 }); say(words, [x + s * 0.6, y + rh - s * 0.8], { size: big, fit: w - s * 1.2 }); };
    line([[x0, box.y1], [x0, top], [box.x1, top]]);
    if (!p.border) line([[box.x1, top], [box.x1, box.y1], [x0, box.y1]]);
    put(fields[0]!, x0, top, W, s * 1.5);
    rest.forEach((f, i) => { const alone = i === rest.length - 1 && i % 2 === 0, x = x0 + (i % 2) * (W / 2), y = top + (1 + Math.floor(i / 2)) * rh; if (i % 2 === 0) line([[x0, y], [box.x1, y]]); else line([[x, y], [x, y + rh]]); put(f, x, y, alone ? W : W / 2, s); });
    return out;
  },
});
