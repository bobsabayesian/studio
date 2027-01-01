import { distanceAt, layerField } from '../../geo/field';
import { swirl } from '../../geo/noise';
import type { Path } from '../../geo/paths';
import { flowRows } from '../../geo/streamlines';
import { areaOf, areaParams } from '../area';
import { choice, deg, generator, layer, mm, num, pen, toggle } from '../contract';

export const flowField = generator({
  id: 'flow-field', version: 1, name: 'Flow Field', category: 'Curves', seeded: true,
  description: 'Evenly spaced lines carried along by a drifting current.',
  keywords: 'noise streamlines hair wind curl',
  params: {
    ...areaParams,
    spacing: mm('Line spacing', 3, 0.4, 40, 0.1), scale: mm('Size of the swirls', 80, 5, 1000, 1),
    curl: num('Curl', 60, 0, 300, 1, '%'), angle: deg('Direction', 0),
    style: choice('Turns', 'smooth', [['smooth', 'Smooth'], ['stepped', 'In steps of 45°']]),
    longest: mm('Longest line', 0, 0, 2000, 5, { hint: '0 lets lines run as far as they can' }),
    around: layer('Flow round', 'Nothing', { hint: 'Lines part round the shapes of that layer' }), clear: mm('Keep clear by', 2, 0, 50, 0.5, { when: (p) => !!p.around }),
    border: toggle('Border', false), pen: pen(),
  },
  thumb: { params: { spacing: 4 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), base = (p.angle * Math.PI) / 180, turn = (p.curl / 100) * Math.PI;
    const round = ctx.layer(p.around), field = round?.length ? layerField(round, b).field : null, reach = Math.max(6, p.spacing * 5);
    const angleAt = (x: number, y: number) => {
      let a = base + turn * swirl(x - ctx.centre[0], y - ctx.centre[1], p.scale, ctx.seed);
      if (field) {
        // near a shape, turn to run along its edge, whichever way is less of a turn
        const d = distanceAt(field, x, y) - p.clear;
        if (d < reach) {
          const e = field.step, gx = distanceAt(field, x + e, y) - distanceAt(field, x - e, y), gy = distanceAt(field, x, y + e) - distanceAt(field, x, y - e);
          let turnBy = Math.atan2(gx, -gy) - a;
          turnBy -= Math.PI * Math.round(turnBy / Math.PI);
          a += turnBy * (1 - Math.max(0, d) / reach) ** 1.5;
        }
      }
      return p.style === 'stepped' ? Math.round(a / (Math.PI / 4)) * (Math.PI / 4) : a;
    };
    const lines = flowRows({ x0: b.x0, y0: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }, { spacingMm: p.spacing, coverage: field ? (x, y) => (distanceAt(field, x, y) >= Math.max(p.clear, 0.02) ? 1 : 0) : () => 1, minCoverage: 0, angleAt, seed: ctx.seed, ...(p.longest > 0 ? { maxLengthMm: p.longest, minLengthMm: Math.min(p.longest / 2, Math.max(1.5, p.spacing * 2)) } : {}) });
    const out = lines.map((pts): Path => ({ pts, closed: false, pen: p.pen }));
    if (p.border) out.push({ pts: [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]], closed: true, pen: p.pen });
    return out;
  },
});
