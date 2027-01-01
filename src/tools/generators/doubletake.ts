import { circlePts, clipToBox, transformPaths, boundsOf, type Bounds, type Path, type XY } from '../../geo/paths';
import { choice, deg, generator, layer, mm, pen, point, toggle } from '../contract';

const WORD = { a: 'One side', b: 'Other side' };
export const doubleTake = generator({
  id: 'double-take', version: 1, name: 'Double Take', category: 'Layouts', seeded: false,
  description: 'Two drawings cut into strips and laid in turn. Folded like an accordion, the print shows one from the left and the other from the right.', keywords: 'accordion fold agamograph lenticular two pictures strips pleat',
  params: {
    a: layer(WORD.a, 'Circles'), b: layer(WORD.b, 'Stripes'), pitch: mm('Fold every', 10, 2, 100, 0.5), width: mm('Width of each picture', 90, 4, 1500, 1, { hint: 'The print is twice as wide, before it is folded' }), height: mm('Height', 120, 2, 1500, 1),
    show: choice('Show', 'print', [['print', 'The print'], ['folded', 'Folded, from in front'], ['left', 'Folded, from the left'], ['right', 'Folded, from the right']], { hint: 'Go back to the print before you export' }), angle: deg('Folded to', 90, 20, 180, 1, { when: (p) => p.show === 'folded', hint: 'The angle between two strips' }), at: point('Middle'),
    frame: toggle('Cutting line round it', true), score: toggle('Fold lines', true, { hint: 'Score these with a blunt tool, or plot them lightly' }), scorePen: pen('Fold line pen', 2, { when: (p) => !!p.score }), penA: pen('Circles pen', 0, { when: (p) => !p.a }), penB: pen('Stripes pen', 1, { when: (p) => !p.b }),
  },
  thumb: { params: { width: 60, height: 90, pitch: 12 } },
  run(p, ctx): Path[] {
    // whole strips only, so both pictures are complete
    const n = Math.max(1, Math.round(p.width / p.pitch)), w = p.width / n, H = p.height, W = p.width;
    /** a picture fitted into 0..W by 0..H */
    const fit = (paths: Path[] | null, own: () => Path[]): Path[] => {
      const b = paths && boundsOf(paths);
      if (!paths || !b) return own();
      const k = Math.min(W / Math.max(1e-6, b.x1 - b.x0), H / Math.max(1e-6, b.y1 - b.y0));
      return transformPaths(paths, [k, 0, 0, k, W / 2 - (k * (b.x0 + b.x1)) / 2, H / 2 - (k * (b.y0 + b.y1)) / 2]);
    };
    const frame: Bounds = { x0: 0, y0: 0, x1: W, y1: H };
    const A = fit(ctx.layer(p.a), () => clipToBox(Array.from({ length: Math.ceil(Math.hypot(W, H) / 8) }, (_, i): Path => ({ pts: circlePts(W / 2, H / 2, 4 * (i + 0.5)), closed: true, pen: p.penA })), frame));
    const B = fit(ctx.layer(p.b), () => clipToBox(Array.from({ length: Math.ceil((W + H) / 5) }, (_, i): Path => ({ pts: [[i * 5, 0], [i * 5 - H, H]], closed: false, pen: p.penB })), frame));
    const strips = p.show === 'print' || p.show === 'folded', k = p.show === 'folded' ? Math.sin((p.angle * Math.PI) / 360) : 1, out: Path[] = [], total = strips ? 2 * W * k : W, ox = ctx.centre[0] + p.at[0] - total / 2, oy = ctx.centre[1] + p.at[1] - H / 2;
    const shift = (paths: Path[], dx: number) => transformPaths(paths, [k, 0, 0, 1, ox + dx, oy]);
    if (p.show === 'left') out.push(...shift(A, 0));
    else if (p.show === 'right') out.push(...shift(B, 0));
    else for (let i = 0; i < n; i++) {
      const cut = { x0: i * w, y0: 0, x1: (i + 1) * w, y1: H };
      out.push(...shift(clipToBox(A, cut), i * w * k), ...shift(clipToBox(B, cut), (i + 1) * w * k));
    }
    if (strips && p.score) for (let i = 1; i < 2 * n; i++) { const x = ox + i * w * k, y: [number, number] = i % 2 ? [oy, oy + H] : [oy + H, oy]; out.push({ pts: [[x, y[0]], [x, y[1]]], closed: false, pen: p.scorePen }); }
    if (p.frame) out.push({ pts: [[ox, oy], [ox + total, oy], [ox + total, oy + H], [ox, oy + H]] as XY[], closed: true, pen: p.score ? p.scorePen : p.penA });
    return out;
  },
});
