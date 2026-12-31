/** The drawing as the page shows and exports it: one entry per pen, in rack order, with points in flat arrays that move between threads at no cost. */
import type { Pen } from '../doc/types';
import { drawn, lengthOf, type Path, type XY } from '../geo/paths';

export interface PenPlot { pen: string; xy: Float64Array; /** where each path starts, counted in points, and one more for the end */ starts: Uint32Array; closed: Uint8Array }
export interface Counts { paths: number; points: number; /** times the pen is raised, without any reordering */ lifts: number; lengthMm: number }

export function packPlot(paths: Path[], pens: Pen[]): PenPlot[] {
  return pens.flatMap((pen) => {
    const mine = paths.filter((p) => p.pen === pen.id);
    if (!mine.length) return [];
    const starts = new Uint32Array(mine.length + 1), closed = new Uint8Array(mine.length);
    let n = 0;
    mine.forEach((p, i) => { starts[i] = n; closed[i] = p.closed ? 1 : 0; n += p.pts.length; });
    starts[mine.length] = n;
    const xy = new Float64Array(n * 2);
    let k = 0;
    for (const p of mine) for (const [x, y] of p.pts) { xy[k++] = x; xy[k++] = y; }
    return [{ pen: pen.id, xy, starts, closed }];
  });
}
export function unpackPlot(plot: PenPlot[]): Path[] {
  return plot.flatMap(({ pen, xy, starts, closed }) => Array.from(closed, (c, i): Path => {
    const pts: XY[] = [];
    for (let k = starts[i]!; k < starts[i + 1]!; k++) pts.push([xy[2 * k]!, xy[2 * k + 1]!]);
    return { pts, closed: !!c, pen };
  }));
}
/** What the exported file holds. The pen goes up after every path. */
export function countPlot(paths: Path[]): Counts {
  let points = 0, lengthMm = 0;
  for (const p of paths) { const line = drawn(p); points += line.length; lengthMm += lengthOf(line); }
  return { paths: paths.length, points, lifts: paths.length, lengthMm };
}
