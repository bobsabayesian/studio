/** Circles of many sizes that never touch: each is as large as its place allows. */
import type { Bounds } from './paths';

export interface Circle { x: number; y: number; r: number }

/** `room` says how large a circle may be at a place before any neighbours are looked at. */
export function packCircles(b: Bounds, rand: () => number, p: { min: number; max: number; gap: number; tries: number; most?: number }, room: (x: number, y: number) => number): Circle[] {
  const w = b.x1 - b.x0, h = b.y1 - b.y0, max = Math.max(p.min, p.max), found: Circle[] = [];
  // circles are filed by a grid; one can only be reached from a cell this many cells away
  const cell = Math.max(p.min * 2, Math.min(w, h) / 60), cols = Math.ceil(w / cell) + 1, grid = new Map<number, number[]>();
  const free = (x: number, y: number): number => {
    let r = Math.min(max, room(x, y));
    if (r < p.min) return 0;
    const i0 = Math.floor((x - b.x0) / cell), j0 = Math.floor((y - b.y0) / cell);
    for (let ring = 0; (ring - 1) * cell < r + p.gap; ring++) {
      for (let j = j0 - ring; j <= j0 + ring; j++) for (let i = i0 - ring; i <= i0 + ring; i += j === j0 - ring || j === j0 + ring || !ring ? 1 : 2 * ring) {
        if (i < 0 || j < 0 || i >= cols) continue;
        for (const k of grid.get(j * cols + i) ?? []) { const c = found[k]!; r = Math.min(r, Math.hypot(c.x - x, c.y - y) - c.r - p.gap); if (r < p.min) return 0; }
      }
    }
    return r;
  };
  for (let n = 0; n < p.tries && found.length < (p.most ?? Infinity); n++) {
    const x = b.x0 + rand() * w, y = b.y0 + rand() * h, r = free(x, y);
    if (!r) continue;
    found.push({ x, y, r });
    // a big circle is filed under every cell it covers, so it is found from any side
    for (let j = Math.floor((y - r - b.y0) / cell); j <= Math.floor((y + r - b.y0) / cell); j++) for (let i = Math.floor((x - r - b.x0) / cell); i <= Math.floor((x + r - b.x0) / cell); i++) {
      if (i < 0 || j < 0 || i >= cols) continue;
      const at = grid.get(j * cols + i);
      if (at) at.push(found.length - 1); else grid.set(j * cols + i, [found.length - 1]);
    }
  }
  return found;
}
