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
  const n = 8, colors: Record<string, string> = { black: '#222', red: '#d0342c', blue: '#1f4fa3' };
  const body = cells.map(([name, paths], k) => `<g transform="translate(${(k % n) * 215} ${Math.floor(k / n) * 315})"><rect width="210" height="297" fill="#fff"/><text x="4" y="309" font-size="11">${name}</text>${clipToBox(paths, { x0: 0, y0: 0, x1: 210, y1: 297 }).map((p) => `<path d="${pathData(p)}" fill="none" stroke="${colors[p.pen]}" stroke-width=".5"/>`).join('')}</g>`);
  writeFileSync(process.env.SHEET!, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n * 215} ${Math.ceil(cells.length / n) * 315}"><rect width="100%" height="100%" fill="#ddd"/>${body.join('')}</svg>`);
});
