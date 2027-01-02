import { allLayers, usedLayers } from '../doc/tree';
import type { Art, Arts, ArtLayer, Doc, Layer, Page, Placement } from '../doc/types';
import { drawShapes } from '../draw/shapes';
import { hatch } from '../geo/hatch';
import { flattenSub, parsePath } from '../geo/pathdata';
import { assertSize, boundsOf, clipToBox, countPoints, multiply, ToolError, transformPaths, translate, turnAbout, type Bounds, type Path } from '../geo/paths';
import { mulberry32 } from '../geo/random';
import { cleanValues, type Ctx, type ImageRef, type Picture } from '../tools/contract';
import { toolById } from '../tools/registry';

/** A short fingerprint of a string (cyrb53): two different ones agree about once in 9 million billion. */
export function hashText(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** What layers drew, kept so that a change high in the stack does not redo what is under it. The least recently used go first. */
export class Cache {
  private made = new Map<string, Path[]>();
  private points = 0;
  hits = 0;
  constructor(private max = 4_000_000) {}
  get(key: string): Path[] | undefined {
    const v = this.made.get(key);
    if (v) { this.hits++; this.made.delete(key); this.made.set(key, v); }
    return v;
  }
  set(key: string, v: Path[]) {
    this.made.set(key, v);
    this.points += countPoints(v) + v.length;
    for (const [k, old] of this.made) { if (this.points <= this.max || k === key) break; this.made.delete(k); this.points -= countPoints(old) + old.length; }
  }
}

export interface Evaluated {
  paths: Path[];
  /** what went wrong, by layer id; such a layer is passed over */
  errors: Record<string, string>;
  /** the lines as each layer left them, lowest first, to tell which layer a line belongs to */
  parts: { id: string; paths: Path[] }[];
  /** where each layer's own lines are, before anything above changes them */
  bounds: Record<string, Bounds>;
  /** what each layer drew by itself, before the page's edge; and for each modifier, the layers it changed */
  made: ReadonlyMap<string, { paths: Path[] }>;
  under: Record<string, string[]>;
}
export interface Hooks {
  /** called between layers; true stops the work */
  stop?: () => Promise<boolean> | boolean;
}
export class Stopped extends Error {}

interface Item { id: string; key: string; paths: Path[]; /** a folder's layers */ inside?: Item[] }

/** What a tool may read besides its settings. */
export type Sources = Pick<Ctx, 'pens' | 'layer' | 'image'>;
const NOTHING: Sources = { pens: [], layer: () => null, image: () => null };

export function contextFor(page: Pick<Page, 'widthMm' | 'heightMm' | 'marginMm'>, seed: number, sources: Sources = NOTHING): Ctx {
  const { widthMm: w, heightMm: h, marginMm: m } = page;
  return { ...sources, seed, random: (salt = 0) => mulberry32((Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0), page: { w, h }, box: { x0: m, y0: m, x1: w - m, y1: h - m }, centre: [w / 2, h / 2] };
}

const pictures = new WeakMap<Art, Picture>();
/** The picture of a stored file, read smoothly between its pixels. */
export function pictureOf(art: Art): Picture | null {
  const had = pictures.get(art);
  if (had || !art.picture) return had ?? null;
  const { w, h, data } = art.picture, text = atob(data), at = (i: number, j: number) => 1 - text.charCodeAt(Math.min(h - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, i))) / 255;
  const made: Picture = { aspect: w / h, dark: (u, v) => { const x = u * w - 0.5, y = v * h - 0.5, i = Math.floor(x), j = Math.floor(y), s = x - i, t = y - j; return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t; } };
  pictures.set(art, made);
  return made;
}

function placed(paths: Path[], p: Placement, page: Page): Path[] {
  return transformPaths(paths, multiply(translate(p.x, p.y), turnAbout([page.widthMm / 2, page.heightMm / 2], p.turn, p.scale)));
}

function drawArt(l: ArtLayer, arts: Arts, doc: Doc, page: Page): Path[] {
  const art = arts[l.artId];
  if (!art) throw new ToolError('This artwork is missing. Import the file again.');
  const shift = translate((page.widthMm - art.widthMm) / 2, (page.heightMm - art.heightMm) / 2);
  const out: Path[] = [];
  art.shapes.forEach((s, group) => {
    const pen = l.pens[s.color] ?? doc.pens[0]!.id;
    if (!pen || (s.fill && l.fill === 'skip')) return;
    const subs = parsePath(s.d, shift).map((q) => ({ pts: flattenSub(q, 0.02 / Math.max(1, l.place.scale)), closed: q.closed || s.fill }));
    if (!s.fill || l.fill !== 'hatch') for (const q of subs) out.push({ ...q, closed: q.closed && q.pts.length > 2, pen, group });
    // the hatching is spaced on the page, whatever size the artwork is drawn at
    if (s.fill && l.fill !== 'outline') for (const pts of hatch(subs.map((q) => q.pts), !!s.evenOdd, l.hatchMm / l.place.scale, l.hatchDeg - l.place.turn)) out.push({ pts, closed: false, pen });
    if (group % 200 === 0) assertSize(countPoints(out));
  });
  return placed(out.filter((p) => p.pts.length > 1), l.place, page);
}

/** Draw a page: bottom to top, each modifier changing what is under it, then trimmed to the paper (or its margins). */
export async function evaluatePage(doc: Doc, page: Page, arts: Arts = {}, cache = new Cache(), hooks: Hooks = {}): Promise<Evaluated> {
  const under: Record<string, string[]> = {}, errors: Record<string, string> = {}, bounds: Record<string, Bounds> = {};
  const about = hashText(JSON.stringify([page.widthMm, page.heightMm, page.marginMm, doc.pens.map((p) => p.id)]));

  /** the layer's lines from the cache, or made now; null when the layer cannot be drawn */
  const make = async (l: Layer, key: string, draw: () => Path[]): Promise<Path[] | null> => {
    const had = cache.get(key);
    if (had) return had;
    if (await hooks.stop?.()) throw new Stopped();
    try {
      const paths = draw();
      assertSize(countPoints(paths));
      if (paths.some((p) => p.pts.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y)))) throw new ToolError('These settings do not work together.');
      cache.set(key, paths);
      return paths;
    } catch (e) {
      errors[l.id] = e instanceof ToolError ? e.message : 'This layer could not be drawn with these settings.';
      if (!(e instanceof ToolError)) console.error(l.name, e);
      return null;
    }
  };
  const joined = (id: string, items: Item[]): Item => (items.length === 1 ? { ...items[0]!, id } : { id, key: hashText(items.map((i) => i.key).join('+')), paths: items.flatMap((i, k) => regroup(i.paths, k)) });

  // what each layer drew, for the layers above that use it. A hidden layer is drawn only when one does, and never plotted.
  const known = new Map<string, Item>();
  const used = new Set(allLayers(page.layers).filter((l) => !l.hidden).flatMap(usedLayers));
  // and what those use in turn
  for (let n = -1; n !== used.size;) { n = used.size; for (const l of allLayers(page.layers)) if (used.has(l.id)) for (const q of l.kind === 'folder' ? allLayers(l.children) : [l]) usedLayers(q).forEach((id) => used.add(id)); }
  const wanted = (l: Layer): boolean => used.has(l.id) || (l.kind === 'folder' && l.children.some(wanted));
  const names = new Map(allLayers(page.layers).map((l) => [l.id, l.name]));
  const sources: Sources = {
    pens: doc.pens.map((p) => p.id),
    layer: (id) => {
      if (!id) return null;
      const got = known.get(id);
      if (got) return got.paths;
      throw new ToolError(!names.has(id) ? 'The layer this used is gone. Choose another.' : errors[id] ? `“${names.get(id)}”, which this uses, could not be drawn.` : `“${names.get(id)}” must be below this layer to be used by it, and hold some lines.`);
    },
    image: (ref: ImageRef) => {
      if (!ref) return null;
      const art = arts[ref.artId], got = art && pictureOf(art);
      if (!got) throw new ToolError('The picture is missing. Choose it again.');
      return got;
    },
  };
  /** what the drawing depends on besides the settings: the lines of the layers used, and whether pictures have arrived */
  const inputs = (l: Layer) => [usedLayers(l).map((id) => known.get(id)?.key ?? ''), 'params' in l ? Object.values(l.params).map((v) => { const id = v && typeof v === 'object' ? (v as { artId?: string }).artId : undefined; return id ? !!arts[id] : 0; }).filter(Boolean) : []];

  const run = async (layers: Layer[]): Promise<Item[]> => {
    let items: Item[] = [];
    for (const l of layers) {
      if (l.kind === 'reference' || (l.hidden && !wanted(l))) continue;
      const add = (item: Item) => { known.set(l.id, item); if (!l.hidden) items.push(item); const b = boundsOf(item.paths); if (b) bounds[l.id] = b; };
      if (l.kind === 'folder') {
        const inside = await run(l.children);
        if (inside.length) add({ ...joined(l.id, inside), inside });
        continue;
      }
      if (l.kind === 'modifier') {
        const t = toolById(l.tool);
        if (t?.kind !== 'modifier' || !items.length) continue;
        // a layer the modifier uses as a guide is not itself changed
        const guides = new Set(usedLayers(l)), free = items.filter((i) => !guides.has(i.id));
        if (!free.length) continue;
        const taken = l.scope === 'below' ? free.slice(-1) : free, input = joined(l.id, taken);
        under[l.id] = taken.map((i) => i.id);
        const key = hashText(JSON.stringify([t.id, t.version, l.params, l.seed, about, input.key, ...inputs(l)]));
        const paths = await make(l, key, () => t.run(input.paths, cleanValues(t.params, l.params, doc.pens), contextFor(page, l.seed, sources)));
        if (!paths) continue;
        const rest = l.hidden ? items : items.filter((i) => !taken.includes(i));
        items = rest;
        add({ id: l.id, key, paths });
        continue;
      }
      let key: string, draw: () => Path[];
      if (l.kind === 'art') {
        key = hashText(JSON.stringify([l.artId, !!arts[l.artId], l.pens, l.fill, l.hatchMm, l.hatchDeg, l.place, about]));
        draw = () => drawArt(l, arts, doc, page);
      } else if (l.kind === 'drawing') {
        key = hashText(JSON.stringify(['drawing', l.shapes, l.place, about]));
        draw = () => placed(transformPaths(drawShapes(l.shapes, 0.02 / Math.max(1, l.place.scale), l.place.scale), translate(page.widthMm / 2, page.heightMm / 2)), l.place, page);
      } else {
        const t = toolById(l.tool);
        if (t?.kind !== 'generator') continue;
        key = hashText(JSON.stringify([t.id, t.version, l.params, l.seed, l.place, about, ...inputs(l)]));
        draw = () => placed(t.run(cleanValues(t.params, l.params, doc.pens), contextFor(page, l.seed, sources)), l.place, page);
      }
      const paths = await make(l, key, draw);
      if (!paths) continue;
      add({ id: l.id, key, paths });
    }
    return items;
  };

  const all = await run(page.layers);
  const m = page.cropToMargins ? page.marginMm : 0;
  const paths = clipToBox(all.flatMap((i) => i.paths), { x0: m, y0: m, x1: page.widthMm - m, y1: page.heightMm - m });
  const apart = (i: Item): Item[] => (i.inside ? i.inside.flatMap(apart) : [i]);
  return { paths, errors, bounds, parts: all.flatMap(apart), made: known, under };
}

/** Shapes of different layers must not be taken for one shape. */
function regroup(paths: Path[], k: number): Path[] {
  return k ? paths.map((p) => (p.group === undefined ? p : { ...p, group: p.group + k * 10_000_000 })) : paths;
}
