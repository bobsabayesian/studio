import { outlinesAt } from '../../geo/field';
import { boundsOf, MAX_POINTS, ToolError, transformPaths, type Path, type XY } from '../../geo/paths';
import { areaOf, areaParams } from '../area';
import { choice, deg, generator, num, pen, point, text } from '../contract';

interface Rules { axiom: string; rules: Record<string, string>; angle: number; /** the way it sets off, degrees */ start?: number }
const CLASSIC: Record<string, Rules> = {
  koch: { axiom: 'F--F--F', rules: { F: 'F+F--F+F' }, angle: 60 },
  dragon: { axiom: 'FX', rules: { X: 'X+YF+', Y: '-FX-Y' }, angle: 90 },
  levy: { axiom: 'F', rules: { F: '+F--F+' }, angle: 45 },
  hilbert: { axiom: 'A', rules: { A: '+BF-AFA-FB+', B: '-AF+BFB+FA-' }, angle: 90 },
  arrowhead: { axiom: 'A', rules: { A: 'B-A-B', B: 'A+B+A' }, angle: 60 },
  gosper: { axiom: 'A', rules: { A: 'A-B--B+A++AA+B-', B: '+A-BB--B-A++A+B' }, angle: 60 },
  plant: { axiom: 'X', rules: { X: 'F+[[X]-X]-F[-FX]+X', F: 'FF' }, angle: 25, start: -65 },
};
/** In the curves made of A and B, both letters draw; where they only mark places (Hilbert), F draws. */
const DRAWS: Record<string, string> = { arrowhead: 'AB', gosper: 'AB' };

/** "F=F+F; X=FX" or one rule on each line. */
export function readRules(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/[;\n]/)) {
    if (!line.trim()) continue;
    const m = /^\s*(\S)\s*(?:=|->|→|:)\s*(.*)$/.exec(line);
    if (!m) throw new ToolError(`“${line.trim().slice(0, 30)}” is not a rule. Write rules like F=F+F-F.`);
    out[m[1]!] = m[2]!.replace(/\s+/g, '');
  }
  return out;
}
/** The line a turtle draws: letters in `draws` go forward, f moves without drawing, + and - turn, | turns about, [ and ] go back to a place. */
export function grow({ axiom, rules, angle, start = 0 }: Rules, depth: number, draws = 'FG'): XY[][] {
  let s = axiom.replace(/\s+/g, '');
  for (let i = 0; i < depth; i++) {
    let n = 0;
    for (const c of s) n += rules[c]?.length ?? 1;
    if (n > MAX_POINTS) throw new ToolError('These rules grow too long at this depth. Use fewer steps.');
    let next = '';
    for (const c of s) next += rules[c] ?? c;
    s = next;
  }
  const out: XY[][] = [], back: [number, number, number][] = [];
  let x = 0, y = 0, a = 0, line: XY[] = [[0, 0]];
  // whole turns are counted, not added up, so that long curves close exactly
  const move = (pen: boolean) => { const t = ((start + a * angle) * Math.PI) / 180; x += Math.cos(t); y += Math.sin(t); if (pen) line.push([x, y]); else { if (line.length > 1) out.push(line); line = [[x, y]]; } };
  for (const c of s) {
    if (draws.includes(c)) move(true);
    else if (c === 'f') move(false);
    else if (c === '+') a++;
    else if (c === '-') a--;
    else if (c === '|') a += 180 / angle;
    else if (c === '[') back.push([x, y, a]);
    else if (c === ']') { const b = back.pop(); if (!b) continue; if (line.length > 1) out.push(line); [x, y, a] = b; line = [[x, y]]; }
  }
  if (line.length > 1) out.push(line);
  return out;
}

/** A fern made of smaller ferns: the stem, drawn again in every part. */
function fern(depth: number, curl: number): XY[][] {
  const out: XY[][] = [], c = (curl * Math.PI) / 180;
  const frond = (x: number, y: number, a: number, size: number, left: number, side: number) => {
    const stem: XY[] = [[x, y]];
    let s = size, t = a, k = 0;
    while (s > size * 0.06 && k < 60) {
      const step = s * 0.16;
      x += Math.cos(t) * step; y += Math.sin(t) * step; stem.push([x, y]); t += side * c * 0.12; s *= 0.9; k++;
      if (left > 0) for (const d of [-1, 1]) frond(x, y, t + d * 1.15, s * 0.36, left - 1, -d);
      if (out.length > 120_000) throw new ToolError('This fern has too many leaves. Use fewer steps.');
    }
    out.push(stem);
  };
  frond(0, 0, -Math.PI / 2, 1, depth, 1);
  return out;
}

const field = (p: Record<string, unknown>) => p.family === 'mandelbrot' || p.family === 'julia', curve = (p: Record<string, unknown>) => !field(p), ownRules = (p: Record<string, unknown>) => p.family === 'own';
export const fractalAtlas = generator({
  id: 'fractal-atlas', version: 1, name: 'Fractal Atlas', category: 'Curves', seeded: false,
  description: 'Famous fractals as pen lines: Mandelbrot and Julia contours, folding curves, ferns, and rules of your own.', keywords: 'mandelbrot julia koch snowflake dragon hilbert sierpinski gosper levy fern l-system lindenmayer',
  params: {
    family: choice('Fractal', 'mandelbrot', [['mandelbrot', 'Mandelbrot'], ['julia', 'Julia'], ['koch', 'Koch snowflake'], ['dragon', 'Dragon'], ['levy', 'Lévy C'], ['hilbert', 'Hilbert'], ['arrowhead', 'Sierpinski arrowhead'], ['gosper', 'Gosper'], ['plant', 'Branching plant'], ['fern', 'Fern'], ['own', 'Your own rules']]),
    ...areaParams,
    levels: num('Contours', 24, 1, 120, 1, undefined, { when: field }), limit: num('Steps before giving up', 60, 5, 1000, 1, undefined, { when: field, hint: 'More follow the edge more closely' }),
    real: num('View across', -0.6, -3, 3, 0.001, undefined, { when: field }), imag: num('View down', 0, -3, 3, 0.001, undefined, { when: field }), zoom: num('Zoom', 1, 0.3, 20000, 0.1, '×', { when: field }),
    cr: num('Julia number, real', -0.79, -2, 2, 0.001, undefined, { when: (p) => p.family === 'julia' }), ci: num('Julia number, imaginary', 0.156, -2, 2, 0.001, undefined, { when: (p) => p.family === 'julia' }),
    depth: num('Depth', 4, 0, 20, 1, undefined, { when: curve, hint: 'How often the rules are applied' }), curl: deg('Curl', 12, -60, 60, 1, { when: (p) => p.family === 'fern' }),
    axiom: text('Starts as', 'F', { when: ownRules, max: 200 }), rules: text('Rules', 'F=FF+[+F-F-F]-[-F+F+F]', { when: ownRules, lines: true, max: 2000, hint: 'F and G draw, f moves, + and - turn, [ and ] branch. One rule on each line.' }), angle: deg('Turn by', 22.5, 1, 180, 0.5, { when: ownRules }), start: deg('Set off at', -90, -180, 180, 1, { when: ownRules }),
    at: point('Middle'), pen: pen(),
  },
  thumb: { params: { levels: 12 } },
  run(p, ctx): Path[] {
    const b0 = areaOf(p, ctx), [dx, dy] = p.at, b = { x0: b0.x0 + dx, y0: b0.y0 + dy, x1: b0.x1 + dx, y1: b0.y1 + dy }, W = b.x1 - b.x0, H = b.y1 - b.y0;
    if (p.family === 'mandelbrot' || p.family === 'julia') {
      const step = Math.max(0.1, Math.sqrt((W * H) / 110_000)), w = Math.floor(W / step) + 1, h = Math.floor(H / step) + 1, v = new Float64Array(w * h), limit = Math.round(p.limit), unit = 3.2 / p.zoom / Math.min(W, H * 1.25), julia = p.family === 'julia', mid = julia ? [p.real + 0.6, p.imag] : [p.real, p.imag];
      if (w * h * limit > 3e8) throw new ToolError('That is too much to work out. Use fewer steps before giving up.');
      let lo = Infinity, hi = 0;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const u = mid[0]! + (i * step - W / 2) * unit, t = mid[1]! + (j * step - H / 2) * unit;
        let x = julia ? u : 0, y = julia ? t : 0, n = 0, m = x * x + y * y;
        const cr = julia ? p.cr : u, ci = julia ? p.ci : t;
        while (m < 1e4 && n < limit) { const q = x * x - y * y + cr; y = 2 * x * y + ci; x = q; m = x * x + y * y; n++; }
        // smooth between whole steps, so contours are curves and not stairs
        const e = n >= limit ? limit : Math.min(limit, n + 1 - Math.log2(Math.log(m) / Math.log(1e4)) );
        v[j * w + i] = -e; lo = Math.min(lo, e); if (e < limit) hi = Math.max(hi, e);
      }
      if (!(hi > lo)) throw new ToolError('There is nothing to draw in this view. Zoom out or move it.');
      const out: Path[] = [], levels = Math.round(p.levels), edge = step * 0.51, grid = { x0: b.x0, y0: b.y0, step, w, h }, X1 = b.x0 + (w - 1) * step, Y1 = b.y0 + (h - 1) * step;
      const rim = ([x, y]: XY) => (x <= b.x0 + 1e-6 ? 1 : 0) | (x >= X1 - 1e-6 ? 2 : 0) | (y <= b.y0 + 1e-6 ? 4 : 0) | (y >= Y1 - 1e-6 ? 8 : 0);
      for (let k = 1; k <= levels; k++) {
        // closer together at first, where the steps are wide apart on paper
        const level = lo + (hi - lo) * (k / (levels + 1)) ** 2;
        for (const shape of outlinesAt(grid, v, -level, 0.02)) for (const ring of shape) {
          // the frame of the view is not part of the contour
          const pts = ring.map(([x, y]): XY => [Math.min(X1, Math.max(b.x0, x)), Math.min(Y1, Math.max(b.y0, y))]), cut = pts.findIndex((q, i) => rim(q) & rim(pts[(i + 1) % pts.length]!));
          if (cut < 0) { const box = boundsOf([{ pts, closed: true, pen: '' }])!; if (Math.max(box.x1 - box.x0, box.y1 - box.y0) > edge * 2) out.push({ pts, closed: true, pen: p.pen }); continue; }
          let run: XY[] = [];
          for (let i = 1; i <= pts.length; i++) { const q = pts[(cut + i) % pts.length]!, next = pts[(cut + i + 1) % pts.length]!; run.push(q); if (i === pts.length || rim(q) & rim(next)) { if (run.length > 1) out.push({ pts: run, closed: false, pen: p.pen }); run = []; } }
        }
      }
      return out;
    }
    const depth = Math.round(p.depth);
    const lines = p.family === 'fern' ? fern(Math.min(depth, 4), p.curl) : p.family === 'own' ? grow({ axiom: p.axiom, rules: readRules(p.rules), angle: p.angle, start: p.start }, depth) : grow(CLASSIC[p.family]!, depth, DRAWS[p.family]);
    const paths = lines.map((pts): Path => { const loop = pts.length > 3 && Math.hypot(pts[0]![0] - pts[pts.length - 1]![0], pts[0]![1] - pts[pts.length - 1]![1]) < 1e-6; return { pts: loop ? pts.slice(0, -1) : pts, closed: loop, pen: p.pen }; }), box = boundsOf(paths);
    if (!box) throw new ToolError('These rules draw nothing. Something has to become F or G.');
    const k = Math.min(W / Math.max(1e-9, box.x1 - box.x0), H / Math.max(1e-9, box.y1 - box.y0));
    return transformPaths(paths, [k, 0, 0, k, (b.x0 + b.x1) / 2 - (k * (box.x0 + box.x1)) / 2, (b.y0 + b.y1) / 2 - (k * (box.y0 + box.y1)) / 2]);
  },
});
