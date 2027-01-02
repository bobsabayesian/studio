/**
 * What a tool is. A tool is one file: its settings (which build the control panel, the defaults and the checking of
 * saved files) and one pure function. The same settings, seed and page must always give the same lines.
 *
 * Change what a tool draws for the same settings only with care: people's saved projects are redrawn with it. The
 * fingerprints in test/tools.test.ts fail when that happens.
 */
import type { Bounds, Path, XY } from '../geo/paths';

interface Common { label: string; hint?: string; /** shown only when this is true of the other settings */ when?: (p: Record<string, unknown>) => boolean }
export interface NumberParam extends Common { type: 'number'; default: number; min: number; max: number; step: number; /** 'mm' follows the mm / in choice */ unit?: 'mm' | '°' | '%' | '×'; /** names for 1, 2, 3…, such as a table's columns: they are then picked from a list */ names?: (p: Record<string, unknown>) => string[] }
export interface ChoiceParam<T extends string = string> extends Common { type: 'choice'; default: T; options: readonly (readonly [T, string])[] }
export interface ToggleParam extends Common { type: 'toggle'; default: boolean }
/** a pen of the document; the default is its place in the rack */
export interface PenParam extends Common { type: 'pen'; default: number }
/** a place on the page, mm from its centre, dragged on the drawing */
export interface PointParam extends Common { type: 'point'; default: XY }
/** another layer, lower in the stack, whose lines the tool uses: read them with ctx.layer(). Kept as its id, '' for none */
export interface LayerParam extends Common { type: 'layer'; /** what is used when no layer is chosen */ none: string }
/** several places, dragged on the drawing. With `rest`, there is always one for each resting place, and its value is how far it was moved */
export interface PointsParam extends Common { type: 'points'; default: XY[]; min: number; max: number; /** joined up in order: a new one goes into the nearest stretch */ line?: boolean; rest?: (frame: { w: number; h: number }) => XY[]; /** the places the tool chose by itself, offered for moving by hand */ from?: (p: Record<string, unknown>, ctx: Ctx) => XY[] }
/** a picture, kept beside the artwork: read it with ctx.image() */
export interface ImageParam extends Common { type: 'image'; none: string }
/** words, or with `table` rows of numbers; `lines` gives a box for several lines */
export interface TextParam extends Common { type: 'text'; default: string; max: number; lines?: boolean; table?: boolean }
/** `artId` is the name the server looks for when it clears away files no project uses */
export type ImageRef = { artId: string } | null;
/** Places on the edge of a tile joined in pairs, by number. They are joined by dragging on a picture of the tile, which the tool describes. */
export type Link = [number, number];
export interface TileFace { corners: XY[]; ports: XY[]; draw(links: Link[]): XY[][] }
export interface LinksParam extends Common { type: 'links'; max: number; /** the tile, one unit to a side */ face(p: Record<string, unknown>): TileFace; /** the joins the tool chooses when there are none by hand */ start(p: Record<string, unknown>, ctx: Ctx): Link[] }
/** Cells set by hand, as [column, row, state]: a click on the drawing changes the one under it */
export type Mark = [number, number, number];
export interface MarksParam extends Common { type: 'marks'; max: number; press(p: Record<string, unknown>, ctx: Ctx, at: XY): Mark | null }
export type Param = LinksParam | MarksParam | NumberParam | ChoiceParam | ToggleParam | PenParam | PointParam | LayerParam | PointsParam | ImageParam | TextParam;
export type Params = Record<string, Param>;

type ValueOf<P> = P extends NumberParam ? number : P extends ChoiceParam<infer T> ? T : P extends ToggleParam ? boolean : P extends PenParam ? string : P extends PointParam ? XY : P extends LayerParam ? string : P extends PointsParam ? XY[] : P extends ImageParam ? ImageRef : P extends LinksParam ? Link[] : P extends MarksParam ? Mark[] : P extends TextParam ? string : never;
export type Values<P extends Params> = { [K in keyof P]: ValueOf<P[K]> };

export const num = (label: string, def: number, min: number, max: number, step = 1, unit?: NumberParam['unit'], more: Partial<NumberParam> = {}): NumberParam => ({ type: 'number', label, default: def, min, max, step, ...(unit ? { unit } : {}), ...more });
export const mm = (label: string, def: number, min: number, max: number, step = 0.1, more: Partial<NumberParam> = {}): NumberParam => num(label, def, min, max, step, 'mm', more);
export const deg = (label: string, def: number, min = -180, max = 180, step = 1, more: Partial<NumberParam> = {}): NumberParam => num(label, def, min, max, step, '°', more);
export const choice = <const T extends string>(label: string, def: NoInfer<T>, options: readonly (readonly [T, string])[], more: Partial<Common> = {}): ChoiceParam<T> => ({ type: 'choice', label, default: def, options, ...more });
export const toggle = (label: string, def: boolean, more: Partial<Common> = {}): ToggleParam => ({ type: 'toggle', label, default: def, ...more });
export const pen = (label = 'Pen', def = 0, more: Partial<Common> = {}): PenParam => ({ type: 'pen', label, default: def, ...more });
export const point = (label: string, def: XY = [0, 0], more: Partial<Common> = {}): PointParam => ({ type: 'point', label, default: def, ...more });

export const layer = (label: string, none: string, more: Partial<Common> = {}): LayerParam => ({ type: 'layer', label, none, ...more });
export const points = (label: string, def: XY[], more: Partial<PointsParam> = {}): PointsParam => ({ type: 'points', label, default: def, min: 0, max: 200, ...more });
export const image = (label: string, none: string, more: Partial<Common> = {}): ImageParam => ({ type: 'image', label, none, ...more });
export const text = (label: string, def: string, more: Partial<TextParam> = {}): TextParam => ({ type: 'text', label, default: def, max: 200, ...more });

export const links = (label: string, more: Omit<LinksParam, 'type' | 'label' | 'max'>): LinksParam => ({ type: 'links', label, max: 100, ...more });
export const marks = (label: string, press: MarksParam['press'], more: Partial<Common> = {}): MarksParam => ({ type: 'marks', label, max: 2000, press, ...more });

/** A picture's darkness at a place on it, 0 white to 1 black; u and v run from 0 to 1 across and down. */
export interface Picture { aspect: number; dark(u: number, v: number): number }

export interface Ctx {
  seed: number;
  /** a new repeatable stream of numbers from the seed; `salt` gives an unrelated one */
  random(salt?: number): () => number;
  /** the page, mm, and the part of it inside the margins */
  page: { w: number; h: number };
  box: Bounds;
  /** the middle of the page, where points are measured from */
  centre: XY;
  /** the ids of the document's pens, in rack order */
  pens: readonly string[];
  /** the lines of a chosen layer, or null when none is chosen */
  layer(id: string): Path[] | null;
  /** a chosen picture, or null when none is chosen */
  image(ref: ImageRef): Picture | null;
}

export const CATEGORIES = ['Curves', 'Patterns', 'Tiles', 'Layouts', 'Repeat', 'Lines', 'Combine', 'Warp', 'Cut'] as const;
interface ToolBase<P extends Params> {
  id: string;
  /** goes up when the same settings start to give different lines */
  version: number;
  name: string;
  category: (typeof CATEGORIES)[number];
  description: string;
  /** other words people might search for */
  keywords?: string;
  /** false when a seed changes nothing, so none is offered */
  seeded: boolean;
  params: P;
  /** shapes to show on the drawing while the layer is selected, mm from the page's centre */
  guide?: (p: Values<P>) => { circle?: { at: XY; r: number }; axes?: { at: XY; deg: number }[]; line?: XY[]; box?: { at: XY; w: number; h: number } };
  /** settings that make a clear small picture for the catalogue; a modifier's changes the drawing of the tool `on` */
  thumb?: { params?: Record<string, unknown>; on?: string; onParams?: Record<string, unknown>; onScale?: number };
}
export interface Generator<P extends Params = Params> extends ToolBase<P> { kind: 'generator'; run(p: Values<P>, ctx: Ctx): Path[] }
export interface Modifier<P extends Params = Params> extends ToolBase<P> { kind: 'modifier'; run(paths: Path[], p: Values<P>, ctx: Ctx): Path[] }
export type Tool = Generator | Modifier;

export const generator = <P extends Params>(t: Omit<Generator<P>, 'kind'>): Generator => ({ kind: 'generator', ...t }) as unknown as Generator;
export const modifier = <P extends Params>(t: Omit<Modifier<P>, 'kind'>): Modifier => ({ kind: 'modifier', ...t }) as unknown as Modifier;

const whole = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((q) => Number.isInteger(q) && q >= 0 && q < 1000);
const isPoint = (v: unknown): v is XY => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e5);

/** Settings made safe: anything missing, of the wrong kind or out of range becomes something the tool can use. */
export function cleanValues(params: Params, raw: unknown, pens: readonly { id: string }[]): Values<Params> {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, p] of Object.entries(params)) {
    const v = Object.hasOwn(given, key) ? given[key] : undefined;
    switch (p.type) {
      case 'number': out[key] = typeof v === 'number' && Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.default; break;
      case 'choice': out[key] = p.options.some(([o]) => o === v) ? v : p.default; break;
      case 'toggle': out[key] = typeof v === 'boolean' ? v : p.default; break;
      case 'pen': out[key] = pens.some((q) => q.id === v) ? v : (pens[p.default % Math.max(1, pens.length)]?.id ?? ''); break;
      case 'point': out[key] = isPoint(v) ? v : p.default; break;
      case 'points': { const q = Array.isArray(v) ? v.filter(isPoint).slice(0, p.max) : []; out[key] = Array.isArray(v) && q.length >= p.min && (!p.rest || q.length === p.default.length) ? q : p.default; break; }
      case 'text': out[key] = typeof v === 'string' ? v.slice(0, p.max) : p.default; break;
      case 'layer': out[key] = typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : ''; break;
      case 'links': out[key] = (Array.isArray(v) ? v : []).filter((q): q is Link => whole(q, 2) && q[0] !== q[1]).slice(0, p.max); break;
      case 'marks': out[key] = (Array.isArray(v) ? v : []).filter((q): q is Mark => whole(q, 3)).slice(0, p.max); break;
      case 'image': { const id = (v as ImageRef | undefined)?.artId; out[key] = typeof id === 'string' && /^[0-9a-f]{32}$/.test(id) ? { artId: id } : null; break; }
    }
  }
  return out as Values<Params>;
}
