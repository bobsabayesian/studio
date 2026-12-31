import type { Arts, ArtLayer, Doc, Layer, Page, Placement } from '../doc/types';
import { hatch } from '../geo/hatch';
import { flattenSub, parsePath } from '../geo/pathdata';
import { assertSize, boundsOf, clipToBox, countPoints, multiply, ToolError, transformPaths, translate, turnAbout, type Bounds, type Path } from '../geo/paths';
import { mulberry32 } from '../geo/random';
import { cleanValues, type Ctx } from '../tools/contract';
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
  /** where each layer's own lines are, before anything above changes them */
  bounds: Record<string, Bounds>;
}
export interface Hooks {
  /** called between layers; true stops the work */
  stop?: () => Promise<boolean> | boolean;
}
export class Stopped extends Error {}

interface Item { key: string; paths: Path[] }

export function contextFor(page: Pick<Page, 'widthMm' | 'heightMm' | 'marginMm'>, seed: number): Ctx {
  const { widthMm: w, heightMm: h, marginMm: m } = page;
  return { seed, random: (salt = 0) => mulberry32((Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0), page: { w, h }, box: { x0: m, y0: m, x1: w - m, y1: h - m }, centre: [w / 2, h / 2] };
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
  const errors: Record<string, string> = {}, bounds: Record<string, Bounds> = {};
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
  const joined = (items: Item[]): Item => (items.length === 1 ? items[0]! : { key: hashText(items.map((i) => i.key).join('+')), paths: items.flatMap((i, k) => regroup(i.paths, k)) });

  const run = async (layers: Layer[]): Promise<Item[]> => {
    let items: Item[] = [];
    for (const l of layers) {
      if (l.hidden) continue;
      if (l.kind === 'folder') {
        const inside = await run(l.children);
        if (inside.length) { const one = joined(inside); items.push(one); const b = boundsOf(one.paths); if (b) bounds[l.id] = b; }
        continue;
      }
      if (l.kind === 'modifier') {
        const t = toolById(l.tool);
        if (t?.kind !== 'modifier' || !items.length) continue;
        const input = l.scope === 'below' ? items[items.length - 1]! : joined(items);
        const key = hashText(JSON.stringify([t.id, t.version, l.params, l.seed, about, input.key]));
        const paths = await make(l, key, () => t.run(input.paths, cleanValues(t.params, l.params, doc.pens), contextFor(page, l.seed)));
        if (!paths) continue;
        items = l.scope === 'below' ? [...items.slice(0, -1), { key, paths }] : [{ key, paths }];
        const b = boundsOf(paths); if (b) bounds[l.id] = b;
        continue;
      }
      let key: string, draw: () => Path[];
      if (l.kind === 'art') {
        key = hashText(JSON.stringify([l.artId, !!arts[l.artId], l.pens, l.fill, l.hatchMm, l.hatchDeg, l.place, about]));
        draw = () => drawArt(l, arts, doc, page);
      } else {
        const t = toolById(l.tool);
        if (t?.kind !== 'generator') continue;
        key = hashText(JSON.stringify([t.id, t.version, l.params, l.seed, l.place, about]));
        draw = () => placed(t.run(cleanValues(t.params, l.params, doc.pens), contextFor(page, l.seed)), l.place, page);
      }
      const paths = await make(l, key, draw);
      if (!paths) continue;
      items.push({ key, paths });
      const b = boundsOf(paths); if (b) bounds[l.id] = b;
    }
    return items;
  };

  const all = await run(page.layers);
  const m = page.cropToMargins ? page.marginMm : 0;
  const paths = clipToBox(all.flatMap((i) => i.paths), { x0: m, y0: m, x1: page.widthMm - m, y1: page.heightMm - m });
  return { paths, errors, bounds };
}

/** Shapes of different layers must not be taken for one shape. */
function regroup(paths: Path[], k: number): Path[] {
  return k ? paths.map((p) => (p.group === undefined ? p : { ...p, group: p.group + k * 10_000_000 })) : paths;
}
