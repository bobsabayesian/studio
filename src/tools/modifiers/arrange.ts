import { boundsOfShapes, distanceAt, distanceField, gridStep, shapesOf } from '../../geo/field';
import { packCircles } from '../../geo/pack';
import { apply, assertSize, bend, boundsOf, circlePts, clipPaths, clipToBox, copies, countPoints, drawn, joinPaths, lengthOf, multiply, reflectAcross, ToolError, transformPaths, translate, turnAbout, walkLine, type Matrix, type Path, type XY } from '../../geo/paths';
import { region } from '../../geo/region';
import { choice, deg, layer, mm, modifier, num, point, toggle } from '../contract';

const middle = (paths: Path[]): XY => { const b = boundsOf(paths); return b ? [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2] : [0, 0]; };
const off = (c: XY, p: XY): XY => [c[0] + p[0], c[1] + p[1]];

export const spiral = modifier({
  id: 'spiral', version: 1, name: 'Spiral', category: 'Repeat', seeded: false,
  description: 'Copies set along a spiral, growing as they go.', keywords: 'phyllotaxis swirl coil sunflower',
  params: {
    count: num('Copies', 60, 1, 2000), turns: num('Turns', 4, 0.1, 200, 0.05), start: mm('Start radius', 8, 0, 1000, 0.5), growth: mm('Grow each turn', 18, 0.1, 500, 0.5),
    from: num('First size', 8, 1, 500, 1, '%'), to: num('Last size', 35, 1, 500, 1, '%'),
    spacing: choice('Spacing', 'even', [['even', 'Even along the line'], ['angle', 'Even turns']]), rotate: toggle('Turn the copies too', true), at: deg('Start at', 0), centre: point('Centre'),
  },
  thumb: { params: { count: 26, turns: 2.4, start: 6, growth: 20, from: 12, to: 40 }, onScale: 0.5 },
  guide: (p) => ({ circle: { at: p.centre, r: p.start + p.growth * p.turns } }),
  run(paths, p, { centre }): Path[] {
    const c = off(centre, p.centre), m = middle(paths), n = Math.round(p.count);
    // for even spacing: how far along the spiral each share of the turns is, near enough to look it up backwards
    const far = (t: number) => p.start * t * p.turns + (p.growth * (t * p.turns) ** 2) / 2;
    const share = (k: number) => { const u = n > 1 ? k / (n - 1) : 0; if (p.spacing === 'angle' || !u) return u; const want = u * far(1), a = p.growth / 2, b = p.start; return (-b + Math.sqrt(b * b + 4 * a * want)) / (2 * a) / p.turns; };
    return copies(paths, Array.from({ length: n }, (_, k) => {
      const t = share(k), turn = p.at + t * p.turns * 360, r = p.start + p.growth * t * p.turns, size = (p.from + (p.to - p.from) * t) / 100;
      const to = apply(turnAbout(c, turn), [c[0], c[1] - r]);
      return multiply(translate(to[0] - m[0], to[1] - m[1]), turnAbout(m, p.rotate ? turn : 0, size));
    }));
  },
});

export const kaleidoscope = modifier({
  id: 'kaleidoscope', version: 1, name: 'Kaleidoscope', category: 'Repeat', seeded: false,
  description: 'Takes one wedge of the drawing and reflects it all the way round.', keywords: 'mandala symmetry mirror wedge',
  params: {
    segments: num('Wedges', 12, 2, 72, 2, undefined, { hint: 'Always an even number, so every edge meets its reflection' }), angle: deg('Turn the wedge', 0), source: deg('Turn the drawing', 0), shift: point('Move the drawing'),
    radius: mm('Radius', 0, 0, 1000, 1, { hint: '0 keeps everything' }), twist: deg('Twist', 0, -720, 720, 5), centre: point('Centre'),
  },
  thumb: { params: { segments: 8 }, on: 'truchet', onParams: { cols: 9, rows: 9 } },
  guide: (p) => ({ axes: Array.from({ length: Math.round(p.segments / 2) }, (_, k) => ({ at: p.centre, deg: p.angle + (k * 360) / (2 * Math.round(p.segments / 2)) })), ...(p.radius ? { circle: { at: p.centre, r: p.radius } } : {}) }),
  run(paths, p, { centre }): Path[] {
    const c = off(centre, p.centre), n = Math.round(p.segments / 2), wedge = 180 / n;
    const src = transformPaths(paths, multiply(translate(p.shift[0], p.shift[1]), turnAbout(c, p.source))), b = boundsOf(src);
    if (!b) return [];
    const far = p.radius || 4 * Math.max(...[b.x0, b.x1].map((x) => Math.abs(x - c[0])), ...[b.y0, b.y1].map((y) => Math.abs(y - c[1])), 1), steps = p.radius ? Math.ceil(wedge) + 1 : 4;
    const edge = Array.from({ length: steps + 1 }, (_, k): XY => { const a = ((p.angle + (wedge * k) / steps) * Math.PI) / 180; return [c[0] + far * Math.cos(a), c[1] + far * Math.sin(a)]; });
    const part = clipPaths(src, region([n === 1 ? edge : [c, ...edge]], false));
    const whole = joinPaths(copies(part, Array.from({ length: n }, (_, k) => turnAbout(c, k * 2 * wedge)).flatMap((m) => [m, multiply(m, reflectAcross(c, p.angle + wedge))])));
    if (!p.twist) return whole;
    const reach = p.radius || Math.max(1, ...whole.flatMap((q) => q.pts.map(([x, y]) => Math.hypot(x - c[0], y - c[1]))));
    return bend(whole, ([x, y]) => { const dx = x - c[0], dy = y - c[1], a = (p.twist * Math.PI * Math.hypot(dx, dy)) / reach / 180; return [c[0] + dx * Math.cos(a) - dy * Math.sin(a), c[1] + dx * Math.sin(a) + dy * Math.cos(a)]; });
  },
});

export const duplicator = modifier({
  id: 'duplicator', version: 1, name: 'Duplicator', category: 'Repeat', seeded: true,
  description: 'Lays changed copies over the drawing, each in the next pen if you like.', keywords: 'repeat echo offset colour cycle layers',
  params: {
    count: num('Copies', 5, 1, 300, 1, undefined, { hint: 'With the original' }), dx: mm('Move across', 6, -500, 500, 0.5), dy: mm('Move down', 6, -500, 500, 0.5), turn: deg('Turn each', 0, -180, 180, 0.5), scale: num('Size of each next', 100, 50, 150, 0.5, '%'),
    jitter: mm('Scatter', 0, 0, 200, 0.5), wobble: deg('Vary the turn', 0, 0, 180), pens: choice('Pens', 'keep', [['keep', 'As they are'], ['cycle', 'The next pen for each copy']]), centre: point('Turn about'),
  },
  thumb: { params: { count: 5, dx: 0, dy: 0, turn: 6, scale: 82 } },
  run(paths, p, { centre, random, pens }): Path[] {
    const c = off(centre, p.centre), rand = random(), n = Math.round(p.count), out: Path[] = [];
    const span = paths.reduce((m, q) => Math.max(m, q.group ?? -1), -1) + 1;
    assertSize(countPoints(paths) * n);
    for (let k = 0; k < n; k++) {
      const a = rand() * 2 - 1, b = rand() * 2 - 1, w = rand() * 2 - 1, some = k ? 1 : 0; // the first stays put
      const m = multiply(translate(k * p.dx + some * a * p.jitter, k * p.dy + some * b * p.jitter), turnAbout(c, k * p.turn + some * w * p.wobble, (p.scale / 100) ** k));
      for (const q of transformPaths(paths, m)) {
        const pen = p.pens === 'cycle' && pens.length ? pens[(Math.max(0, pens.indexOf(q.pen)) + k) % pens.length]! : q.pen;
        out.push({ ...q, pen, ...(q.group === undefined ? {} : { group: q.group + span * k }) });
      }
    }
    return out;
  },
});

export const followPath = modifier({
  id: 'follow-path', version: 1, name: 'Follow Path', category: 'Repeat', seeded: false,
  description: 'Sets copies along the lines of another layer, or bends the drawing to run along them.', keywords: 'along curve border text brush pattern',
  params: {
    path: layer('Follow', 'A circle', { hint: 'Hide that layer to use it without plotting it' }), radius: mm('Radius', 60, 1, 1000, 1, { when: (p) => !p.path }),
    mode: choice('How', 'place', [['place', 'Set copies along it'], ['bend', 'Bend along it']]), scale: num('Size', 30, 1, 500, 1, '%'),
    spacing: mm('Spacing', 25, 0.5, 1000, 0.5, { when: (p) => p.mode === 'place', hint: 'Adjusted a little to fit a whole number' }), align: toggle('Turn with the line', true, { when: (p) => p.mode === 'place' }), turn: deg('Turn each', 0, -180, 180, 1, { when: (p) => p.mode === 'place' }),
    gap: mm('Gap between', 0, 0, 500, 0.5, { when: (p) => p.mode === 'bend' }), side: mm('Shift sideways', 0, -500, 500, 0.5),
  },
  thumb: { params: { radius: 42, scale: 22, spacing: 26 } },
  guide: (p) => (p.path ? {} : { circle: { at: [0, 0], r: p.radius } }),
  run(paths, p, ctx): Path[] {
    const c = ctx.centre, rails = ctx.layer(p.path) ?? [{ pts: circlePts(c[0], c[1], p.radius), closed: true, pen: '' }], m = middle(paths), b = boundsOf(paths);
    if (!b) return [];
    const size = p.scale / 100, out: Path[] = [];
    let group = 0, points = 0;
    const add = (made: Path[]) => { const span = made.reduce((k, q) => Math.max(k, q.group ?? -1), -1) + 1; for (const q of made) out.push(q.group === undefined ? q : { ...q, group: q.group + group }); group += span; };
    for (const rail of rails) {
      const line = drawn(rail), total = lengthOf(line);
      if (!(total > 1e-6)) continue;
      if (p.mode === 'place') {
        const n = Math.max(1, Math.round(total / p.spacing)), at = walkLine(line, (total / n) * (1 + 1e-9)).slice(0, rail.closed ? n : n + 1);
        assertSize((points += at.length * countPoints(paths)));
        for (const { p: q, dir: [ux, uy] } of at) add(transformPaths(paths, multiply(translate(q[0] - uy * p.side - m[0], q[1] + ux * p.side - m[1]), turnAbout(m, (p.align ? (Math.atan2(uy, ux) * 180) / Math.PI : 0) + p.turn, size))));
        continue;
      }
      // whole repeats, stretched a little so they fill the line exactly
      const w = (b.x1 - b.x0) * size, each = Math.max(0.5, w + p.gap), n = Math.max(1, Math.round(total / each)), step = total / n, stretch = step / each;
      const walk = walkLine(line, 0.25), last = walk.length - 1;
      const on = (s: number, h: number): XY => {
        const t = Math.max(0, Math.min(1, s / total)) * last, i = Math.min(last - 1, Math.floor(t)), f = t - i, u = walk[i]!, v = walk[Math.min(last, i + 1)]!;
        const dx = u.dir[0] + (v.dir[0] - u.dir[0]) * f, dy = u.dir[1] + (v.dir[1] - u.dir[1]) * f, l = Math.hypot(dx, dy) || 1;
        return [u.p[0] + (v.p[0] - u.p[0]) * f - (dy / l) * h, u.p[1] + (v.p[1] - u.p[1]) * f + (dx / l) * h];
      };
      assertSize((points += n * countPoints(paths)));
      for (let k = 0; k < n; k++) add(bend(paths, ([x, y]) => on(k * step + ((x - b.x0) * size + p.gap / 2) * stretch, (y - m[1]) * size + p.side), 0.5 / Math.max(size, 0.05)));
    }
    return out;
  },
});

export const packShape = modifier({
  id: 'pack-shape', version: 1, name: 'Pack into Shape', category: 'Repeat', seeded: true,
  description: 'Scatters copies of all sizes inside a shape without letting them overlap.', keywords: 'fill scatter collage silhouette nest',
  params: {
    within: layer('Fill', 'The page', { hint: 'Hide that layer to use its shape without plotting it' }), min: mm('Smallest copy', 5, 0.5, 500, 0.5, { hint: 'Across, corner to corner' }), max: mm('Largest copy', 35, 0.5, 1000, 0.5), gap: mm('Gap', 1, 0, 100, 0.1),
    most: num('Most copies', 300, 1, 5000), vary: deg('Vary the turn', 180, 0, 180), split: toggle('Use each shape by itself', false, { hint: 'Picks one of the shapes below for every copy' }),
  },
  thumb: { params: { min: 8, max: 40 } },
  run(paths, p, ctx): Path[] {
    const layerPaths = ctx.layer(p.within), { x0, y0, x1, y1 } = ctx.box, shapes = layerPaths ? shapesOf(layerPaths) : [[[[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[]]];
    if (!shapes.length) throw new ToolError('The chosen layer has no closed shape to fill.');
    const b = boundsOfShapes(shapes), field = distanceField(shapes, { x0: b.x0 - 1, y0: b.y0 - 1, x1: b.x1 + 1, y1: b.y1 + 1 }, gridStep(b));
    const by = new Map<string, Path[]>();
    if (p.split) paths.forEach((q, i) => { const k = q.group === undefined ? `p${i}` : `g${q.group}`, at = by.get(k); if (at) at.push(q); else by.set(k, [q]); }); else by.set('', paths);
    // each motif, with the circle round its middle that holds all of it
    const motifs = [...by.values()].flatMap((q) => { const c = middle(q); let r = 0; for (const s of q) for (const [x, y] of s.pts) r = Math.max(r, Math.hypot(x - c[0], y - c[1])); return r > 0 ? [{ q, c, r }] : []; });
    if (!motifs.length) return [];
    const min = p.min / 2, tries = Math.min(300_000, Math.ceil(((b.x1 - b.x0) * (b.y1 - b.y0) * 3) / (min * min)));
    const spots = packCircles(b, ctx.random(), { min, max: p.max / 2, gap: p.gap, tries, most: Math.round(p.most) }, (x, y) => -distanceAt(field, x, y) - 0.02), pick = ctx.random(1), out: Path[] = [];
    let group = 0, points = 0;
    for (const s of spots) {
      const o = motifs[Math.floor(pick() * motifs.length)]!, turn = (pick() * 2 - 1) * p.vary;
      assertSize((points += countPoints(o.q)));
      let top = group;
      for (const q of transformPaths(o.q, multiply(translate(s.x - o.c[0], s.y - o.c[1]), turnAbout(o.c, turn, s.r / o.r)))) { if (q.group !== undefined) top = Math.max(top, group + q.group + 1); out.push(q.group === undefined ? q : { ...q, group: q.group + group }); }
      group = top;
    }
    return out;
  },
});

export const seamlessTile = modifier({
  id: 'seamless-tile', version: 1, name: 'Seamless Tile', category: 'Repeat', seeded: false,
  description: 'Wraps the drawing round the edges of a tile, so repeats join without a seam.', keywords: 'pattern wallpaper repeat wrap torus brick half-drop',
  params: {
    width: mm('Tile width', 60, 5, 1000, 0.5), height: mm('Tile height', 60, 5, 1000, 0.5), offset: choice('Lay them', 'grid', [['grid', 'In a grid'], ['brick', 'Like bricks'], ['drop', 'Half-drop']]),
    show: choice('Show', 'all', [['all', 'Repeated over the page'], ['one', 'One tile']]), centre: point('Tile'),
  },
  thumb: { params: { width: 42, height: 42 }, onScale: 0.55 },
  guide: (p) => ({ box: { at: p.centre, w: p.width, h: p.height } }),
  run(paths, p, ctx): Path[] {
    const c = off(ctx.centre, p.centre), { width: w, height: h } = p, b = boundsOf(paths);
    if (!b) return [];
    const u: XY = p.offset === 'drop' ? [w, h / 2] : [w, 0], v: XY = p.offset === 'brick' ? [w / 2, h] : [0, h];
    const reachable = (box: { x0: number; y0: number; x1: number; y1: number }, from: { x0: number; y0: number; x1: number; y1: number }): Matrix[] => {
      const n = Math.ceil((Math.max(box.x1 - from.x0, from.x1 - box.x0)) / w) + 2, k = Math.ceil((Math.max(box.y1 - from.y0, from.y1 - box.y0)) / h) + 2, out: Matrix[] = [];
      for (let i = -n - k; i <= n + k; i++) for (let j = -k - n; j <= k + n; j++) { const x = i * u[0] + j * v[0], y = i * u[1] + j * v[1]; if (from.x0 + x < box.x1 && from.x1 + x > box.x0 && from.y0 + y < box.y1 && from.y1 + y > box.y0) out.push(translate(x, y)); }
      return out;
    };
    const tile = { x0: c[0] - w / 2, y0: c[1] - h / 2, x1: c[0] + w / 2, y1: c[1] + h / 2 };
    const wraps = reachable(tile, b);
    assertSize(countPoints(paths) * wraps.length);
    // what runs along the right or bottom edge is the left or top edge of the next tile: drawn there, once
    const last = ([x, y]: XY, [s, t]: XY) => (Math.abs(x - tile.x1) < 1e-9 && Math.abs(s - tile.x1) < 1e-9) || (Math.abs(y - tile.y1) < 1e-9 && Math.abs(t - tile.y1) < 1e-9);
    const one = clipToBox(copies(paths, wraps), tile).flatMap((q): Path[] => {
      const line = drawn(q), on = line.slice(1).map((e, i) => last(line[i]!, e));
      if (!on.includes(true)) return [q];
      const runs: XY[][] = [];
      on.forEach((gone, i) => { if (gone) return; if (i && !on[i - 1]) runs[runs.length - 1]!.push(line[i + 1]!); else runs.push([line[i]!, line[i + 1]!]); });
      return runs.map((pts) => ({ pts, closed: false, pen: q.pen }));
    });
    if (p.show === 'one') return one;
    const all = reachable({ x0: 0, y0: 0, x1: ctx.page.w, y1: ctx.page.h }, tile);
    return joinPaths(copies(one, all));
  },
});
