import { drawn, assertSize, boundsOf, lengthOf, totalLength, transformPaths, translate, walkLine, type Path, type XY } from '../../geo/paths';
import { keepWhere } from '../../geo/pieces';
import { simplifyXY } from '../../geo/simplify';
import { swirl } from '../../geo/noise';
import { choice, deg, image, mm, modifier, num, pen, point, toggle, type Picture } from '../contract';

const atLeast = (n: number) => (p: Record<string, unknown>) => (p.count as number) >= n;
export const recolor = modifier({
  id: 'recolor', version: 1, name: 'Recolor', category: 'Lines', seeded: true,
  description: 'Shares the lines out among the pens you choose. The lines themselves stay as they are.', keywords: 'colour pens palette stripes random',
  params: {
    count: num('Pens to use', 2, 1, 6), pen1: pen('First', 0), pen2: pen('Second', 1, { when: atLeast(2) }), pen3: pen('Third', 2, { when: atLeast(3) }), pen4: pen('Fourth', 3, { when: atLeast(4) }), pen5: pen('Fifth', 4, { when: atLeast(5) }), pen6: pen('Sixth', 5, { when: atLeast(6) }),
    rule: choice('Share out by', 'order', [['order', 'Turn by turn'], ['random', 'Chance'], ['length', 'Length, shortest first'], ['blocks', 'Order, in blocks'], ['across', 'Place, left to right'], ['down', 'Place, top to bottom']]),
  },
  run(paths, p, { random }): Path[] {
    const pens = [p.pen1, p.pen2, p.pen3, p.pen4, p.pen5, p.pen6].slice(0, Math.round(p.count)), n = pens.length, rand = random();
    // a shape and its holes stay in one pen
    const keys = new Map<string, number>(), of = paths.map((q, i) => { const k = q.group === undefined ? `p${i}` : `g${q.group}`; if (!keys.has(k)) keys.set(k, keys.size); return keys.get(k)!; }), total = keys.size;
    let pick: (k: number) => number;
    if (p.rule === 'order') pick = (k) => k % n;
    else if (p.rule === 'blocks') pick = (k) => Math.floor((k * n) / total);
    else if (p.rule === 'random') { const r = Array.from({ length: total }, () => Math.floor(rand() * n)); pick = (k) => r[k]!; } else {
      const size = new Float64Array(total), first = new Map<number, Path[]>();
      paths.forEach((q, i) => { const at = first.get(of[i]!); if (at) at.push(q); else first.set(of[i]!, [q]); });
      for (const [k, list] of first) { const b = boundsOf(list); size[k] = p.rule === 'length' ? totalLength(list) : !b ? 0 : p.rule === 'across' ? b.x0 + b.x1 : b.y0 + b.y1; }
      const rank = new Float64Array(total);
      [...size.keys()].sort((a, b) => size[a]! - size[b]!).forEach((k, i) => { rank[k] = i; });
      pick = (k) => Math.floor((rank[k]! * n) / total);
    }
    return paths.map((q, i) => { const to = pens[pick(of[i]!)]!; return q.pen === to ? q : { ...q, pen: to }; });
  },
});

export const lineFilter = modifier({
  id: 'line-filter', version: 1, name: 'Line Filter', category: 'Lines', seeded: true,
  description: 'Keeps some of the lines and drops the rest.', keywords: 'select nth thin remove delete short random',
  params: {
    rule: choice('Keep', 'nth', [['nth', 'Every so many'], ['random', 'A share, by chance'], ['range', 'A run of them'], ['length', 'By length'], ['closed', 'Closed lines']]),
    n: num('One in', 2, 1, 200, 1, undefined, { when: (p) => p.rule === 'nth' }), skip: num('Starting after', 0, 0, 200, 1, undefined, { when: (p) => p.rule === 'nth' }),
    share: num('Share', 50, 0, 100, 1, '%', { when: (p) => p.rule === 'random' }), from: num('From', 0, 0, 100, 0.5, '%', { when: (p) => p.rule === 'range' }), to: num('To', 50, 0, 100, 0.5, '%', { when: (p) => p.rule === 'range' }),
    shortest: mm('Shortest', 10, 0, 5000, 0.5, { when: (p) => p.rule === 'length' }), longest: mm('Longest', 0, 0, 20000, 1, { when: (p) => p.rule === 'length', hint: '0 sets no limit' }), invert: toggle('Keep the others instead', false),
  },
  thumb: { on: 'moire-curtain', params: { n: 3 }, onParams: { pitch: 3 } },
  run(paths, p, { random }): Path[] {
    const rand = random(), n = Math.round(p.n), skip = Math.round(p.skip);
    return paths.filter((q, i) => {
      const luck = rand(), length = p.rule === 'length' ? lengthOf(drawn(q)) : 0;
      const keep = p.rule === 'nth' ? (((i - skip) % n) + n) % n === 0 : p.rule === 'random' ? luck * 100 < p.share : p.rule === 'range' ? i >= (p.from / 100) * paths.length && i < (p.to / 100) * paths.length : p.rule === 'closed' ? q.closed : length >= p.shortest && (p.longest === 0 || length <= p.longest);
      return keep !== p.invert;
    });
  },
});

export const distress = modifier({
  id: 'distress', version: 1, name: 'Distress', category: 'Lines', seeded: true,
  description: 'Wears the lines away in dry patches and streaks, like a tired print.', keywords: 'worn grunge print texture misregister dry roller',
  params: {
    coverage: num('Ink left', 75, 0, 100, 1, '%'), grain: mm('Size of the patches', 8, 0.5, 200, 0.5), streak: num('Streaks', 1, 1, 30, 0.5, '×', { hint: 'How much longer than wide the patches are' }), angle: deg('Streak angle', 0, -90, 90, 1, { when: (p) => p.streak !== 1 }), jitter: num('Rough edges', 20, 0, 100, 1, '%'),
    second: toggle('Print it twice', false), dx: mm('Second across', 0.8, -20, 20, 0.1, { when: (p) => !!p.second }), dy: mm('Second down', 0.5, -20, 20, 0.1, { when: (p) => !!p.second }), pen: pen('Second pen', 1, { when: (p) => !!p.second }),
  },
  thumb: { params: { coverage: 65, grain: 9 } },
  run(paths, p, { seed, centre }): Path[] {
    const b = boundsOf(paths);
    if (!b) return [];
    const a = (p.angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const worn = (list: Path[], salt: number): Path[] => {
      const ink = ([x, y]: XY) => { const dx = x - centre[0], dy = y - centre[1], u = (dx * ca + dy * sa) / p.streak, v = -dx * sa + dy * ca; return swirl(u, v, p.grain, seed * 2 + salt) + (p.jitter / 100) * 0.5 * swirl(u, v, p.grain / 5, seed * 2 + salt + 7919); };
      if (p.coverage >= 100) return list;
      if (p.coverage <= 0) return [];
      // the level that leaves the share asked for, from places spread over the lines themselves
      const total = totalLength(list), seen = list.flatMap((q) => (q.pts.length > 1 ? walkLine(drawn(q), Math.max(total / 3000, 0.05)).map((w) => ink(w.p)) : [])).sort((m, n) => m - n);
      const level = seen[Math.min(seen.length - 1, Math.floor(((100 - p.coverage) / 100) * seen.length))] ?? 0;
      return keepWhere(list, (q) => ink(q) >= level, Math.max(0.2, Math.min(1, p.grain / 12)));
    };
    const first = worn(paths, 0);
    return p.second ? [...first, ...worn(transformPaths(paths, translate(p.dx, p.dy)), 1).map((q) => { const { group: _, ...rest } = q; return { ...rest, pen: p.pen }; })] : first;
  },
});

/** A lit ball, for when no picture has been chosen. */
const BALL: Picture = { aspect: 1, dark: (u, v) => { const x = 2 * u - 1, y = 2 * v - 1, r2 = x * x + y * y; if (r2 >= 0.81) return 0; const z = Math.sqrt(0.81 - r2); return Math.max(0, Math.min(1, 0.95 - (-0.5 * x - 0.6 * y + 0.62 * z) / 0.9)); } };

export const imageOverlay = modifier({
  id: 'image-overlay', version: 1, name: 'Image Overlay', category: 'Lines', seeded: false,
  description: 'Shades a picture into the lines below by shaking them where it is dark.', keywords: 'photo squiggle tone portrait picture wave',
  params: {
    picture: image('Picture', 'A shaded ball'), width: mm('Width', 170, 5, 2000, 1), amplitude: mm('Height of the waves', 1.4, 0, 50, 0.1), wavelength: mm('Length of a wave', 1.6, 0.3, 100, 0.1),
    contrast: num('Contrast', 100, 20, 400, 5, '%'), invert: toggle('Shake the light parts instead', false), clip: toggle('Leave out lines beyond the picture', false), centre: point('Middle of the picture'),
  },
  thumb: { on: 'moire-curtain', params: { width: 120, amplitude: 1.6, wavelength: 2.6 }, onParams: { offset: 0, slide: 0, pitch: 4 } },
  run(paths, p, ctx): Path[] {
    if (p.amplitude === 0 && !p.clip) return paths;
    const pic = ctx.image(p.picture) ?? BALL, w = p.width, h = w / pic.aspect, x0 = ctx.centre[0] + p.centre[0] - w / 2, y0 = ctx.centre[1] + p.centre[1] - h / 2;
    const on = ([x, y]: XY) => x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h;
    const dark = (q: XY) => { if (!on(q)) return 0; const d = Math.max(0, Math.min(1, (pic.dark((q[0] - x0) / w, (q[1] - y0) / h) - 0.5) * (p.contrast / 100) + 0.5)); return p.invert ? 1 - d : d; };
    const step = p.wavelength / 12;
    assertSize(totalLength(paths) / step);
    const src = p.clip ? keepWhere(paths, on, Math.max(0.5, step)) : paths;
    return src.map((q) => {
      const line = drawn(q), total = lengthOf(line);
      if (!(total > 0)) return q;
      const waves = Math.max(1, Math.round(total / p.wavelength));
      let moved = false;
      const pts = walkLine(line, step).map(({ p: at, dir: [ux, uy], at: s }): XY => {
        // almost white counts as white, so blank paper leaves lines perfectly straight
        const d = dark(at), a = d < 0.02 ? 0 : p.amplitude * d * Math.sin((2 * Math.PI * waves * s) / total);
        if (a) moved = true;
        return [at[0] - uy * a, at[1] + ux * a];
      });
      if (!moved) return q;
      const out = simplifyXY(pts, 0.01);
      return { ...q, pts: q.closed ? out.slice(0, -1) : out };
    });
  },
});
