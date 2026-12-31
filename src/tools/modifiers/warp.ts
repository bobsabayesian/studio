import { assertSize, bend, boundsOf, drawn, subdivide, type Path, type XY } from '../../geo/paths';
import { simplifyXY } from '../../geo/simplify';
import { deg, mm, modifier, num, point, toggle } from '../contract';

export const lens = modifier({
  id: 'lens', version: 1, name: 'Lens', category: 'Warp', seeded: false,
  description: 'A round glass that swells, pinches or twists what is under it.', keywords: 'magnify bulge fisheye pinch twist',
  params: {
    radius: mm('Radius', 45, 1, 1000, 0.5), strength: num('Strength', 60, -100, 100, 1, '%', { hint: 'Below 0 pinches' }), twist: deg('Twist', 0, -720, 720, 5), centre: point('Centre'),
  },
  guide: (p) => ({ circle: { at: p.centre, r: p.radius } }),
  run(paths, p, { centre }): Path[] {
    if (p.strength === 0 && p.twist === 0) return paths;
    const cx = centre[0] + p.centre[0], cy = centre[1] + p.centre[1], R = p.radius, m = p.strength >= 0 ? p.strength / 20 : p.strength / 111;
    const glass = ([x, y]: XY): XY => {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) / R;
      if (r >= 1) return [x, y];
      // r' = (1 + m) r / (1 + m r) leaves the middle and the rim where they are
      const k = (1 + m) / (1 + m * r), a = ((p.twist * Math.PI) / 180) * (1 - r * r) ** 2, c = Math.cos(a), s = Math.sin(a);
      return [cx + k * (c * dx - s * dy), cy + k * (s * dx + c * dy)];
    };
    const step = Math.min(0.5, R / 60), away = (a: XY, b: XY) => Math.max(a[0], b[0]) < cx - R || Math.min(a[0], b[0]) > cx + R || Math.max(a[1], b[1]) < cy - R || Math.min(a[1], b[1]) > cy + R;
    let points = 0;
    return paths.map((q) => {
      const line = drawn(q), out: XY[] = [line[0]!];
      let touched = false;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!, b = line[i]!;
        if (away(a, b)) out.push(b); else { touched = true; const more = subdivide([a, b], step); for (let k = 1; k < more.length; k++) out.push(more[k]!); }
      }
      if (!touched) return q;
      assertSize((points += out.length));
      const bent = simplifyXY(out.map(glass), 0.01);
      return { ...q, pts: q.closed ? bent.slice(0, -1) : bent };
    }).filter((q) => q.pts.length > 1);
  },
});

export const polarWrap = modifier({
  id: 'polar-wrap', version: 1, name: 'Polar Wrap', category: 'Warp', seeded: false,
  description: 'Bends a flat drawing round into a disc, ring or spiral.', keywords: 'polar circle disk annulus spiral coordinates',
  params: {
    inner: mm('Inner radius', 20, 0, 1000, 0.5), outer: mm('Outer radius', 80, 0.5, 1500, 0.5, { hint: 'The top of the drawing goes here' }),
    sweep: deg('Sweep', 360, -3600, 3600, 5), start: deg('Start at', -90), rise: mm('Grow each turn', 0, -300, 300, 0.5, { hint: 'More than 0 makes a spiral' }),
    flip: toggle('Top towards the middle', false), centre: point('Centre'),
  },
  guide: (p) => ({ circle: { at: p.centre, r: p.outer } }),
  run(paths, p, { centre }): Path[] {
    const b = boundsOf(paths);
    if (!b || p.sweep === 0) return paths;
    const cx = centre[0] + p.centre[0], cy = centre[1] + p.centre[1], w = b.x1 - b.x0, h = b.y1 - b.y0;
    // steps are measured on the flat drawing: the more it is stretched, the shorter they must be
    const stretch = Math.max(1, w ? (Math.max(p.outer, p.inner) * Math.abs(p.sweep) * Math.PI) / 180 / w : 1);
    const whole = Math.abs(p.sweep) % 360 === 0 && p.rise === 0;
    return bend(paths, ([x, y]) => {
      const u = w ? (x - b.x0) / w : 0.5, v0 = h ? (y - b.y0) / h : 0, v = p.flip ? 1 - v0 : v0;
      const a = ((p.start + u * p.sweep) * Math.PI) / 180, r = p.outer + (p.inner - p.outer) * v + (p.rise * u * p.sweep) / 360;
      return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    }, 0.6 / stretch).map((q) => {
      // a line from edge to edge comes back to where it started
      const s = q.pts[0]!, e = q.pts[q.pts.length - 1]!;
      return whole && !q.closed && q.pts.length > 3 && Math.hypot(s[0] - e[0], s[1] - e[1]) < 1e-6 ? { ...q, pts: q.pts.slice(0, -1), closed: true } : q;
    });
  },
});
