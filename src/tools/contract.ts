/**
 * What a tool is. A tool is one file: its settings (which build the control panel, the defaults and the checking of
 * saved files) and one pure function. The same settings, seed and page must always give the same lines.
 *
 * Change what a tool draws for the same settings only with care: people's saved projects are redrawn with it. The
 * fingerprints in test/tools.test.ts fail when that happens.
 */
import type { Bounds, Path, XY } from '../geo/paths';

interface Common { label: string; hint?: string; /** shown only when this is true of the other settings */ when?: (p: Record<string, unknown>) => boolean }
export interface NumberParam extends Common { type: 'number'; default: number; min: number; max: number; step: number; /** 'mm' follows the mm / in choice */ unit?: 'mm' | '°' | '%' | '×' }
export interface ChoiceParam<T extends string = string> extends Common { type: 'choice'; default: T; options: readonly (readonly [T, string])[] }
export interface ToggleParam extends Common { type: 'toggle'; default: boolean }
/** a pen of the document; the default is its place in the rack */
export interface PenParam extends Common { type: 'pen'; default: number }
/** a place on the page, mm from its centre, dragged on the drawing */
export interface PointParam extends Common { type: 'point'; default: XY }
export type Param = NumberParam | ChoiceParam | ToggleParam | PenParam | PointParam;
export type Params = Record<string, Param>;

type ValueOf<P> = P extends NumberParam ? number : P extends ChoiceParam<infer T> ? T : P extends ToggleParam ? boolean : P extends PenParam ? string : P extends PointParam ? XY : never;
export type Values<P extends Params> = { [K in keyof P]: ValueOf<P[K]> };

export const num = (label: string, def: number, min: number, max: number, step = 1, unit?: NumberParam['unit'], more: Partial<NumberParam> = {}): NumberParam => ({ type: 'number', label, default: def, min, max, step, ...(unit ? { unit } : {}), ...more });
export const mm = (label: string, def: number, min: number, max: number, step = 0.1, more: Partial<NumberParam> = {}): NumberParam => num(label, def, min, max, step, 'mm', more);
export const deg = (label: string, def: number, min = -180, max = 180, step = 1, more: Partial<NumberParam> = {}): NumberParam => num(label, def, min, max, step, '°', more);
export const choice = <const T extends string>(label: string, def: NoInfer<T>, options: readonly (readonly [T, string])[], more: Partial<Common> = {}): ChoiceParam<T> => ({ type: 'choice', label, default: def, options, ...more });
export const toggle = (label: string, def: boolean, more: Partial<Common> = {}): ToggleParam => ({ type: 'toggle', label, default: def, ...more });
export const pen = (label = 'Pen', def = 0, more: Partial<Common> = {}): PenParam => ({ type: 'pen', label, default: def, ...more });
export const point = (label: string, def: XY = [0, 0], more: Partial<Common> = {}): PointParam => ({ type: 'point', label, default: def, ...more });

export interface Ctx {
  seed: number;
  /** a new repeatable stream of numbers from the seed; `salt` gives an unrelated one */
  random(salt?: number): () => number;
  /** the page, mm, and the part of it inside the margins */
  page: { w: number; h: number };
  box: Bounds;
  /** the middle of the page, where points are measured from */
  centre: XY;
}

export const CATEGORIES = ['Curves', 'Patterns', 'Repeat', 'Lines', 'Warp', 'Cut'] as const;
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
  guide?: (p: Values<P>) => { circle?: { at: XY; r: number }; axes?: { at: XY; deg: number }[] };
}
export interface Generator<P extends Params = Params> extends ToolBase<P> { kind: 'generator'; run(p: Values<P>, ctx: Ctx): Path[] }
export interface Modifier<P extends Params = Params> extends ToolBase<P> { kind: 'modifier'; run(paths: Path[], p: Values<P>, ctx: Ctx): Path[] }
export type Tool = Generator | Modifier;

export const generator = <P extends Params>(t: Omit<Generator<P>, 'kind'>): Generator => ({ kind: 'generator', ...t }) as unknown as Generator;
export const modifier = <P extends Params>(t: Omit<Modifier<P>, 'kind'>): Modifier => ({ kind: 'modifier', ...t }) as unknown as Modifier;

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
      case 'point': out[key] = Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e5) ? v : p.default; break;
    }
  }
  return out as Values<Params>;
}
