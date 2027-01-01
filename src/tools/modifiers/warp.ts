import { assertSize, bend, boundsOf, drawn, subdivide, type Path, type XY } from '../../geo/paths';
import { simplifyXY } from '../../geo/simplify';
import { choice, deg, mm, modifier, num, point, points, toggle } from '../contract';

/** Bend what lies in a circle; lines that never enter it are left exactly as they are. */
function bendInside(paths: Path[], [cx, cy]: XY, R: number, f: (p: XY) => XY): Path[] {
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
    const bent = simplifyXY(out.map(f), 0.01);
    return { ...q, pts: q.closed ? bent.slice(0, -1) : bent };
  }).filter((q) => q.pts.length > 1);
}

export const lens = modifier({
  id: 'lens', version: 1, name: 'Lens', category: 'Warp', seeded: false,
  description: 'A round glass that swells, pinches or twists what is under it.', keywords: 'magnify bulge fisheye pinch twist',
  params: {
    radius: mm('Radius', 45, 1, 1000, 0.5), strength: num('Strength', 60, -100, 100, 1, '%', { hint: 'Below 0 pinches' }), twist: deg('Twist', 0, -720, 720, 5), centre: point('Centre'),
  },
  thumb: { params: { radius: 40 }, on: 'truchet', onParams: { cols: 10, rows: 10 } },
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
    return bendInside(paths, [cx, cy], R, glass);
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
  thumb: { params: { inner: 15, outer: 58 }, on: 'truchet', onParams: { cols: 10, rows: 10 } },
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

export const vortex = modifier({
  id: 'vortex', version: 1, name: 'Vortex', category: 'Warp', seeded: false,
  description: 'Winds the drawing round a point, most at the middle.', keywords: 'swirl whirlpool twist spin',
  params: { angle: deg('Angle', 180, -3600, 3600, 5), radius: mm('Radius', 70, 1, 1500, 0.5), falloff: num('Falloff', 2, 0.5, 8, 0.1), centre: point('Centre') },
  thumb: { params: { radius: 55, angle: 200 }, on: 'truchet', onParams: { cols: 10, rows: 10 } },
  guide: (p) => ({ circle: { at: p.centre, r: p.radius } }),
  run(paths, p, { centre }): Path[] {
    if (p.angle === 0) return paths;
    const cx = centre[0] + p.centre[0], cy = centre[1] + p.centre[1];
    return bendInside(paths, [cx, cy], p.radius, ([x, y]) => {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy) / p.radius;
      if (r >= 1) return [x, y];
      const a = ((p.angle * Math.PI) / 180) * (1 - r) ** p.falloff, c = Math.cos(a), s = Math.sin(a);
      return [cx + c * dx - s * dy, cy + s * dx + c * dy];
    });
  },
});

export const ripples = modifier({
  id: 'ripples', version: 1, name: 'Ripples', category: 'Warp', seeded: false,
  description: 'Sends waves out from a point, as if the drawing lay under water.', keywords: 'water wave drop pond refraction',
  params: {
    amplitude: mm('Height', 2.5, 0, 100, 0.1), wavelength: mm('Length of a wave', 18, 1, 500, 0.5), decay: mm('Fades after', 0, 0, 2000, 5, { hint: '0 never fades' }), phase: num('Move the waves on', 0, 0, 100, 1, '%'),
    way: choice('Push', 'out', [['out', 'Outwards'], ['down', 'Up and down'], ['round', 'Round the middle']]), centre: point('Centre'),
  },
  thumb: { on: 'moire-curtain', params: { amplitude: 3 }, onParams: { offset: 0, slide: 0, pitch: 4 } },
  run(paths, p, { centre }): Path[] {
    if (p.amplitude === 0) return paths;
    const cx = centre[0] + p.centre[0], cy = centre[1] + p.centre[1];
    return bend(paths, ([x, y]) => {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy);
      // nothing moves at the very middle, where outwards has no meaning
      const a = p.amplitude * Math.sin(2 * Math.PI * (r / p.wavelength - p.phase / 100)) * (p.decay ? Math.exp(-r / p.decay) : 1) * (p.way === 'down' ? 1 : Math.min(1, (4 * r) / p.wavelength)), ux = r ? dx / r : 0, uy = r ? dy / r : 0;
      return p.way === 'down' ? [x, y + a] : p.way === 'out' ? [x + ux * a, y + uy * a] : [x - uy * a, y + ux * a];
    }, Math.min(0.5, p.wavelength / 40));
  },
});

const GRID = 4;
export const warp = modifier({
  id: 'warp', version: 1, name: 'Warp', category: 'Warp', seeded: false,
  description: 'Bends the drawing with a net of handles you can pull.', keywords: 'mesh distort envelope bend grid free',
  params: { mesh: points('Handles', Array.from({ length: GRID * GRID }, (): XY => [0, 0]), { min: GRID * GRID, max: GRID * GRID, rest: ({ w, h }) => Array.from({ length: GRID * GRID }, (_, k): XY => [((k % GRID) / (GRID - 1) - 0.5) * w, (Math.floor(k / GRID) / (GRID - 1) - 0.5) * h]) }), strength: num('Strength', 100, -200, 200, 1, '%') },
  thumb: { on: 'truchet', onParams: { cols: 10, rows: 10 }, params: { mesh: Array.from({ length: 16 }, (_, k): XY => (k === 5 ? [-14, -10] : k === 6 ? [16, 10] : k === 9 ? [-10, 14] : k === 10 ? [12, -12] : [0, 0])) } },
  run(paths, p, { box, centre }): Path[] {
    if (p.strength === 0 || p.mesh.every(([x, y]) => x === 0 && y === 0)) return paths;
    const w = box.x1 - box.x0, h = box.y1 - box.y0, k = p.strength / 100;
    // smooth curves through the handles (Catmull-Rom); past the net the edge's own shift goes on
    const weights = (t: number): [number, number[]] => {
      const u = Math.max(0, Math.min(GRID - 1, t)), i = Math.min(GRID - 2, Math.floor(u)), f = u - i;
      return [i, [((-f + 2) * f - 1) * f / 2, ((3 * f - 5) * f * f + 2) / 2, ((-3 * f + 4) * f + 1) * f / 2, ((f - 1) * f * f) / 2]];
    };
    const at = (i: number, j: number, a: 0 | 1): number => {
      // a handle beyond the edge is the straight continuation of the last two
      if (i < 0) return 2 * at(0, j, a) - at(1, j, a); if (i >= GRID) return 2 * at(GRID - 1, j, a) - at(GRID - 2, j, a);
      if (j < 0) return 2 * at(i, 0, a) - at(i, 1, a); if (j >= GRID) return 2 * at(i, GRID - 1, a) - at(i, GRID - 2, a);
      return p.mesh[j * GRID + i]![a];
    };
    const net = Array.from({ length: (GRID + 2) ** 2 }, (_, n) => [at((n % (GRID + 2)) - 1, Math.floor(n / (GRID + 2)) - 1, 0), at((n % (GRID + 2)) - 1, Math.floor(n / (GRID + 2)) - 1, 1)] as const);
    return bend(paths, ([x, y]) => {
      const [i, wx] = weights(((x - centre[0]) / w + 0.5) * (GRID - 1)), [j, wy] = weights(((y - centre[1]) / h + 0.5) * (GRID - 1));
      let dx = 0, dy = 0;
      for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) { const v = net[(j + b) * (GRID + 2) + i + a]!, q = wx[a]! * wy[b]!; dx += v[0] * q; dy += v[1] * q; }
      return [x + dx * k, y + dy * k];
    });
  },
});
