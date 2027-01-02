import { distanceField, gridStep, outlinesAt } from '../../geo/field';
import { hatch } from '../../geo/hatch';
import { assertSize, boundsOf, circlePts, clipPath, drawn, lengthOf, totalLength, walkLine, type Path, type XY } from '../../geo/paths';
import { mulberry32 } from '../../geo/random';
import { keepWhere } from '../../geo/pieces';
import { locate, region } from '../../geo/region';
import { enclosed } from '../../geo/regions';
import { simplifyXY } from '../../geo/simplify';
import { waveValue, type WaveForm } from '../../geo/waveform';
import { choice, deg, mm, modifier, num, pen, points, toggle } from '../contract';

const styles = [['sine', 'Waves'], ['triangle', 'Zigzag'], ['saw', 'Sawtooth'], ['square', 'Steps'], ['loops', 'Loops'], ['rough', 'Rough'], ['dashes', 'Dashes'], ['parallel', 'Parallel lines'], ['ribbon', 'Tapered ribbon']] as const;
type Style = (typeof styles)[number][0];
const wavy = (s: unknown) => ['sine', 'triangle', 'saw', 'square', 'loops', 'rough'].includes(s as Style);

/** Smooth noise along a line, -1 to 1; `period` whole numbers bring it back to its start. */
function noise1(seed: number, period: number) {
  const at = (i: number) => mulberry32((seed ^ Math.imul(((i % period) + period) % period, 0x9e3779b1)) >>> 0)() * 2 - 1;
  return (t: number) => { const i = Math.floor(t), f = t - i, s = f * f * (3 - 2 * f); return at(i) * (1 - s) + at(i + 1) * s; };
}

export const lineModifier = modifier({
  id: 'line-modifier', version: 1, name: 'Line Modifier', category: 'Lines', seeded: true,
  description: 'Redraws every line in another manner: wavy, looped, rough, dashed, doubled or as a ribbon.',
  keywords: 'squiggle wobble zigzag dash offset roughen style tremor',
  params: {
    style: choice<Style>('Style', 'sine', styles),
    amplitude: mm('Height', 1.5, 0, 50, 0.1, { when: (p) => wavy(p.style) }),
    wavelength: mm('Length of a wave', 5, 0.3, 200, 0.1, { when: (p) => wavy(p.style) }),
    ends: toggle('Keep the ends in place', true, { when: (p) => wavy(p.style) }),
    dash: mm('Dash', 4, 0.1, 200, 0.1, { when: (p) => p.style === 'dashes' }), gap: mm('Gap', 2, 0.1, 200, 0.1, { when: (p) => p.style === 'dashes' }),
    count: num('Lines', 3, 1, 40, 1, undefined, { when: (p) => p.style === 'parallel' }), apart: mm('Apart', 1, 0.05, 50, 0.05, { when: (p) => p.style === 'parallel' }),
    width: mm('Width', 3, 0, 100, 0.1, { when: (p) => p.style === 'ribbon' }),
  },
  thumb: { params: { amplitude: 3, wavelength: 8 } },
  run(paths, p, { seed }): Path[] {
    if (wavy(p.style) && p.amplitude === 0) return paths;
    if (p.style === 'ribbon' && p.width === 0) return paths;
    if (p.style === 'dashes') {
      assertSize((totalLength(paths) / (p.dash + p.gap)) * 2);
      return paths.flatMap((q) => dashes(drawn(q), p.dash, p.gap).map((pts): Path => ({ pts, closed: false, pen: q.pen })));
    }
    if (p.style === 'parallel') {
      const n = Math.round(p.count);
      return paths.flatMap((q) => Array.from({ length: n }, (_, k) => offsetLine(q, (k - (n - 1) / 2) * p.apart)));
    }
    if (p.style === 'ribbon') return paths.map((q) => ribbon(q, p.width));
    const step = p.style === 'rough' ? p.wavelength / 6 : p.wavelength / (p.style === 'loops' ? 32 : 24);
    assertSize(totalLength(paths) / step);
    return paths.map((q, k): Path => {
      const line = drawn(q), total = lengthOf(line);
      if (!(total > 0)) return q;
      // a closed line takes a whole number of waves, so it still closes; so does an open one that keeps its ends
      const whole = q.closed || p.ends, waves = whole ? Math.max(1, Math.round(total / p.wavelength)) : total / p.wavelength;
      const n1 = noise1(seed * 7919 + k * 31, q.closed ? waves : 1e9), n2 = noise1(seed * 104729 + k * 37 + 1, q.closed ? waves : 1e9);
      const taper = Math.min(total / 4, p.wavelength);
      const pts = walkLine(line, step).map(({ p: [x, y], dir: [ux, uy], at }): XY => {
        const t = (at / total) * waves;
        const ease = q.closed || !p.ends ? 1 : Math.min(1, at / taper, (total - at) / taper);
        const a = p.amplitude * Math.max(0, ease);
        let side: number, along = 0;
        if (p.style === 'rough') { side = n1(t); along = n2(t); } else if (p.style === 'loops') { side = 1 - Math.cos(2 * Math.PI * t); along = Math.sin(2 * Math.PI * t) * 1.2; } else side = waveValue(p.style as WaveForm, t);
        return [x - uy * side * a + ux * along * a, y + ux * side * a + uy * along * a];
      });
      const out = simplifyXY(pts, 0.01);
      return { ...q, pts: q.closed ? out.slice(0, -1) : out };
    });
  },
});

function dashes(line: XY[], dash: number, gap: number): XY[][] {
  const out: XY[][] = [];
  let left = dash, on = true, cur: XY[] = line.length ? [line[0]!] : [];
  for (let i = 1; i < line.length; i++) {
    let [ax, ay] = line[i - 1]!;
    const [bx, by] = line[i]!;
    for (let len = Math.hypot(bx - ax, by - ay); len > 1e-9;) {
      const go = Math.min(left, len), t = go / len;
      ax += (bx - ax) * t; ay += (by - ay) * t; len -= go; left -= go;
      if (on) cur.push([ax, ay]);
      if (left <= 1e-9) { if (on) out.push(cur); on = !on; left = on ? dash : gap; cur = [[ax, ay]]; }
    }
  }
  if (on && cur.length > 1) out.push(cur);
  return out;
}

/** The unit normal at each point, leaning so that offset sides stay parallel round a corner (up to a limit). */
function normals(pts: XY[], closed: boolean): XY[] {
  const n = pts.length;
  const dir = (i: number): XY | null => { const a = pts[(i + n) % n]!, b = pts[(i + 1 + n) % n]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]); return l > 1e-9 ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : null; };
  return pts.map((_, i) => {
    const before = closed || i > 0 ? dir(i - 1) : null, after = closed || i < n - 1 ? dir(i) : null;
    const a = before ?? after ?? [1, 0], b = after ?? before ?? [1, 0];
    const x = -(a[1] + b[1]), y = a[0] + b[0], l2 = x * x + y * y;
    if (l2 < 1e-6) return [-a[1], a[0]];
    const k = Math.min(2 / l2, 2 / Math.sqrt(l2));
    return [x * k, y * k];
  });
}
function offsetLine(q: Path, d: number): Path {
  if (d === 0) return q;
  const nn = normals(q.pts, q.closed);
  return { ...q, pts: q.pts.map(([x, y], i): XY => [x + nn[i]![0] * d, y + nn[i]![1] * d]) };
}
/** The outline of a brush mark along the line: thin at the ends, full in the middle. A closed line gives two rings. */
function ribbon(q: Path, width: number): Path {
  const line = drawn(q), total = lengthOf(line);
  if (!(total > 0)) return q;
  const w = walkLine(line, Math.max(0.2, Math.min(1, total / 40)));
  const nn = normals(w.map((s) => s.p), false);
  const side = (sign: number) => w.map(({ p: [x, y], at }, i): XY => { const r = (sign * width * Math.sin((Math.PI * at) / total)) / 2; return [x + nn[i]![0] * r, y + nn[i]![1] * r]; });
  return { pts: simplifyXY([...side(1), ...side(-1).reverse().slice(1)], 0.01).slice(0, -1), closed: true, pen: q.pen };
}

export const fill = modifier({
  id: 'fill', version: 1, name: 'Fill', category: 'Lines', seeded: true,
  description: 'Shades closed shapes, or the areas between lines, with strokes a pen can draw.', keywords: 'hatch shade honeycomb hexagons gyroid infill solid crosshatch dots concentric fade gradient bucket',
  params: {
    pattern: choice('Pattern', 'lines', [['lines', 'Lines'], ['cross', 'Crosshatch'], ['waves', 'Waves'], ['dots', 'Dots'], ['rings', 'Rings, following the outline'], ['honeycomb', 'Honeycomb'], ['gyroid', 'Gyroid']]),
    spacing: mm('Spacing', 1.2, 0.1, 50, 0.05), angle: deg('Angle', 45, -90, 90), vary: deg('Vary the angle', 0, 0, 90, 1, { hint: 'Each shape gets its own, up to this much either way' }),
    find: choice('Fill', 'closed', [['closed', 'Closed shapes'], ['areas', 'Areas between any lines']]),
    rule: choice('Overlapping shapes', 'each', [['each', 'Fill each'], ['odd', 'Leave overlaps empty']], { when: (p) => p.find === 'closed' }),
    only: points('Only the areas holding', [], { hint: 'With no points, every area is filled' }),
    share: num('Shapes to fill', 100, 0, 100, 1, '%'), fade: num('Fade out', 0, 0, 100, 1, '%', { hint: 'Across each area, by leaving out more and more' }), fadeAngle: deg('Fade towards', 90, -180, 180, 5, { when: (p) => p.fade !== 0 }),
    outline: toggle('Keep the outlines', true), pen: pen('Fill pen', 0),
  },
  thumb: { params: { spacing: 3 }, on: 'circle-packing' },
  run(paths, p, { random, centre }): Path[] {
    const shapes = new Map<number | string, XY[][]>();
    if (p.find === 'areas') enclosed(paths).forEach((s, i) => shapes.set(i, s));
    else paths.forEach((q, i) => {
      if (!q.closed || q.pts.length < 3) return;
      const key = p.rule === 'odd' ? 'all' : (q.group ?? `p${i}`), at = shapes.get(key);
      if (at) at.push(q.pts); else shapes.set(key, [q.pts]);
    });
    if (p.only.length) {
      const spots = p.only.map(([x, y]): XY => [centre[0] + x, centre[1] + y]);
      for (const [k, polys] of shapes) { const r = region(polys, true); if (!spots.some(([x, y]) => locate(r, x, y) !== 'out')) shapes.delete(k); }
    }
    const rand = random(), made: Path[] = [];
    const line = (pts: XY[]): Path => ({ pts, closed: false, pen: p.pen });
    let count = 0;
    for (const polys of shapes.values()) {
      const lucky = rand() * 100 < p.share, angle = p.angle + (rand() * 2 - 1) * p.vary;
      if (!lucky) continue;
      const b = boundsOf([{ pts: polys.flat(), closed: true, pen: '' }])!;
      count += ((b.x1 - b.x0) * (b.y1 - b.y0)) / (p.spacing * p.spacing) / (p.pattern === 'dots' ? 0.15 : 50);
      assertSize(count);
      const before = made.length;
      if (p.pattern === 'rings') {
        // half a spacing in from the edge, then on inwards until nothing is left
        const q = { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 }, f = distanceField([polys], q, gridStep(q, Math.max(0.05, Math.min(0.4, p.spacing / 4)), 120_000));
        const deepest = f.d.reduce((m, v) => Math.min(m, v), 0);
        for (let d = p.spacing / 2; d < -deepest; d += p.spacing) for (const s of outlinesAt(f, f.d, -d)) for (const pts of s) made.push({ pts, closed: true, pen: p.pen });
      } else if (p.pattern === 'waves') {
        const r = region(polys, true), a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
        const reach = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 + p.spacing, length = p.spacing * 6, n = Math.ceil((2 * reach) / (length / 16));
        for (let v = -Math.ceil(reach / p.spacing) * p.spacing; v <= reach; v += p.spacing) {
          const pts = Array.from({ length: n + 1 }, (_, i): XY => { const u = -reach + (2 * reach * i) / n, w = v + p.spacing * 0.8 * Math.sin((2 * Math.PI * u) / length); return [mx + u * c - w * s, my + u * s + w * c]; });
          made.push(...clipPath(line(pts), r).map((q) => ({ ...q, pts: simplifyXY(q.pts, 0.01) })));
        }
      } else if (p.pattern === 'honeycomb' || p.pattern === 'gyroid') {
        const r = region(polys, true), a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2, reach = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 + 2 * p.spacing;
        const add = (pts: XY[]) => made.push(...clipPath(line(pts.map(([u, v]): XY => [mx + u * c - v * s, my + u * s + v * c])), r));
        if (p.pattern === 'honeycomb') {
          // zigzag rows, and the short sides that join each to the next
          const w = p.spacing, e = w / Math.sqrt(3), n = Math.ceil(reach / (w / 2)), m = Math.ceil(reach / (1.5 * e)), odd = (k: number) => ((k % 2) + 2) % 2 === 1;
          for (let j = -m; j <= m; j++) {
            const y = (i: number) => j * 1.5 * e - (odd(i + j) ? 0.5 : 1) * e;
            add(Array.from({ length: 2 * n + 1 }, (_, k): XY => [((k - n) * w) / 2, y(k - n)]));
            for (let i = -n; i <= n; i++) if (odd(i + j)) add([[(i * w) / 2, y(i)], [(i * w) / 2, y(i) + e]]);
          }
        } else {
          // a level slice through the surface sin x cos y + sin y cos z + sin z cos x = 0: two wavy lines in every turn of y
          const unit = p.spacing / Math.PI, z = 0.6, n = Math.ceil((2 * reach) / (unit * Math.PI / 12)), m = Math.ceil(reach / (2 * p.spacing)) + 1;
          for (let j = -m; j <= m; j++) for (const side of [-1, 1]) add(simplifyXY(Array.from({ length: n + 1 }, (_, k): XY => { const u = -reach + (2 * reach * k) / n, x = u / unit, A = Math.sin(x), B = Math.cos(z); return [u, unit * (Math.atan2(B, A) + side * Math.acos(Math.max(-1, Math.min(1, (-Math.sin(z) * Math.cos(x)) / Math.hypot(A, B)))) + 2 * Math.PI * j)]; }), 0.005));
        }
      } else {
        const rows = hatch(polys, true, p.spacing, angle);
        if (p.pattern === 'dots') {
          const r = Math.min(p.spacing * 0.2, 0.5);
          for (const row of rows) for (const w of walkLine(row, p.spacing).slice(1, -1)) made.push({ pts: circlePts(w.p[0], w.p[1], r), closed: true, pen: p.pen });
        } else {
          for (const row of rows) made.push(line(row));
          if (p.pattern === 'cross') for (const row of hatch(polys, true, p.spacing, angle + 90)) made.push(line(row));
        }
      }
      if (p.fade > 0) {
        // every stroke has a rank, spread evenly; it runs only where the shade left is above it
        const a = (p.fadeAngle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), along = polys.flat().map(([x, y]) => x * c + y * s), lo = along.reduce((m, v) => Math.min(m, v), Infinity), hi = along.reduce((m, v) => Math.max(m, v), -Infinity);
        const left = ([x, y]: XY) => 1 - (p.fade / 100) * Math.max(0, Math.min(1, (x * c + y * s - lo) / (hi - lo || 1))), rank = (k: number) => ((k + 1) * 0.6180339887) % 1, mine = made.splice(before);
        if (p.pattern === 'dots') made.push(...mine.filter((q, k) => left(q.pts[0]!) > rank(k))); else made.push(...keepWhere(mine, (at, k) => left(at) > rank(k), 1));
      }
      count += made.slice(before).reduce((n, q) => n + q.pts.length, 0);
    }
    return p.outline ? [...paths, ...made] : [...paths.filter((q) => !q.closed), ...made];
  },
});
