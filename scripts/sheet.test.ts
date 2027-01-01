// Draws every tool on one contact sheet, to look at: npx vitest run --config scripts/sheet.config.ts
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { TOOLS } from '../src/tools/registry';
import { change, draw, square, line } from '../test/helpers';
import { clipToBox, circlePts, type Path } from '../src/geo/paths';
import { pathData } from '../src/export/svg';
const S = (): Path[] => [square(45, 60, 60, { group: 0 }), square(60, 75, 25, { group: 0 }), { pts: circlePts(140, 190, 35), closed: true, pen: 'red', group: 1 }, line([30, 160], [90, 250]), ...draw('spirograph', { size: 60 })];
it('sheet', () => {
  const cells: [string, Path[]][] = [];
  for (const t of TOOLS) cells.push([t.name, t.kind === 'generator' ? draw(t.id) : change(t.id, S(), t.id === 'linear' ? { cols: 2, rows: 2, dx: 90, dy: 120, scale: 80 } : {})]);
  for (const style of ['diagonals', 'split', 'triangles']) cells.push([`Truchet ${style}`, draw('truchet', { style, lines: 3 })]);
  cells.push(['Truchet arcs 4', draw('truchet', { lines: 4, cols: 6, rows: 8 })], ['Flow stepped', draw('flow-field', { style: 'stepped', spacing: 2 })]);
  for (const style of ['triangle', 'square', 'loops', 'rough', 'dashes', 'parallel', 'ribbon']) cells.push([`Line ${style}`, change('line-modifier', S(), { style })]);
  for (const pattern of ['voronoi', 'crystal', 'random']) cells.push([`Shatter ${pattern}`, change('shatter', S(), { pattern })]);
  for (const pattern of ['cross', 'waves', 'dots']) cells.push([`Fill ${pattern}`, change('fill', S(), { pattern, spacing: 2.5 })]);
  cells.push(['Lens twist', change('lens', draw('moire-curtain'), { twist: 180, strength: -50 })], ['Mirror 3', change('mirror', S(), { axes: 3, repeats: 3 })], ['Polar of truchet', change('polar-wrap', draw('truchet'))], ['Epi', draw('spirograph', { side: 'outside', copies: 3 })]);
  const spiro = () => draw('spirograph', { size: 60 }), stripes = () => draw('moire-curtain', { offset: 0, slide: 0, pitch: 4 }), ring = [{ pts: circlePts(105, 148, 70), closed: true, pen: 'black', group: 0 }, { pts: circlePts(105, 148, 25), closed: true, pen: 'black', group: 0 }], use = { layer: (id: string) => (id ? ring : null) };
  cells.push(['Follow bend', change('follow-path', S(), { mode: 'bend', scale: 30 })], ['Pack in ring', change('pack-shape', spiro(), { within: 'x' }, 1, use)], ['Kaleidoscope 6', change('kaleidoscope', draw('truchet'), { segments: 6 })], ['Tile brick', change('seamless-tile', S(), { offset: 'brick', width: 90 })], ['Overlay', change('image-overlay', stripes(), {})], ['Distress streaks', change('distress', stripes(), { streak: 8, angle: 20, second: true })], ['Blend', change('blend', [square(20, 40, 40), { pts: circlePts(150, 230, 40), closed: true, pen: 'red' }], { steps: 25 })], ['Stitch heart', change('stitch', [{ pts: circlePts(105, 148, 80), closed: true, pen: 'black' }], { count: 200 })],
    ['Stitch two', change('stitch', [line([20, 20], [20, 270]), line([20, 270], [190, 270])], {})], ['Merge rings', change('soft-merge', draw('circle-packing', { tries: 1, min: 8, gap: 5 }), { distance: 8, rings: 3 })], ['Split jag', change('split', stripes(), { rows: 5, jag: 80, dx: 8 })], ['Split checker', change('split', stripes(), { rows: 6, cols: 5, which: 'checker', turn: 90, dx: 0 })], ['Ripples round', change('ripples', stripes(), { way: 'round', amplitude: 5, wavelength: 30 })], ['Fill areas', change('fill', S(), { find: 'areas', vary: 80, spacing: 1.5 })], ['Fill rings', change('fill', S(), { pattern: 'rings', spacing: 2 })], ['Fill fade', change('fill', S(), { fade: 100, spacing: 1 })],
    ['Flow round', draw('flow-field', { around: 'x' }, 1, undefined, use)], ['Pack circles in', draw('circle-packing', { within: 'x' }, 1, undefined, use)], ['Warp', change('warp', stripes(), { mesh: Array.from({ length: 16 }, (_, k) => (k === 5 ? [-30, -40] : k === 10 ? [40, 30] : [0, 0])) })], ['Knife shape', change('knife', stripes(), { cutter: 'x', dx: 6 }, 1, use)]);
  const n = 10, colors: Record<string, string> = { black: '#222', red: '#d0342c', blue: '#1f4fa3' };
  const body = cells.map(([name, paths], k) => `<g transform="translate(${(k % n) * 215} ${Math.floor(k / n) * 315})"><rect width="210" height="297" fill="#fff"/><text x="4" y="309" font-size="11">${name}</text>${clipToBox(paths, { x0: 0, y0: 0, x1: 210, y1: 297 }).map((p) => `<path d="${pathData(p)}" fill="none" stroke="${colors[p.pen]}" stroke-width=".5"/>`).join('')}</g>`);
  writeFileSync(process.env.SHEET!, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n * 215} ${Math.ceil(cells.length / n) * 315}"><rect width="100%" height="100%" fill="#ddd"/>${body.join('')}</svg>`);
});
