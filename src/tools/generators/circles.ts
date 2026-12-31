import { assertSize, circlePts, type Path } from '../../geo/paths';
import { areaOf, areaParams } from '../area';
import { choice, generator, mm, num, pen } from '../contract';

export const circlePacking = generator({
  id: 'circle-packing', version: 1, name: 'Circle Packing', category: 'Patterns', seeded: true,
  description: 'Circles of many sizes fitted together without touching.',
  keywords: 'bubbles dots pebbles',
  params: {
    ...areaParams,
    shape: choice('Inside', 'rectangle', [['rectangle', 'Rectangle'], ['oval', 'Oval']]),
    min: mm('Smallest radius', 1, 0.3, 50, 0.1), max: mm('Largest radius', 15, 0.5, 300, 0.5), gap: mm('Gap', 0.5, 0, 20, 0.1),
    tries: num('Fullness', 60, 1, 100, 1, '%'), rings: num('Rings in each', 1, 1, 20), pen: pen(),
  },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), rand = ctx.random(), w = b.x1 - b.x0, h = b.y1 - b.y0, max = Math.max(p.min, p.max), [cx, cy] = ctx.centre;
    const found: { x: number; y: number; r: number }[] = [];
    // circles are filed by a grid; one can only be reached from a cell this many cells away
    const cell = Math.max(p.min * 2, Math.min(w, h) / 60), cols = Math.ceil(w / cell) + 1, grid = new Map<number, number[]>();
    const tries = Math.min(400_000, Math.ceil((((w * h) / (p.min * p.min)) * p.tries) / 25));
    const room = (x: number, y: number): number => {
      let r = max;
      if (p.shape === 'rectangle') r = Math.min(r, x - b.x0, b.x1 - x, y - b.y0, b.y1 - y);
      // an oval shrunk about its middle, widened by the rest of its shorter half, stays inside the whole one
      else r = Math.min(r, (1 - Math.hypot((x - cx) / (w / 2), (y - cy) / (h / 2))) * Math.min(w, h) / 2);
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
    for (let n = 0; n < tries; n++) {
      const x = b.x0 + rand() * w, y = b.y0 + rand() * h, r = room(x, y);
      if (!r) continue;
      found.push({ x, y, r });
      // a big circle is filed under every cell it covers, so it is found from any side
      for (let j = Math.floor((y - r - b.y0) / cell); j <= Math.floor((y + r - b.y0) / cell); j++) for (let i = Math.floor((x - r - b.x0) / cell); i <= Math.floor((x + r - b.x0) / cell); i++) {
        if (i < 0 || j < 0 || i >= cols) continue;
        const at = grid.get(j * cols + i);
        if (at) at.push(found.length - 1); else grid.set(j * cols + i, [found.length - 1]);
      }
    }
    const rings = Math.round(p.rings);
    assertSize(found.length * rings * 40);
    return found.flatMap((c, k) => Array.from({ length: rings }, (_, i): Path => ({ pts: circlePts(c.x, c.y, (c.r * (rings - i)) / rings), closed: true, pen: p.pen, group: k * rings + i })));
  },
});
