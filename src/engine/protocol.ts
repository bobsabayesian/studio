import type { Art, Doc } from '../doc/types';
import type { Shape } from '../draw/shapes';
import type { Bounds, XY } from '../geo/paths';
import type { Counts, PenPlot } from './plot';

export type Request = { type: 'art'; id: string; art: Art } | { type: 'draw'; job: number; doc: Doc } | { type: 'stop'; job: number } | { type: 'pick'; ask: number; at: XY; reach: number } | { type: 'shapes'; ask: number; id: string };
/** A layer's lines as shapes to edit, as they lie on the page, and the layers that stand for them now; or why not. */
export type Turned = { shapes: Shape[]; from: string[] } | { error: string };
export interface Drawing { plot: PenPlot[]; counts: Counts; errors: Record<string, string>; bounds: Record<string, Bounds>; ms: number }
export type Response = { type: 'drawn'; job: number; drawing: Drawing } | { type: 'stopped'; job: number } | { type: 'failed'; job: number; message: string } | { type: 'picked'; ask: number; id: string | null } | { type: 'turned'; ask: number; turned: Turned };
