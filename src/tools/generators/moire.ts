import { assertSize, clipToBox, type Path, type XY } from '../../geo/paths';
import { areaOf, areaParams } from '../area';
import { deg, generator, mm, num, pen } from '../contract';

export const moireCurtain = generator({
  id: 'moire-curtain', version: 1, name: 'Moiré Curtain', category: 'Patterns', seeded: false,
  description: 'Sheets of stripes that differ a little, so slow bands appear where they overlap.',
  keywords: 'interference stripes lines',
  params: {
    ...areaParams,
    sets: num('Sheets', 2, 2, 3), pitch: mm('Line spacing', 1.5, 0.2, 30, 0.1),
    angle: deg('Direction', 90, -90, 90), offset: deg('Turn between sheets', 3, -45, 45, 0.1),
    stretch: num('Spacing difference', 0, -20, 20, 0.1, '%'),
    amplitude: mm('Wave height', 4, 0, 60, 0.5), wavelength: mm('Wave length', 90, 5, 600, 1),
    slide: num('Slide the wave', 25, 0, 100, 1, '%', { hint: 'How far each sheet’s wave is shifted along' }),
    pen1: pen('Sheet 1', 0), pen2: pen('Sheet 2', 1), pen3: pen('Sheet 3', 2, { when: (p) => p.sets === 3 }),
  },
  thumb: { params: { pitch: 3 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), [cx, cy] = ctx.centre;
    const reach = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2;
    const out: Path[] = [];
    for (let s = 0; s < Math.round(p.sets); s++) {
      const pitch = p.pitch * (1 + (p.stretch * s) / 100), a = ((p.angle + p.offset * s) * Math.PI) / 180, c = Math.cos(a), k = Math.sin(a);
      const step = p.amplitude > 0 ? Math.min(2, p.wavelength / 40) : reach * 2;
      const rows = Math.ceil((reach + p.amplitude) / pitch), n = Math.ceil((2 * reach) / step);
      assertSize(rows * 2 * n);
      for (let j = -rows; j <= rows; j++) {
        const pts: XY[] = [];
        for (let i = 0; i <= n; i++) {
          const u = -reach + (2 * reach * i) / n;
          const v = j * pitch + p.amplitude * Math.sin(2 * Math.PI * (u / p.wavelength + (p.slide * s) / 100));
          pts.push([cx + u * c - v * k, cy + u * k + v * c]);
        }
        out.push({ pts, closed: false, pen: [p.pen1, p.pen2, p.pen3][s]! });
      }
    }
    return clipToBox(out, b);
  },
});
