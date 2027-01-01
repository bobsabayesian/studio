import { assertSize, clipToBox, drawn, lengthOf, ToolError, type Path, type XY } from '../../geo/paths';
import { resample } from '../../geo/pieces';
import { choice, deg, generator, layer, mm, num, pen, point, toggle } from '../contract';

/** A mirror as short steps, with the way it faces at each corner so that it is smooth in between. `inner`: only its hollow side is lit first. */
interface Mirror { pts: XY[]; facing: XY[]; inner: boolean }
const unit = (x: number, y: number): XY => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

/** Corners of a drawn line stay corners; bends are smoothed. */
function fromLine(line: XY[], closed: boolean): Mirror[] {
  const out: Mirror[] = [], face = (i: number): XY => unit(line[i + 1]![1] - line[i]![1], line[i]![0] - line[i + 1]![0]);
  let pts: XY[] = [line[0]!], facing: XY[] = [face(0)];
  for (let i = 1; i < line.length - 1; i++) {
    const a = face(i - 1), b = face(i);
    if (a[0] * b[0] + a[1] * b[1] < 0.85) { pts.push(line[i]!); facing.push(a); out.push({ pts, facing, inner: false }); pts = [line[i]!]; facing = [b]; }
    else { pts.push(line[i]!); facing.push(unit(a[0] + b[0], a[1] + b[1])); }
  }
  pts.push(line[line.length - 1]!); facing.push(face(line.length - 2));
  if (closed && !out.length) { const a = facing[0]!, b = facing[facing.length - 1]!, m = unit(a[0] + b[0], a[1] + b[1]); facing[0] = m; facing[facing.length - 1] = m; }
  out.push({ pts, facing, inner: false });
  return out;
}

const own = (p: Record<string, unknown>) => p.mirror !== 'layer';
export const lightRays = generator({
  id: 'light-rays', version: 1, name: 'Light Ray Trace', category: 'Curves', seeded: false,
  description: 'Rays of light bounced off a curved mirror, crowding into bright curves.', keywords: 'caustic reflection optics mirror coffee cup focus envelope nephroid',
  params: {
    mirror: choice('Mirror', 'circle', [['circle', 'Circle'], ['parabola', 'Parabola'], ['layer', 'Another layer']]), shape: layer('Shape', 'Choose a layer', { when: (p) => p.mirror === 'layer' }),
    size: mm('Radius', 80, 5, 1000, 1, { when: (p) => p.mirror === 'circle' }), arc: deg('Arc', 180, 20, 360, 1, { when: (p) => p.mirror === 'circle' }),
    focus: mm('Focal length', 40, 2, 1000, 1, { when: (p) => p.mirror === 'parabola' }), wide: mm('Width', 160, 5, 2000, 1, { when: (p) => p.mirror === 'parabola' }),
    at: point('Middle of the mirror', [0, 0], { when: own }), turn: deg('Turn the mirror', 0, -180, 180, 1, { when: own }),
    light: choice('Light', 'parallel', [['parallel', 'Parallel rays'], ['point', 'A lamp']]), angle: deg('Angle', 0, -180, 180, 1, { when: (p) => p.light === 'parallel' }), lamp: point('Lamp', [0, -40], { when: (p) => p.light === 'point' }),
    rays: num('Rays', 180, 1, 3000), bounces: num('Bounces', 1, 1, 20), reach: mm('Last ray goes on for', 160, 0, 3000, 1, { hint: 'Or to the margins, if they are nearer' }),
    incoming: toggle('Draw the light coming in', false), show: toggle('Draw the mirror', true), pen: pen('Pen'),
    second: toggle('A second light', false), angle2: deg('Its angle', 30, -180, 180, 1, { when: (p) => !!p.second && p.light === 'parallel' }), lamp2: point('Second lamp', [30, -40], { when: (p) => !!p.second && p.light === 'point' }), pen2: pen('Its pen', 1, { when: (p) => !!p.second }),
  },
  thumb: { params: { size: 55, rays: 70, reach: 110, at: [0, -15] } },
  run(p, ctx): Path[] {
    const c = ctx.centre, box = ctx.box, turn = (p.turn * Math.PI) / 180, cos = Math.cos(turn), sin = Math.sin(turn);
    const place = ([x, y]: XY): XY => [c[0] + p.at[0] + x * cos - y * sin, c[1] + p.at[1] + x * sin + y * cos], spin = ([x, y]: XY): XY => [x * cos - y * sin, x * sin + y * cos];
    let mirrors: Mirror[];
    if (p.mirror === 'layer') {
      const lines = ctx.layer(p.shape);
      if (!lines) throw new ToolError('Choose the layer to use as the mirror.');
      const use = lines.filter((q) => q.pts.length > 1), total = use.reduce((n, q) => n + lengthOf(drawn(q)), 0), n = use.reduce((k, q) => k + q.pts.length, 0);
      if (!total) throw new ToolError('The chosen layer has no lines to bounce off.');
      mirrors = use.flatMap((q) => fromLine(n > 3000 ? (() => { const m = resample(q, Math.max(3, Math.round((3000 * lengthOf(drawn(q))) / total))); return q.closed ? [...m, m[0]!] : m; })() : drawn(q), q.closed));
    } else {
      const n = 1400, pts: XY[] = [], facing: XY[] = [];
      for (let i = 0; i <= n; i++) {
        const t = (2 * i) / n - 1;
        // a bowl open at the top: the light falls in
        if (p.mirror === 'circle') { const a = Math.PI / 2 - (t * p.arc * Math.PI) / 360; pts.push(place([p.size * Math.cos(a), p.size * Math.sin(a)])); facing.push(spin([-Math.cos(a), -Math.sin(a)])); }
        else { const x = (t * p.wide) / 2; pts.push(place([x, -(x * x) / (4 * p.focus)])); facing.push(spin(unit(-x / (2 * p.focus), -1))); }
      }
      mirrors = [{ pts, facing, inner: true }];
    }
    const bounces = Math.round(p.bounces), rays = Math.round(p.rays), steps = mirrors.reduce((n, m) => n + m.pts.length - 1, 0);
    if (steps * bounces * rays > 4e8) throw new ToolError('That is too many bounces to work out. Use fewer rays or bounces.');
    // rows of numbers, as this is the slow part
    const S = new Float64Array(steps * 8), inner = new Uint8Array(steps);
    let k = 0;
    for (const m of mirrors) for (let i = 1; i < m.pts.length; i++, k++) { S.set([...m.pts[i - 1]!, m.pts[i]![0] - m.pts[i - 1]![0], m.pts[i]![1] - m.pts[i - 1]![1], ...m.facing[i - 1]!, ...m.facing[i]!], k * 8); inner[k] = m.inner ? 1 : 0; }
    const hit = (o: XY, d: XY, first: boolean, from: number): { t: number; n: XY; k: number } | null => {
      let best = Infinity, at = -1, u = 0;
      for (let i = 0; i < steps; i++) {
        const j = i * 8, ex = S[j + 2]!, ey = S[j + 3]!, den = d[0] * ey - d[1] * ex, qx = S[j]! - o[0], qy = S[j + 1]! - o[1];
        if (den === 0) continue;
        const t = (qx * ey - qy * ex) / den;
        if (t <= 1e-6 || t >= best || (i === from && t < 1e-3)) continue;
        const v = (qx * d[1] - qy * d[0]) / den;
        if (v < 0 || v > 1 || (first && inner[i] && d[0] * S[j + 4]! + d[1] * S[j + 5]! >= 0)) continue;
        best = t; at = i; u = v;
      }
      if (at < 0) return null;
      const j = at * 8;
      return { t: best, n: unit(S[j + 4]! * (1 - u) + S[j + 6]! * u, S[j + 5]! * (1 - u) + S[j + 7]! * u), k: at };
    };
    const all = mirrors.flatMap((m) => m.pts), out: Path[] = [], far = 2 * Math.hypot(ctx.page.w, ctx.page.h) + Math.max(...all.map(([x, y]) => Math.hypot(x - c[0], y - c[1])));
    assertSize(rays * (bounces + 2) * 2);
    const shine = (starts: { o: XY; d: XY }[], ink: string) => {
      for (const { o, d: d0 } of starts) {
        let o1 = o, d = d0, from = -1;
        const line: XY[] = [o];
        for (let b = 0; b < bounces; b++) {
          const h = hit(o1, d, b === 0, from);
          if (!h) break;
          const at: XY = [o1[0] + d[0] * h.t, o1[1] + d[1] * h.t], k2 = 2 * (d[0] * h.n[0] + d[1] * h.n[1]);
          line.push(at); d = unit(d[0] - k2 * h.n[0], d[1] - k2 * h.n[1]); o1 = at; from = h.k;
        }
        if (line.length < 2) continue;
        const last = hit(o1, d, false, from), go = Math.min(p.reach, last ? last.t : Infinity);
        if (go > 0) line.push([o1[0] + d[0] * go, o1[1] + d[1] * go]);
        const pts = p.incoming ? line : line.slice(1);
        if (pts.length > 1) out.push({ pts, closed: false, pen: ink });
      }
    };
    const beam = (angle: number, lamp: XY): { o: XY; d: XY }[] => {
      if (p.light === 'parallel') {
        const a = (angle * Math.PI) / 180, d: XY = [-Math.sin(a), Math.cos(a)], side: XY = [d[1], -d[0]], across = all.map(([x, y]) => x * side[0] + y * side[1]), lo = Math.min(...across), hi = Math.max(...across), base = c[0] * d[0] + c[1] * d[1] - far;
        return Array.from({ length: rays }, (_, i) => { const s = lo + ((i + 0.5) / rays) * (hi - lo); return { o: [side[0] * s + d[0] * base, side[1] * s + d[1] * base] as XY, d }; });
      }
      const o: XY = [c[0] + lamp[0], c[1] + lamp[1]], seen = all.map(([x, y]) => Math.atan2(y - o[1], x - o[0])).sort((x, y) => x - y);
      // only towards the mirror: the widest gap between its corners, as the lamp sees them, is left dark
      let gap = seen[0]! + 2 * Math.PI - seen[seen.length - 1]!, start = seen[0]!;
      for (let i = 1; i < seen.length; i++) if (seen[i]! - seen[i - 1]! > gap) { gap = seen[i]! - seen[i - 1]!; start = seen[i]!; }
      return Array.from({ length: rays }, (_, i) => { const a = start + ((i + 0.5) / rays) * (2 * Math.PI - (gap > 0.1 ? gap : 0)); return { o, d: [Math.cos(a), Math.sin(a)] as XY }; });
    };
    shine(beam(p.angle, p.lamp), p.pen);
    if (p.second) shine(beam(p.angle2, p.lamp2), p.pen2);
    if (p.show) for (const m of mirrors) { const loop = Math.hypot(m.pts[0]![0] - m.pts[m.pts.length - 1]![0], m.pts[0]![1] - m.pts[m.pts.length - 1]![1]) < 1e-6; out.push({ pts: loop ? m.pts.slice(0, -1) : m.pts, closed: loop, pen: p.pen }); }
    return clipToBox(out, box);
  },
});
