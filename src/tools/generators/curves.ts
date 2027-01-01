import { swirl } from '../../geo/noise';
import { assertSize, circlePts, lengthOf, walkLine, type Path, type XY } from '../../geo/paths';
import { resample, throughPoints } from '../../geo/pieces';
import { simplifyXY } from '../../geo/simplify';
import { areaOf, areaParams } from '../area';
import { choice, deg, generator, mm, num, pen, point, points, toggle } from '../contract';

export const contourBloom = generator({
  id: 'contour-bloom', version: 1, name: 'Contour Bloom', category: 'Curves', seeded: true,
  description: 'Rings that open out into petals, each following the one inside it.', keywords: 'flower petals rings concentric topographic rose',
  params: {
    petals: num('Petals', 6, 1, 40), rings: num('Rings', 30, 1, 300), gap: mm('Ring gap', 2.6, 0.2, 30, 0.1, { hint: 'At the tips of the petals' }), start: mm('Hole in the middle', 3, 0.2, 200, 0.5),
    depth: num('Petal depth', 65, 0, 95, 1, '%'), pinch: num('Pinch', 40, 0, 100, 1, '%', { hint: 'Narrows the petals' }), twist: deg('Twist', 20, -360, 360),
    uneven: num('Unevenness', 25, 0, 100, 1, '%', { hint: 'Some petals longer than others' }), wobble: num('Wobble', 20, 0, 100, 1, '%'), at: point('Middle'), pen: pen(),
  },
  thumb: { params: { rings: 15, gap: 3.5 } },
  run(p, ctx): Path[] {
    const rings = Math.round(p.rings), petals = Math.round(p.petals), r = ctx.random(), long = Array.from({ length: petals }, () => 1 - (p.uneven / 100) * 0.8 * r());
    const n = Math.min(1440, Math.max(180, petals * 48)), [cx, cy] = [ctx.centre[0] + p.at[0], ctx.centre[1] + p.at[1]], sharp = 0.6 + (p.pinch / 100) * 3.4, seed = Math.floor(r() * 1e6);
    assertSize(n * rings);
    // each ring is the last one plus a step that is never nothing, so rings can neither cross nor touch
    const at = new Float64Array(n).fill(p.start), out: Path[] = [];
    for (let k = 0; k < rings; k++) {
      const grow = Math.min(1, (k + 1) / Math.max(1, rings * 0.5)), turn = ((p.twist * Math.PI) / 180) * (k / rings);
      if (k) for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI, t = ((((a - turn) / (2 * Math.PI)) % 1) + 1) % 1 * petals, petal = Math.floor(t) % petals, up = Math.sin((t - Math.floor(t)) * Math.PI) ** sharp;
        const step = 1 - (p.depth / 100) * grow * (1 - up * long[petal]!) + (p.wobble / 100) * 0.7 * swirl(Math.cos(a) * 3 + k * 0.06, Math.sin(a) * 3, 1, seed);
        at[i] = at[i]! + p.gap * Math.max(0.05, step);
      }
      out.push({ pts: Array.from(at, (q, i): XY => [cx + q * Math.cos((i / n) * 2 * Math.PI), cy + q * Math.sin((i / n) * 2 * Math.PI)]), closed: true, pen: p.pen, group: k });
    }
    return out;
  },
});

const ease = (t: number) => t * t * (3 - 2 * t);
export const ribbonFold = generator({
  id: 'ribbon-fold', version: 1, name: 'Ribbon Fold', category: 'Curves', seeded: true,
  description: 'A band of strands between two edges you can drag, folding over itself as it turns.', keywords: 'strands twist silk bundle band cloth wave',
  params: {
    one: points('One edge', [[-88, -75], [-25, -20], [30, -85], [88, -30]], { min: 2, max: 30, line: true }), other: points('The other edge', [[-88, 40], [-30, 95], [25, 20], [88, 75]], { min: 2, max: 30, line: true }),
    strands: num('Strands', 80, 2, 1000), twist: num('Half turns', 2, 0, 20, 0.5), depth: num('Roundness', 35, 0, 100, 1, '%', { hint: 'How far the folds lean along the band' }),
    pinch: num('Pinch', 50, 0, 100, 1, '%'), where: num('Pinched at', 50, 0, 100, 1, '%', { when: (p) => !!p.pinch }), bunch: num('Crowd to the edges', 0, 0, 100, 1, '%'), wander: mm('Wander', 6, 0, 80, 0.5), pen: pen(),
  },
  thumb: { params: { one: [[-58, -35], [-15, -10], [20, -45], [58, -20]], other: [[-58, 25], [-20, 50], [15, 10], [58, 45]], strands: 36 } },
  run(p, ctx): Path[] {
    const [cx, cy] = ctx.centre, side = (q: XY[]) => throughPoints(q.map(([x, y]): XY => [cx + x, cy + y])), a0 = side(p.one), b0 = side(p.other), n = Math.min(900, Math.max(60, Math.ceil(Math.max(lengthOf(a0), lengthOf(b0)) / 0.8)));
    const line = (pts: XY[]) => resample({ pts: lengthOf(pts) > 0 ? pts : [pts[0]!, [pts[0]![0] + 0.01, pts[0]![1]]], closed: false, pen: '' }, n), A = line(a0), B = line(b0), strands = Math.round(p.strands), seed = Math.floor(ctx.random()() * 1e6);
    assertSize(strands * n);
    return Array.from({ length: strands }, (_, s): Path => {
      const even = (2 * s) / (strands - 1) - 1, v = even + (p.bunch / 100) * (Math.sin((even * Math.PI) / 2) - even);
      const pts = Array.from({ length: n }, (_, i): XY => {
        const t = i / (n - 1), q = A[i] ?? A[A.length - 1]!, w = B[i] ?? B[B.length - 1]!, hx = (w[0] - q[0]) / 2, hy = (w[1] - q[1]) / 2, a = ease(t) * p.twist * Math.PI;
        const tight = 1 - (p.pinch / 100) * 0.97 * Math.exp(-(((t - p.where / 100) / 0.16) ** 2)), up = v * Math.cos(a) * tight, lean = v * Math.sin(a) * tight * (p.depth / 100);
        const sway = p.wander * swirl(t * 3 + 5, v * 0.35, 1, seed), l = Math.hypot(hx, hy) || 1;
        return [(q[0] + w[0]) / 2 + hx * up - hy * lean + (hx / l) * sway, (q[1] + w[1]) / 2 + hy * up + hx * lean + (hy / l) * sway];
      });
      return { pts: simplifyXY(pts, 0.01), closed: false, pen: p.pen };
    });
  },
});

export const gravityWell = generator({
  id: 'gravity-well', version: 1, name: 'Gravity Well', category: 'Curves', seeded: true,
  description: 'Straight lines that part and bend round a heavy disc.', keywords: 'mass bend dots dashes streamlines space lens black hole planet',
  params: {
    ...areaParams, lines: num('Lines', 60, 2, 600), turn: deg('Direction', 0), mass: point('Disc', [0, 0]), radius: mm('Radius', 28, 1, 500, 0.5), clear: mm('Gap round it', 1.5, 0, 50, 0.1), strength: num('Reach', 55, 0, 100, 1, '%', { hint: 'How far out the lines feel it' }),
    style: choice('Draw as', 'dots', [['lines', 'Lines'], ['dashes', 'Dashes'], ['dots', 'Dots']]), spacing: mm('Spacing', 2.4, 0.3, 50, 0.1, { when: (p) => p.style !== 'lines' }), dot: mm('Dot size', 0.7, 0.1, 10, 0.1, { when: (p) => p.style === 'dots' }), dash: num('Dash length', 60, 5, 95, 1, '%', { when: (p) => p.style === 'dashes' }),
    jitter: num('Unevenness', 20, 0, 100, 1, '%', { when: (p) => p.style !== 'lines' }), show: toggle('Draw the disc', true), pen: pen('Pen'), discPen: pen('Disc pen', 0, { when: (p) => !!p.show }),
  },
  guide: (p) => ({ circle: { at: p.mass, r: p.radius } }),
  thumb: { params: { lines: 24, spacing: 4, dot: 1.3, radius: 22 } },
  run(p, ctx): Path[] {
    const b = areaOf(p, ctx), [cx, cy] = ctx.centre, m: XY = [cx + p.mass[0], cy + p.mass[1]], R = p.radius + p.clear, a = (p.turn * Math.PI) / 180, dir: XY = [Math.cos(a), Math.sin(a)], up: XY = [-dir[1], dir[0]], rand = ctx.random(1);
    // everything is pushed straight away from the disc: by all of its radius at the middle, and ever less further out
    const k = 6 - (p.strength / 100) * 4.9;
    const push = ([x, y]: XY, over: number): XY => { const dx = x - m[0], dy = y - m[1], r = Math.hypot(dx, dy); if (r < 1e-9) return [m[0] + up[0] * R * over, m[1] + up[1] * R * over]; const q = r > 60 * R ? r : (r ** k + R ** k) ** (1 / k); return [m[0] + (dx / r) * q, m[1] + (dy / r) * q]; };
    const half = (Math.abs((b.x1 - b.x0) * up[0]) + Math.abs((b.y1 - b.y0) * up[1])) / 2, long = (Math.abs((b.x1 - b.x0) * dir[0]) + Math.abs((b.y1 - b.y0) * dir[1])) / 2, n = Math.round(p.lines), out: Path[] = [], inside = ([x, y]: XY) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
    const fine = 0.5, count = Math.ceil((2 * long) / fine);
    assertSize(n * count + (p.style === 'dots' ? (n * 2 * long * 9) / p.spacing : 0));
    for (let i = 0; i < n; i++) {
      const s = -half + ((i + 0.5) / n) * 2 * half, off = (cx + up[0] * s - m[0]) * up[0] + (cy + up[1] * s - m[1]) * up[1], over = off < 0 ? -1 : 1, line: XY[] = [];
      // never through the very middle, where there is no way to be pushed
      const base = Math.abs(off) < 0.05 ? s + 0.05 * over - off : s;
      let was: XY | null = null;
      for (let j = 0; j <= count; j++) {
        const t = -long + (2 * long * j) / count, q: XY = [cx + up[0] * base + dir[0] * t, cy + up[1] * base + dir[1] * t], at = push(q, over);
        // close to the middle the push turns fast: look more often
        if (was && Math.hypot(at[0] - was[0], at[1] - was[1]) > 1.2) for (let h = 1; h < 24; h++) { const u = -long + (2 * long * (j - 1 + h / 24)) / count; line.push(push([cx + up[0] * base + dir[0] * u, cy + up[1] * base + dir[1] * u], over)); }
        line.push(at); was = at;
      }
      const runs: XY[][] = [[]];
      for (const q of line) if (inside(q)) runs[runs.length - 1]!.push(q); else if (runs[runs.length - 1]!.length) runs.push([]);
      for (const run of runs) {
        if (run.length < 2) continue;
        if (p.style === 'lines') { out.push({ pts: simplifyXY(run, 0.01), closed: false, pen: p.pen }); continue; }
        const walk = walkLine(run, p.style === 'dots' ? p.spacing : p.spacing / 8), jump = () => (rand() - 0.5) * (p.jitter / 100) * p.spacing;
        if (p.style === 'dots') {
          const along = rand() * p.spacing * 0.999;
          for (const w of walk) { const d = along + jump() * 0.8, q: XY = [w.p[0] + w.dir[0] * d, w.p[1] + w.dir[1] * d]; if (inside(q) && Math.hypot(q[0] - m[0], q[1] - m[1]) >= R) out.push({ pts: circlePts(q[0], q[1], p.dot / 2), closed: true, pen: p.pen }); }
        } else {
          let at = -Math.round(rand() * 8);
          while (at < walk.length) { const len = Math.max(1, Math.round((8 * p.dash) / 100 * (1 + (rand() - 0.5) * (p.jitter / 100)))), pts = walk.slice(Math.max(0, at), Math.max(0, at + len + 1)).map((w) => w.p); if (pts.length > 1) out.push({ pts: simplifyXY(pts, 0.005), closed: false, pen: p.pen }); at += 8; }
        }
      }
    }
    if (p.show) out.push({ pts: circlePts(m[0], m[1], p.radius), closed: true, pen: p.discPen });
    return out;
  },
});
