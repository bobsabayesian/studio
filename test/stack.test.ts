import { describe, expect, it } from 'vitest';
import { pushHistory, redo, sealHistory, startHistory, undo } from '../src/doc/history';
import { copyLayer, findLayer, insertAbove, layersBefore, moveLayer, nudgeLayer, removeLayer } from '../src/doc/tree';
import { cleanDoc, DEFAULT_PENS, newDoc, toolLayer, type Doc, type FolderLayer, type GeneratorLayer, type ModifierLayer } from '../src/doc/types';
import { Cache, Stopped } from '../src/engine/evaluate';
import { packPlot, unpackPlot } from '../src/engine/plot';
import { readProject, writeSvg } from '../src/export/svg';
import { boundsOf } from '../src/geo/paths';
import { artIds } from '../src/project/api';
import { cleanArt } from '../src/import/svg';
import { removePen } from '../src/ui/Inspector';
import { docWith, evaluate } from './helpers';

const spiro = (size: number, x = 0) => { const l = toolLayer('spirograph', DEFAULT_PENS) as GeneratorLayer; return { ...l, params: { ...l.params, size }, place: { ...l.place, x } }; };
const mod = (id: string, scope: 'all' | 'below', params: object = {}) => { const l = toolLayer(id, DEFAULT_PENS) as ModifierLayer; return { ...l, scope, params: { ...l.params, ...params } }; };
const two = { cols: 2, rows: 1, dx: 20 };

describe('the stack', () => {
  it('a modifier changes the one layer below it, or everything below', async () => {
    expect((await evaluate(docWith(spiro(30), spiro(40), mod('linear', 'below', two)))).paths).toHaveLength(3);
    expect((await evaluate(docWith(spiro(30), spiro(40), mod('linear', 'all', two)))).paths).toHaveLength(4);
    expect((await evaluate(docWith(mod('linear', 'all', two), spiro(40)))).paths).toHaveLength(1);
  });
  it('a modifier in a folder stays in it; one above the folder takes the folder as one layer', async () => {
    const folder = (...children: FolderLayer['children']): FolderLayer => ({ id: 'f', name: 'Folder', kind: 'folder', children });
    expect((await evaluate(docWith(spiro(30), folder(spiro(40), mod('linear', 'all', two))))).paths).toHaveLength(3);
    expect((await evaluate(docWith(spiro(30), folder(spiro(40), spiro(50)), mod('linear', 'below', two)))).paths).toHaveLength(5);
  });
  it('hiding a modifier gives back exactly what was there', async () => {
    const l = [spiro(30), spiro(60, 20)], plain = await evaluate(docWith(...l));
    for (const id of ['shatter', 'lens', 'mirror']) expect((await evaluate(docWith(...l, { ...mod(id, 'all'), hidden: true }))).paths).toEqual(plain.paths);
  });
  it('a layer that cannot be drawn is named and passed over', async () => {
    const bad = spiro(30); (bad.params as Record<string, unknown>).gear = 200;
    const r = await evaluate(docWith(bad, spiro(40)));
    expect(r.errors[bad.id]).toMatch(/fewer teeth/); expect(r.paths).toHaveLength(1);
  });
  it('only layers above a change are drawn again', async () => {
    const cache = new Cache(), top = mod('linear', 'all', two), d = docWith(spiro(30), spiro(40), top);
    await evaluate(d, {}, cache);
    await evaluate(docWith(d.pages[0]!.layers[0]!, d.pages[0]!.layers[1]!, { ...top, params: { ...top.params, cols: 3 } }), {}, cache);
    expect(cache.hits).toBe(2);
  });
  it('work can be stopped between layers', async () => { await expect(evaluate(docWith(spiro(30)), {}, new Cache(), { stop: () => true })).rejects.toThrow(Stopped); });
  it('is trimmed to the margins or the paper', async () => {
    const d = docWith(spiro(400)), b = boundsOf((await evaluate(d)).paths)!;
    expect([b.x0, b.x1]).toEqual([15, 195]);
    d.pages[0]!.cropToMargins = false;
    expect(boundsOf((await evaluate(d)).paths)!.x0).toBe(0);
  });
});

describe('using another layer', () => {
  const rail = () => spiro(120), dot = () => spiro(12), along = (path: string, scope: 'all' | 'below' = 'all') => mod('follow-path', scope, { path, spacing: 40 });
  it('leaves that layer as it is, and hiding it takes it off the page but not out of use', async () => {
    const r = rail(), d = dot(), f = along(r.id), shown = await evaluate(docWith(r, d, f)), hidden = await evaluate(docWith({ ...r, hidden: true }, d, f));
    expect(shown.errors).toEqual({}); expect(shown.paths.length).toBe(hidden.paths.length + 1); expect(hidden.paths.length).toBeGreaterThan(4);
    expect((await evaluate(docWith(d, r, along(r.id, 'below')))).paths).toHaveLength(shown.paths.length); // the guide on top is passed over
  });
  it('follows changes to that layer, and only draws again when there are any', async () => {
    const cache = new Cache(), r = rail(), d = dot(), f = along(r.id), one = await evaluate(docWith(r, d, f), {}, cache), hits = cache.hits;
    await evaluate(docWith(r, d, f), {}, cache); expect(cache.hits).toBe(hits + 3);
    const two = await evaluate(docWith({ ...r, params: { ...r.params, size: 60 } }, d, f), {}, cache); expect(two.paths.length).toBeLessThan(one.paths.length);
  });
  it('can use a folder, or a layer inside a hidden folder', async () => {
    const r = rail(), folder: FolderLayer = { id: 'f', name: 'Guides', kind: 'folder', hidden: true, children: [r] };
    for (const id of ['f', r.id]) { const got = await evaluate(docWith(folder, dot(), along(id))); expect(got.errors).toEqual({}); expect(got.paths.length).toBeGreaterThan(4); }
  });
  it('says so when that layer is gone or higher up', async () => {
    const r = rail(), f = along(r.id);
    expect((await evaluate(docWith(dot(), f, r))).errors[f.id]).toMatch(/must be below/); expect((await evaluate(docWith(dot(), f))).errors[f.id]).toMatch(/is gone/);
    expect(layersBefore([r, { id: 'f', name: 'F', kind: 'folder', children: [dot(), f] }], f.id)[0]).toBe(r); expect(layersBefore([f, r], f.id)).toEqual([]);
  });
  it('a copied folder uses its own copy; a copied layer goes on using the original', () => {
    const r = rail(), f = along(r.id), copy = copyLayer({ id: 'f', name: 'F', kind: 'folder', children: [r, f] }) as FolderLayer;
    expect((copy.children[1] as ModifierLayer).params.path).toBe(copy.children[0]!.id); expect((copyLayer(f) as ModifierLayer).params.path).toBe(r.id);
  });
});

describe('layers', () => {
  const [a, b, c] = [spiro(1), spiro(2), spiro(3)], f: FolderLayer = { id: 'f', name: 'F', kind: 'folder', children: [b] }, list = [a, f, c];
  it('move beside each other and in and out of folders', () => {
    const into = moveLayer(list, a.id, 'f', 'into');
    expect(into.map((l) => l.id)).toEqual(['f', c.id]); expect((into[0] as FolderLayer).children.map((l) => l.id)).toEqual([b.id, a.id]);
    expect(moveLayer(list, b.id, c.id, 'above').map((l) => l.id)).toEqual([a.id, 'f', c.id, b.id]);
    expect(moveLayer(list, 'f', b.id, 'above')).toBe(list); // not into itself
    expect(nudgeLayer(list, a.id, 1).map((l) => l.id)).toEqual(['f', a.id, c.id]); expect(nudgeLayer(list, a.id, -1)).toBe(list);
  });
  it('are added above the chosen one and removed', () => {
    const n = spiro(9);
    expect(insertAbove(list, a.id, n).map((l) => l.id)).toEqual([a.id, n.id, 'f', c.id]);
    expect((insertAbove(list, b.id, n)[1] as FolderLayer).children).toHaveLength(2);
    expect(findLayer(removeLayer(list, b.id), b.id)).toBeUndefined();
  });
});

describe('undo', () => {
  it('50 steps there and back', () => {
    let h = startHistory(0);
    for (let i = 1; i <= 50; i++) h = pushHistory(h, i);
    for (let i = 0; i < 50; i++) h = undo(h);
    expect(h.now).toBe(0); expect(undo(h)).toBe(h);
    for (let i = 0; i < 50; i++) h = redo(h);
    expect(h.now).toBe(50); expect(redo(h)).toBe(h);
  });
  it('one drag is one step', () => {
    let h = startHistory(0);
    for (let i = 1; i <= 30; i++) h = pushHistory(h, i, 'size');
    h = pushHistory(sealHistory(h), 31, 'size');
    expect(h.past).toEqual([0, 30]);
  });
});

describe('files', () => {
  const doc = (): Doc => { const d = docWith(spiro(80), mod('shatter', 'all'), { ...spiro(50), params: { ...spiro(50).params, pen: 'red' } }); d.name = 'A & "B" <c>'; return d; };
  it('a saved project gives the same drawing, line for line', async () => {
    const d = doc(), one = writeSvg((await evaluate(d)).paths, d, d.pages[0]!, { project: { doc: d, arts: {} } });
    const back = cleanDoc((readProject(one) as { doc: unknown }).doc)!;
    expect(back.lost).toEqual([]); expect(back.doc).toEqual(d);
    const lines = (t: string) => t.replace(/<metadata.*<\/metadata>\n/, '');
    expect(lines(writeSvg((await evaluate(back.doc)).paths, back.doc, back.doc.pages[0]!))).toBe(lines(one));
  });
  it('has a layer for each pen, named for the plotter tools, at true size', async () => {
    const d = doc(), svg = writeSvg((await evaluate(d)).paths, d, d.pages[0]!);
    expect([...svg.matchAll(/inkscape:label="([^"]*)"/g)].map((m) => m[1])).toEqual(['Pen 1: Black (0.3 mm)', 'Pen 2: Red (0.3 mm)']);
    expect(svg).toContain('width="210mm" height="297mm" viewBox="0 0 210 297"'); expect(svg).not.toContain('<rect');
  });
  it('curves stay by the line and make a smaller file', async () => {
    const d = docWith(spiro(150)), { paths } = await evaluate(d), a = writeSvg(paths, d, d.pages[0]!), b = writeSvg(paths, d, d.pages[0]!, { curves: true });
    expect(b.length).toBeLessThan(a.length * 0.8);
  });
  it('packs for another thread without loss', async () => {
    const d = doc(), { paths } = await evaluate(d), key = (l: typeof paths) => JSON.stringify(d.pens.flatMap((p) => l.filter((q) => q.pen === p.id).map((q) => [q.pen, q.closed, q.pts])));
    expect(key(unpackPlot(packPlot(paths, d.pens)))).toBe(key(paths));
  });
  it('nonsense is refused, and damaged settings are put right', () => {
    for (const bad of [null, 3, {}, { format: 'studio', version: 2, pages: [{}] }, { format: 'studio', version: 1, pages: [] }]) expect(cleanDoc(bad)).toBeNull();
    const raw = JSON.parse(JSON.stringify(doc())); raw.pages[0].widthMm = 1e9; raw.pages[0].layers[0].params.ring = 'x'; raw.pages[0].layers[0].params.size = 1e9; raw.pages[0].layers.push({ kind: 'generator', tool: 'gone', name: 'Old tool' }); raw.pens[0].color = '"/><script>';
    const { doc: d, lost } = cleanDoc(raw)!, l = d.pages[0]!.layers[0] as GeneratorLayer;
    expect([d.pages[0]!.widthMm, l.params.ring, l.params.size, d.pens[0]!.color]).toEqual([2000, 96, 1500, '#1c1b19']); expect(lost).toEqual(['Old tool']);
  });
  it('pictures in settings count as files the project needs, and are read back', async () => {
    const id = 'c'.repeat(32), l = mod('image-overlay', 'all', { picture: { artId: id } }), d = docWith(spiro(80), l), art = { widthMm: 2, heightMm: 1, shapes: [], picture: { w: 2, h: 1, data: btoa('\x00\xff') } };
    expect(artIds(d)).toEqual([id]); expect(cleanDoc(JSON.parse(JSON.stringify(d)))!.doc).toEqual(d); expect(cleanArt(JSON.parse(JSON.stringify(art)))).toEqual(art);
    expect(cleanArt({ ...art, picture: { w: 9, h: 9, data: 'AA==' } })).not.toHaveProperty('picture');
    expect((await evaluate(d)).errors[l.id]).toMatch(/picture is missing/); expect((await evaluate(d, { [id]: art })).errors).toEqual({});
  });
  it('removing a pen changes only settings that are pens', () => {
    const r = { ...spiro(20), id: 'red' }, d = docWith(r, { ...mod('follow-path', 'all', { path: 'red' }) }, mod('fill', 'all', { pen: 'red' })), [, a, b] = removePen(d, 'red').pages[0]!.layers as ModifierLayer[];
    expect(a!.params.path).toBe('red'); expect(b!.params.pen).toBe('black');
  });
  it('a new project is a clean one', () => { const d = newDoc(); expect(cleanDoc(JSON.parse(JSON.stringify(d)))!.doc).toEqual(d); });
});
