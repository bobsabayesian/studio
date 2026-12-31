import type { Bounds } from '../geo/paths';
import { num, type Ctx } from './contract';

/** Settings for tools that fill a rectangle: a share of the page inside its margins. */
export const areaParams = { width: num('Width', 100, 5, 100, 1, '%', { hint: 'Of the page inside its margins' }), height: num('Height', 100, 5, 100, 1, '%') };
export function areaOf(p: { width: number; height: number }, { box, centre }: Ctx): Bounds {
  const w = ((box.x1 - box.x0) * p.width) / 200, h = ((box.y1 - box.y0) * p.height) / 200;
  return { x0: centre[0] - w, y0: centre[1] - h, x1: centre[0] + w, y1: centre[1] + h };
}
