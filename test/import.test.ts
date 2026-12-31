// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newId, HOME, type ArtLayer } from '../src/doc/types';
import { writeSvg } from '../src/export/svg';
import { flattenSub, parsePath, writePath } from '../src/geo/pathdata';
import { boundsOf, totalLength } from '../src/geo/paths';
import { artHash, cleanArt, importSvg, matchPens, readColor } from '../src/import/svg';
import { docWith, evaluate, near } from './helpers';

const svg = (body: string, head = 'width="210mm" height="297mm" viewBox="0 0 210 297"') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${head}>${body}</svg>`;
const S = 'fill="none" stroke="#000"';
const layer = (artId: string, more: Partial<ArtLayer> = {}): ArtLayer => ({ id: newId(), name: 'Art', kind: 'art', artId, place: HOME, pens: {}, fill: 'outline', hatchMm: 1, hatchDeg: 0, ...more });
const ART = '0'.repeat(32);
const drawn = async (text: string, more: Partial<ArtLayer> = {}) => { const d = docWith(layer(ART, more)); d.pages[0]!.cropToMargins = false; return (await evaluate(d, { [ART]: importSvg(text).art })).paths; };
const size = async (text: string) => { const b = boundsOf(await drawn(text))!; return [b.x1 - b.x0, b.y1 - b.y0].map((v) => +v.toFixed(3)); };

describe('size', () => {
  it('a 100 mm square stays 100 mm, whatever units the file uses', async () => {
    expect(await size(svg(`<rect x="50" y="50" width="100" height="100" ${S}/>`))).toEqual([100, 100]);
    expect(await size(svg(`<rect x="100" y="100" width="377.952756" height="377.952756" ${S}/>`, 'width="800" height="800"'))).toEqual([100, 100]);
    expect(await size(svg(`<rect x=".5" y=".5" width="1" height="1" ${S}/>`, 'width="200mm" height="200mm" viewBox="0 0 2 2"'))).toEqual([100, 100]);
    expect(await size(svg(`<rect x="1in" y="1in" width="100mm" height="100mm" ${S}/>`, 'width="8in" height="8in"'))).toEqual([100, 100]);
  });
  it('a page-sized file keeps its place on the page', async () => { const b = boundsOf(await drawn(svg(`<rect x="20" y="30" width="100" height="100" ${S}/>`)))!; expect([b.x0, b.y0]).toEqual([expect.closeTo(20, 3), expect.closeTo(30, 3)]); });
  it('fits a viewBox of another shape in the middle', () => { const d = importSvg(svg(`<path d="M0 0H10" ${S}/>`, 'width="20mm" height="10mm" viewBox="0 0 10 10"')).art.shapes[0]!.d; expect(d).toBe('M5 0L15 0'); });
});

describe('structure', () => {
  it('applies nested transforms in order', async () => {
    const [p] = await drawn(svg(`<g transform="translate(100 100)"><g transform="rotate(90) scale(2)"><path transform="translate(5,0)" d="M0 0L10 0" ${S}/></g></g>`));
    expect(p!.pts[0]).toEqual([expect.closeTo(100, 3), expect.closeTo(110, 3)]); expect(p!.pts[1]).toEqual([expect.closeTo(100, 3), expect.closeTo(130, 3)]);
  });
  it('takes colours from parents, styles and classes, the nearest winning', () => {
    const { art } = importSvg(svg(`<style>.a{stroke:#00f;fill:none} line{stroke:lime}</style><g stroke="red" fill="none"><path d="M0 0h5"/><path class="a" d="M0 0h5"/><path class="a" style="stroke: rgb(1,2,3)" d="M0 0h5"/><line x2="5"/></g>`));
    expect(art.shapes.map((s) => s.color)).toEqual(['#ff0000', '#0000ff', '#010203', '#00ff00']);
  });
  it('draws what is used from defs, and not the defs themselves', async () => {
    expect(await drawn(svg(`<defs><path id="p" d="M0 0h10" ${S}/><symbol id="s" viewBox="0 0 10 10"><path d="M0 0h10" ${S}/></symbol></defs><use href="#p" x="20" y="20"/><use xlink:href="#s" x="50" y="50" width="20" height="20"/>`))).toHaveLength(2);
  });
  it('leaves out what is hidden, and says what it could not read', () => {
    const r = importSvg(svg(`<g display="none"><path d="M0 0h5" ${S}/></g><path d="M0 0h5" visibility="hidden" ${S}/><text>hi</text><image href="x.png"/><path d="M0 0h9" ${S}/>`));
    expect(r.art.shapes).toHaveLength(1); expect(r.notes).toHaveLength(2);
  });
  it('refuses what is not a drawing', () => {
    for (const bad of ['', 'hello', '<html></html>', svg('')]) expect(() => importSvg(bad)).toThrow();
    expect(() => importSvg(svg('<text>hi</text>'))).toThrow(/only text/);
    expect(importSvg(svg(`<g id="a"><use href="#a"/><path d="M0 0h5" ${S}/></g>`)).art.shapes).toHaveLength(1); // a loop
  });
});

describe('fills', () => {
  const ring = svg('<path fill="#f00" fill-rule="evenodd" d="M50 50h40v40h-40zM60 60h20v20h-20z"/>');
  it('a hole stays a hole, outlined or hatched', async () => {
    expect(await drawn(ring)).toHaveLength(2);
    const lines = await drawn(ring, { fill: 'hatch' });
    expect(totalLength(lines)).toBeCloseTo(40 * 40 - 20 * 20, -1);
    for (const p of lines) { const x = (p.pts[0]![0] + p.pts[1]![0]) / 2, y = p.pts[0]![1]; expect(x > 60.01 && x < 79.99 && y > 60.01 && y < 79.99).toBe(false); }
    expect(await drawn(ring, { fill: 'skip' })).toHaveLength(0); expect((await drawn(ring, { fill: 'both' })).length).toBe(lines.length + 2);
  });
  it('hatching keeps its spacing when the artwork is enlarged', async () => {
    const ys = (await drawn(ring, { fill: 'hatch', place: { ...HOME, scale: 2 } })).map((p) => p.pts[0]![1]).sort((a, b) => a - b);
    const rows = [...new Set(ys.map((y) => +y.toFixed(3)))]; expect(rows.slice(1).every((y, i) => Math.abs(y - rows[i]! - 1) < 0.002)).toBe(true);
  });
  it('colours go to the nearest pen, and white is left out', async () => {
    const pens = [{ id: 'k', color: '#1c1b19' }, { id: 'r', color: '#d0342c' }];
    expect(matchPens(['#000000', '#ff2020', '#ffffff'], pens)).toEqual({ '#000000': 'k', '#ff2020': 'r', '#ffffff': '' });
    expect(await drawn(svg('<rect width="210" height="297" fill="#fff"/>'), { pens: { '#ffffff': '' } })).toHaveLength(0);
  });
  it('reads colours', () => { expect(['#abc', '#AABBCCDD', 'rgb(100%,0%,0%)', 'none', 'rgba(1,2,3,0)', 'url(#g)', 'currentColor'].map((c) => readColor(c, '#123456'))).toEqual(['#aabbcc', '#aabbcc', '#ff0000', null, null, '#000000', '#123456']); });
});

describe('path data', () => {
  const flat = (d: string) => parsePath(d).map((s) => flattenSub(s));
  it('reads every command, absolute and relative', () => {
    expect(writePath(parsePath('m10,10l5-5h5v5H0V0zm1 1 2 2'))).toBe('M10 10L15 5L20 5L20 10L0 10L0 0ZM11 11L13 13');
    expect(writePath(parsePath('M0 0C1 2 3 4 5 6s7 8 9 10'))).toBe('M0 0C1 2 3 4 5 6C7 8 12 14 14 16');
    expect(flat('M0 0Q5 10 10 0T20 0')[0]!.at(-1)).toEqual([20, 0]);
  });
  it('arcs are round, with flags run together as drawing programs write them', () => {
    for (const d of ['M10 0A10 10 0 0 1 -10 0A10 10 0 0 1 10 0Z', 'M10 0a10 10 0 01-20 0a10 10 0 0120 0z']) { const [p] = flat(d); for (const q of p!) expect(Math.abs(near(q, [0, 0]) - 10)).toBeLessThan(0.01); expect(p!.length).toBeGreaterThan(20); }
  });
  it('a curve that starts and ends in one place is still drawn', () => { expect(flat('M0 0C20 20 -20 20 0 0')[0]!.length).toBeGreaterThan(8); });
  it('stops at a mistake and keeps what came before', () => { expect(writePath(parsePath('M0 0L5 5L oops'))).toBe('M0 0L5 5'); expect(parsePath('L5 5')).toEqual([]); });
});

it('a file of ours comes back the same length', async () => {
  const first = await drawn(svg(`<circle cx="100" cy="100" r="40" ${S}/>`)), d = docWith();
  expect(totalLength(await drawn(writeSvg(first, d, d.pages[0]!)))).toBeCloseTo(totalLength(first), 1);
});
it('artwork is named by its content and checked when read back', async () => {
  const { art } = importSvg(svg(`<path d="M0 0h5" ${S}/>`));
  expect(await artHash(art)).toBe(await artHash(JSON.parse(JSON.stringify(art)))); expect(cleanArt(JSON.parse(JSON.stringify(art)))).toEqual(art);
  for (const bad of [null, {}, { ...art, widthMm: 'x' }, { ...art, shapes: 3 }]) expect(cleanArt(bad)).toBeNull();
});

// a real poster from the app next door, when it is there
const poster = '../hike-plot/hike-poster-6-22.5x28.75in.svg';
it.skipIf(!existsSync(poster))('reads a real hike-plot poster', () => { const r = importSvg(readFileSync(poster, 'utf8')); expect(r.art.widthMm).toBeCloseTo(22.5 * 25.4, 0); expect(r.art.shapes.length).toBeGreaterThan(50); });
it('dots (a pen touching down without moving) are kept', async () => { expect(await drawn(svg(`<path d="M50 50h0M60 60l.01 0" ${S}/>`))).toHaveLength(2); });
