import { cleanValues, type Generator, type Modifier } from '../src/tools/contract';
import { toolById } from '../src/tools/registry';
import { contextFor, evaluatePage, type Sources } from '../src/engine/evaluate';
import { DEFAULT_PENS, newDoc, type Doc, type Layer } from '../src/doc/types';
import type { Path, XY } from '../src/geo/paths';

export const PAGE = { widthMm: 210, heightMm: 297, marginMm: 15 };
export const C: XY = [105, 148.5];
export const sources = (over: Partial<Sources> = {}): Sources => ({ pens: DEFAULT_PENS.map((p) => p.id), layer: () => null, image: () => null, ...over });
export const draw = (id: string, params: object = {}, seed = 1, page = PAGE, over: Partial<Sources> = {}) => { const t = toolById(id) as Generator; return t.run(cleanValues(t.params, params, DEFAULT_PENS), contextFor(page, seed, sources(over))); };
export const change = (id: string, paths: Path[], params: object = {}, seed = 1, over: Partial<Sources> = {}) => { const t = toolById(id) as Modifier; return t.run(paths, cleanValues(t.params, params, DEFAULT_PENS), contextFor(PAGE, seed, sources(over))); };
export const square = (x: number, y: number, s: number, more: Partial<Path> = {}): Path => ({ pts: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], closed: true, pen: 'black', ...more });
export const line = (...pts: XY[]): Path => ({ pts, closed: false, pen: 'black' });
export const docWith = (...layers: Layer[]): Doc => { const d = newDoc('Test'); d.pages[0]!.layers = layers; return d; };
export const evaluate = (d: Doc, ...rest: Parameters<typeof evaluatePage> extends [unknown, unknown, ...infer R] ? R : never) => evaluatePage(d, d.pages[0]!, ...rest);
export const near = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
