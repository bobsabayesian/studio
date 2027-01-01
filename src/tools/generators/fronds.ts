import { swirl } from '../../geo/noise';
import { assertSize, boxRegion, clipPaths, type Path, type XY } from '../../geo/paths';
import { region } from '../../geo/region';
import { simplifyXY } from '../../geo/simplify';
import { deg, generator, mm, num, pen, toggle } from '../contract';

export const organicFronds = generator({
  id: 'organic-fronds', version: 1, name: 'Organic Fronds', category: 'Curves', seeded: true,
  description: 'Curling leaves with veins, bands and tendrils, grown from one root and mirrored.', keywords: 'leaf leaves plant veins tendril symmetry botanical fern orchid',
  params: {
    fronds: num('Fronds on each side', 6, 1, 20), size: mm('Length', 115, 10, 600, 1), width: num('Width', 26, 4, 70, 1, '%'), fan: deg('Fan', 150, 0, 180), curl: deg('Curl', 75, -250, 250), flutter: num('Flutter', 35, 0, 100, 1, '%', { hint: 'Waves along the edges' }),
    veins: num('Veins', 22, 0, 120), bands: num('Bands inside', 3, 0, 20), tendrils: num('Tendrils on each side', 3, 0, 20), rise: mm('Root height', -45, -500, 500, 1, { hint: 'Below the middle of the page when negative' }), mirror: toggle('Mirror', true, { hint: 'Otherwise the other side grows by itself' }),
    pen: pen('Outlines'), veinPen: pen('Veins and bands', 0),
  },
  thumb: { params: { size: 55, veins: 10, bands: 1, fronds: 5, rise: -25 } },
  run(p, ctx): Path[] {
    const [cx, cy] = ctx.centre, root: XY = [cx, cy - p.rise], far = 4 * (p.size + ctx.page.w + ctx.page.h), fronds = Math.round(p.fronds), steps = 90, rad = Math.PI / 180;
    assertSize(fronds * 2 * (steps * 2 * (p.bands + 2) + p.veins * 2 * 12) * 1.2);
    const half = (salt: number): Path[] => {
      const r = ctx.random(salt), seed = Math.floor(r() * 1e6), out: Path[] = [], over: XY[][] = [];
      // the nearest are drawn first, and hide what grows behind them
      const put = (paths: Path[], by: XY[] | null) => { let left = paths; for (const o of over) left = clipPaths(left, region([o], false), 'out'); out.push(...left); if (by) over.push(by); };
      const order = Array.from({ length: fronds }, (_, i) => i).sort((a, b) => Math.abs(a - fronds / 2) - Math.abs(b - fronds / 2));
      for (const i of order) {
        const u = fronds > 1 ? i / (fronds - 1) : 0.4, from = -90 + 8 + u * p.fan + (r() - 0.5) * 10, long = p.size * (1 - 0.45 * u) * (0.85 + 0.3 * r()), bend = p.curl * (0.6 + 0.6 * r()) * (u < 0.15 ? 0.5 : 1), wide = (long * p.width) / 200, wave = 3 + Math.floor(r() * 4), phase = r() * 7;
        const spine: { p: XY; n: XY; w: [number, number] }[] = [];
        let x = root[0], y = root[1];
        for (let k = 0; k <= steps; k++) {
          const t = k / steps, a = (from + bend * t * t) * rad, body = Math.sin(Math.PI * Math.min(1, t ** 0.75)) ** 0.8 * (1 - 0.25 * t);
          const ripple = (s: number) => 1 + (p.flutter / 100) * (0.45 * Math.sin(t * wave * 2 * Math.PI + phase + s) + 0.5 * swirl(t * 5 + s * 9, i * 7.7, 1, seed)) * Math.min(1, t * 4);
          spine.push({ p: [x, y], n: [-Math.sin(a), Math.cos(a)], w: [Math.max(0, wide * body * ripple(0)), Math.max(0, wide * body * ripple(2))] });
          x += (Math.cos(a) * long) / steps; y += (Math.sin(a) * long) / steps;
        }
        const side = (share: number, which: 0 | 1): XY[] => spine.map((s): XY => { const d = (which ? -1 : 1) * s.w[which] * share; return [s.p[0] + s.n[0] * d, s.p[1] + s.n[1] * d]; });
        const ring = (share: number): XY[] => simplifyXY([...side(share, 0), ...side(share, 1).slice(1, -1).reverse()], 0.01), edge = ring(1), parts: Path[] = [{ pts: edge, closed: true, pen: p.pen }, { pts: simplifyXY(spine.map((s) => s.p), 0.01), closed: false, pen: p.veinPen }];
        const bands = Math.round(p.bands), veins = Math.round(p.veins);
        for (let k = 1; k <= bands; k++) for (const which of [0, 1] as const) parts.push({ pts: simplifyXY(side(1 - k / (bands + 1), which).slice(3, -3), 0.01), closed: false, pen: p.veinPen });
        for (let k = 1; k <= veins; k++) for (const which of [0, 1] as const) {
          // a vein leaves the spine and leans towards the tip until it reaches the edge
          const t0 = (k / (veins + 1)) * 0.94, pts: XY[] = [];
          for (let h = 0; h <= 10; h++) { const q = h / 10, t = Math.min(1, t0 + 0.09 * q ** 0.7) * steps, j = Math.min(steps - 1, Math.floor(t)), f = t - j, a = spine[j]!, b = spine[j + 1]!, d = (which ? -1 : 1) * (a.w[which] * (1 - f) + b.w[which] * f) * q; pts.push([a.p[0] * (1 - f) + b.p[0] * f + (a.n[0] * (1 - f) + b.n[0] * f) * d, a.p[1] * (1 - f) + b.p[1] * f + (a.n[1] * (1 - f) + b.n[1] * f) * d]); }
          parts.push({ pts: simplifyXY(pts, 0.01), closed: false, pen: p.veinPen });
        }
        put(parts, edge);
      }
      for (let i = 0; i < Math.round(p.tendrils); i++) {
        let a = (-90 + (0.1 + 0.9 * r()) * Math.max(20, p.fan)) * rad, x = root[0], y = root[1];
        const long = p.size * (0.7 + 0.6 * r()), way = r() < 0.5 ? -1 : 1, pts: XY[] = [[x, y]];
        // it winds ever tighter towards its end
        for (let k = 0; k < 260; k++) { const t = k / 260; a += way * (0.004 + 0.13 * t ** 5); const s = (long / 260) * (1 - 0.75 * t ** 3); x += Math.cos(a) * s; y += Math.sin(a) * s; pts.push([x, y]); }
        put([{ pts: simplifyXY(pts, 0.01), closed: false, pen: p.pen }], null);
      }
      return clipPaths(out, boxRegion(cx, root[1] - far, cx + far, root[1] + far), 'in');
    };
    const flip = (paths: Path[]) => paths.map((q): Path => ({ ...q, pts: q.pts.map(([x, y]): XY => [2 * cx - x, y]) })), right = half(0);
    return [...right, ...flip(p.mirror ? right : half(1))];
  },
});
