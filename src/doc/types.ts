import { cleanShapes, type Shape } from '../draw/shapes';
import { cleanValues } from '../tools/contract';
import { toolById } from '../tools/registry';

export interface Pen { id: string; name: string; color: string; widthMm: number }

interface LayerBase { id: string; name: string; hidden?: boolean; locked?: boolean }
/** Where a generator's or an artwork's lines sit: moved from the middle of the page, turned and scaled. */
export interface Placement { x: number; y: number; turn: number; scale: number }
export interface GeneratorLayer extends LayerBase { kind: 'generator'; tool: string; version: number; params: Record<string, unknown>; seed: number; place: Placement }
export interface ModifierLayer extends LayerBase { kind: 'modifier'; tool: string; version: number; params: Record<string, unknown>; seed: number; /** the one layer directly below, or everything below in the same folder */ scope: 'below' | 'all' }
export type ArtFill = 'outline' | 'hatch' | 'both' | 'skip';
export interface ArtLayer extends LayerBase { kind: 'art'; artId: string; place: Placement; /** which pen draws each colour of the file; '' leaves it out */ pens: Record<string, string>; fill: ArtFill; hatchMm: number; hatchDeg: number }
export interface FolderLayer extends LayerBase { kind: 'folder'; children: Layer[] }
/** Shapes drawn by hand, in mm from the middle of the page. */
export interface DrawingLayer extends LayerBase { kind: 'drawing'; shapes: Shape[]; place: Placement }
/** A photo to draw over. It is only ever seen in the editor: nothing exported holds it. */
export interface ReferenceLayer extends LayerBase { kind: 'reference'; artId: string; place: Placement; /** 0 to 1 */ opacity: number }
export type Layer = DrawingLayer | ReferenceLayer | GeneratorLayer | ModifierLayer | ArtLayer | FolderLayer;

export interface Page { id: string; widthMm: number; heightMm: number; marginMm: number; paper: string; cropToMargins: boolean; /** bottom first */ layers: Layer[] }
/** The project. Several pages are allowed for from the start; the editor shows the first. */
export interface Doc { format: 'studio'; version: 1; name: string; pens: Pen[]; pages: Page[] }

/** Imported artwork, kept apart from the document (it can be large and never changes) under a hash of its content. */
export interface Art { widthMm: number; heightMm: number; shapes: ArtShape[]; /** a photo a tool reads tones from: one byte a pixel, 0 black, in base64. It has no shapes. */ picture?: { w: number; h: number; data: string }; /** a photo in colour to draw over, as a picture file in base64. It has no shapes either. */ photo?: { type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } }
/** Path data in mm, with absolute M, L, C and Z only. A filled shape's sub-paths belong together, so holes stay holes. */
export interface ArtShape { d: string; color: string; fill: boolean; evenOdd?: boolean }
export type Arts = Record<string, Art>;

export const PAPERS: readonly (readonly [string, number, number])[] = [
  ['A6', 105, 148], ['A5', 148, 210], ['A4', 210, 297], ['A3', 297, 420], ['A2', 420, 594], ['A1', 594, 841],
  ['5 × 7 in', 127, 177.8], ['Letter', 215.9, 279.4], ['9 × 12 in', 228.6, 304.8], ['11 × 14 in', 279.4, 355.6], ['Tabloid', 279.4, 431.8], ['18 × 24 in', 457.2, 609.6],
];
export const MIN_PAGE_MM = 20, MAX_PAGE_MM = 2000;

export const newId = (): string => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const DEFAULT_PENS: Pen[] = [
  { id: 'black', name: 'Black', color: '#1c1b19', widthMm: 0.3 },
  { id: 'red', name: 'Red', color: '#d0342c', widthMm: 0.3 },
  { id: 'blue', name: 'Blue', color: '#1f4fa3', widthMm: 0.3 },
];
export const HOME: Placement = { x: 0, y: 0, turn: 0, scale: 1 };

export function newDoc(name = 'Untitled'): Doc {
  return { format: 'studio', version: 1, name, pens: DEFAULT_PENS.map((p) => ({ ...p })), pages: [{ id: newId(), widthMm: 210, heightMm: 297, marginMm: 15, paper: '#ffffff', cropToMargins: true, layers: [] }] };
}

/** A new layer of a tool, with its default settings. */
export function toolLayer(toolId: string, pens: Pen[], seed = 1): GeneratorLayer | ModifierLayer {
  const t = toolById(toolId);
  if (!t) throw new Error(`no tool ${toolId}`);
  const base = { id: newId(), name: t.name, tool: t.id, version: t.version, params: cleanValues(t.params, {}, pens), seed };
  return t.kind === 'generator' ? { kind: 'generator', ...base, place: { ...HOME } } : { kind: 'modifier', ...base, scope: 'all' };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const numIn = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
const textOr = (v: unknown, def: string, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : def);
const colorOr = (v: unknown, def: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : def);
export const ART_ID = /^[0-9a-f]{32}$/;
export const MAX_LAYERS = 500;

/** A project read from a file or the server, made safe to use; null when it is not one. Layers of tools this version does not have are left out and named in `lost`. */
export function cleanDoc(raw: unknown): { doc: Doc; lost: string[] } | null {
  if (!isObj(raw) || raw.format !== 'studio' || raw.version !== 1 || !Array.isArray(raw.pages)) return null;
  const lost: string[] = [];
  const ids = new Set<string>();
  const idOf = (v: unknown) => { const id = typeof v === 'string' && /^[\w-]{1,40}$/.test(v) && !ids.has(v) ? v : newId(); ids.add(id); return id; };
  let pens = (Array.isArray(raw.pens) ? raw.pens : []).filter(isObj).slice(0, 40).map((p): Pen => ({ id: idOf(p.id), name: textOr(p.name, 'Pen', 60), color: colorOr(p.color, '#1c1b19'), widthMm: numIn(p.widthMm, 0.05, 20, 0.3) }));
  if (!pens.length) pens = DEFAULT_PENS.map((p) => ({ ...p }));
  const place = (v: unknown): Placement => { const p = isObj(v) ? v : {}; return { x: numIn(p.x, -5000, 5000, 0), y: numIn(p.y, -5000, 5000, 0), turn: numIn(p.turn, -360, 360, 0), scale: numIn(p.scale, 0.01, 100, 1) }; };
  let count = 0;
  const layers = (list: unknown, depth: number): Layer[] => (Array.isArray(list) ? list : []).flatMap((l): Layer[] => {
    if (!isObj(l) || ++count > MAX_LAYERS || depth > 8) return [];
    const base = { id: idOf(l.id), name: textOr(l.name, 'Layer'), ...(l.hidden === true ? { hidden: true } : {}), ...(l.locked === true ? { locked: true } : {}) };
    if (l.kind === 'folder') return [{ ...base, kind: 'folder', children: layers(l.children, depth + 1) }];
    if (l.kind === 'drawing') return [{ ...base, kind: 'drawing', shapes: cleanShapes(l.shapes, pens.map((p) => p.id), idOf), place: place(l.place) }];
    if (l.kind === 'reference') {
      if (typeof l.artId !== 'string' || !ART_ID.test(l.artId)) { lost.push(base.name); return []; }
      return [{ ...base, kind: 'reference', artId: l.artId, place: place(l.place), opacity: numIn(l.opacity, 0.05, 1, 0.5) }];
    }
    if (l.kind === 'art') {
      if (typeof l.artId !== 'string' || !ART_ID.test(l.artId)) { lost.push(base.name); return []; }
      const map = isObj(l.pens) ? Object.entries(l.pens).slice(0, 200).filter((e): e is [string, string] => typeof e[1] === 'string' && (e[1] === '' || pens.some((p) => p.id === e[1]))) : [];
      const fill = (['outline', 'hatch', 'both', 'skip'] as const).find((f) => f === l.fill) ?? 'outline';
      return [{ ...base, kind: 'art', artId: l.artId, place: place(l.place), pens: Object.fromEntries(map), fill, hatchMm: numIn(l.hatchMm, 0.1, 50, 0.6), hatchDeg: numIn(l.hatchDeg, -180, 180, 45) }];
    }
    const t = typeof l.tool === 'string' ? toolById(l.tool) : undefined;
    if (!t || t.kind !== l.kind) { lost.push(base.name); return []; }
    const more = { ...base, tool: t.id, version: t.version, params: cleanValues(t.params, l.params, pens), seed: Math.round(numIn(l.seed, 0, 1e9, 1)) };
    return [t.kind === 'generator' ? { ...more, kind: 'generator', place: place(l.place) } : { ...more, kind: 'modifier', scope: l.scope === 'below' ? 'below' : 'all' }];
  });
  const pages = raw.pages.filter(isObj).slice(0, 50).map((p): Page => {
    const widthMm = numIn(p.widthMm, MIN_PAGE_MM, MAX_PAGE_MM, 210), heightMm = numIn(p.heightMm, MIN_PAGE_MM, MAX_PAGE_MM, 297);
    return { id: idOf(p.id), widthMm, heightMm, marginMm: numIn(p.marginMm, 0, Math.min(widthMm, heightMm) / 2 - 5, 15), paper: colorOr(p.paper, '#ffffff'), cropToMargins: p.cropToMargins !== false, layers: layers(p.layers, 0) };
  });
  if (!pages.length) return null;
  return { doc: { format: 'studio', version: 1, name: textOr(raw.name, 'Untitled', 60), pens, pages }, lost };
}
