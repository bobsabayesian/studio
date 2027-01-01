import { boundsOfShapes, distanceAt, distanceField, gridStep, shapesOf } from '../../geo/field';
import { packCircles } from '../../geo/pack';
import { assertSize, circlePts, ToolError, type Path } from '../../geo/paths';
import { areaOf, areaParams } from '../area';
import { choice, generator, layer, mm, num, pen } from '../contract';

const free = (p: Record<string, unknown>) => !p.within;

export const circlePacking = generator({
  id: 'circle-packing', version: 1, name: 'Circle Packing', category: 'Patterns', seeded: true,
  description: 'Circles of many sizes fitted together without touching.',
  keywords: 'bubbles dots pebbles',
  params: {
    within: layer('Fill', 'An area of the page'),
    width: { ...areaParams.width, when: free }, height: { ...areaParams.height, when: free },
    shape: choice('Shape', 'rectangle', [['rectangle', 'Rectangle'], ['oval', 'Oval']], { when: free }),
    min: mm('Smallest radius', 1, 0.3, 50, 0.1), max: mm('Largest radius', 15, 0.5, 300, 0.5), gap: mm('Gap', 0.5, 0, 20, 0.1),
    tries: num('Fullness', 60, 1, 100, 1, '%'), rings: num('Rings in each', 1, 1, 20), pen: pen(),
  },
  thumb: { params: { min: 3 } },
  run(p, ctx): Path[] {
    const within = ctx.layer(p.within), shapes = within && shapesOf(within);
    if (shapes && !shapes.length) throw new ToolError('The chosen layer has no closed shape to fill.');
    const b = shapes ? boundsOfShapes(shapes) : areaOf(p, ctx), w = b.x1 - b.x0, h = b.y1 - b.y0, [cx, cy] = ctx.centre;
    const field = shapes && distanceField(shapes, { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 }, gridStep(b));
    const tries = Math.min(400_000, Math.ceil((((w * h) / (p.min * p.min)) * p.tries) / 25));
    const found = packCircles(b, ctx.random(), { ...p, tries }, (x, y) => (field
      ? -distanceAt(field, x, y) - 0.02
      : p.shape === 'rectangle' ? Math.min(x - b.x0, b.x1 - x, y - b.y0, b.y1 - y)
      // an oval shrunk about its middle, widened by the rest of its shorter half, stays inside the whole one
      : (1 - Math.hypot((x - cx) / (w / 2), (y - cy) / (h / 2))) * Math.min(w, h) / 2));
    const rings = Math.round(p.rings);
    assertSize(found.length * rings * 40);
    return found.flatMap((c, k) => Array.from({ length: rings }, (_, i): Path => ({ pts: circlePts(c.x, c.y, (c.r * (rings - i)) / rings), closed: true, pen: p.pen, group: k * rings + i })));
  },
});
