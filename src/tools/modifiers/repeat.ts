import { apply, boundsOf, clipPaths, copies, joinPaths, multiply, reflectAcross, translate, turnAbout, type Matrix, type Path, type XY } from '../../geo/paths';
import { region } from '../../geo/region';
import { deg, mm, modifier, num, point, toggle } from '../contract';

const middle = (paths: Path[]): XY => { const b = boundsOf(paths); return b ? [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2] : [0, 0]; };

export const linear = modifier({
  id: 'linear', version: 1, name: 'Linear', category: 'Repeat', seeded: true,
  description: 'Copies in rows and columns, each a little further on.',
  keywords: 'grid array tile duplicate',
  params: {
    cols: num('Across', 3, 1, 200), rows: num('Down', 4, 1, 200),
    dx: mm('Step across', 50, -1000, 1000, 0.5), dy: mm('Step down', 50, -1000, 1000, 0.5),
    turn: deg('Turn each copy', 0, -180, 180, 0.5), scale: num('Size of each next', 100, 20, 200, 0.5, '%'),
    lean: mm('Shift each row', 0, -500, 500, 0.5), jitter: mm('Scatter', 0, 0, 200, 0.5),
    centred: toggle('Keep centred', true),
  },
  thumb: { params: { cols: 3, rows: 3, dx: 38, dy: 38 }, onScale: 0.28 },
  run(paths, p, { random }): Path[] {
    const c = middle(paths), rand = random(), cols = Math.round(p.cols), rows = Math.round(p.rows), m: Matrix[] = [];
    const cx = p.centred ? ((cols - 1) * p.dx + (rows - 1) * p.lean) / 2 : 0, cy = p.centred ? ((rows - 1) * p.dy) / 2 : 0;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i, jx = (rand() * 2 - 1) * p.jitter, jy = (rand() * 2 - 1) * p.jitter;
      const size = (p.scale / 100) ** k;
      if (size < 1e-3 || size > 1e3) continue; // too small to draw, or far larger than any page
      m.push(multiply(translate(i * p.dx + j * p.lean - cx + jx, j * p.dy - cy + jy), turnAbout(c, k * p.turn, size)));
    }
    return copies(paths, m);
  },
});

export const radial = modifier({
  id: 'radial', version: 1, name: 'Radial', category: 'Repeat', seeded: false,
  description: 'Copies turned round a point.', keywords: 'rotate circle ring polar array',
  params: {
    count: num('Copies', 8, 1, 720), radius: mm('Move outward', 40, -1000, 1000, 0.5, { hint: 'Before turning; 0 turns the copies where they are' }),
    sweep: deg('Spread over', 360, 1, 360), start: deg('Start at', 0),
    rotate: toggle('Turn the copies too', true), centre: point('Centre'),
  },
  thumb: { params: { radius: 32 }, onScale: 0.4 },
  guide: (p) => ({ circle: { at: p.centre, r: Math.abs(p.radius) } }),
  run(paths, p, { centre }): Path[] {
    const c: XY = [centre[0] + p.centre[0], centre[1] + p.centre[1]], n = Math.round(p.count), out = translate(0, -p.radius);
    const step = p.sweep >= 360 ? 360 / n : p.sweep / Math.max(1, n - 1), m0 = middle(paths);
    return copies(paths, Array.from({ length: n }, (_, k) => {
      const spin = multiply(turnAbout(c, p.start + k * step), out);
      if (p.rotate) return spin;
      const to = apply(spin, m0);
      return translate(to[0] - m0[0], to[1] - m0[1]);
    }));
  },
});

export const mirror = modifier({
  id: 'mirror', version: 1, name: 'Mirror', category: 'Repeat', seeded: false,
  description: 'Keeps one side of a line and reflects it, across one axis or several.',
  keywords: 'reflect symmetry flip',
  params: {
    axes: num('Axes', 1, 1, 24), angle: deg('Angle', 90, -180, 180, 1),
    other: toggle('Keep the other side', false), clip: toggle('Cut at the axis', true, { hint: 'Off lays the reflection over the whole drawing' }),
    repeats: num('Smaller copies', 0, 0, 30), shrink: num('Size of each next', 70, 10, 150, 1, '%', { when: (p) => p.repeats !== 0 }), turn: deg('Turn each next', 15, -180, 180, 1, { when: (p) => p.repeats !== 0 }),
    centre: point('Centre'),
  },
  guide: (p) => ({ axes: Array.from({ length: Math.round(p.axes) }, (_, k) => ({ at: p.centre, deg: p.angle + (k * 180) / Math.round(p.axes) })) }),
  run(paths, p, { centre }): Path[] {
    const c: XY = [centre[0] + p.centre[0], centre[1] + p.centre[1]], n = Math.round(p.axes), wedge = 180 / n, from = p.angle + (p.other ? wedge : 0);
    let part = paths;
    if (p.clip) {
      const b = boundsOf(paths);
      if (!b) return [];
      // a wedge that reaches past everything: half the page for one axis
      const far = 4 * Math.max(...[b.x0, b.x1].map((x) => Math.abs(x - c[0])), ...[b.y0, b.y1].map((y) => Math.abs(y - c[1])), 1);
      const at = (d: number): XY => [c[0] + far * Math.cos((d * Math.PI) / 180), c[1] + far * Math.sin((d * Math.PI) / 180)];
      const edge = Array.from({ length: 5 }, (_, k) => at(from + (wedge * k) / 4));
      part = clipPaths(paths, region([n === 1 ? edge : [c, ...edge]], false));
    }
    const both = Array.from({ length: n }, (_, k) => turnAbout(c, k * 2 * wedge)).flatMap((m) => [m, multiply(m, reflectAcross(c, from + wedge))]);
    // lines cut at an axis meet their own reflection there
    const whole = p.clip ? joinPaths(copies(part, both)) : copies(part, both);
    const rings = Array.from({ length: Math.round(p.repeats) + 1 }, (_, k) => turnAbout(c, k * p.turn, (p.shrink / 100) ** k));
    return rings.length > 1 ? copies(whole, rings) : whole;
  },
});
