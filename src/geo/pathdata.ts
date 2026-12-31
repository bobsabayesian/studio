import { apply, IDENTITY, type Matrix, type XY } from './paths';

/** One sub-path: where it starts, then a line (one point) or a cubic (two control points and an end) at a time. */
export interface Sub { start: XY; segs: ([XY] | [XY, XY, XY])[]; closed: boolean }

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Read any SVG path data. Quadratics and arcs become cubics. Reading stops at the first mistake, as browsers do. */
export function parsePath(d: string, m: Matrix = IDENTITY): Sub[] {
  const subs: Sub[] = [];
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cur: Sub | null = null;
  let last = '', cx = 0, cy = 0; // the last control point, for S and T
  const number = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/y;
  const flag = /[\s,]*([01])/y;
  const letter = /[\s,]*([a-zA-Z])/y;
  const read = (re: RegExp): string | null => { re.lastIndex = i; const f = re.exec(d); if (!f) return null; i = re.lastIndex; return f[1]!; };
  const at = (px: number, py: number) => apply(m, [px, py]);
  const begin = () => { if (!cur) { cur = { start: at(x, y), segs: [], closed: false }; subs.push(cur); } return cur; };
  const line = (px: number, py: number) => { begin().segs.push([at(px, py)]); x = px; y = py; };
  const cubic = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => { begin().segs.push([at(ax, ay), at(bx, by), at(px, py)]); x = px; y = py; };

  let cmd = '';
  while (i < d.length) {
    const next = read(letter);
    if (next !== null) cmd = next; else if (!cmd || cmd.toUpperCase() === 'Z') break;
    const up = cmd.toUpperCase(), n = ARITY[up];
    if (n === undefined || (!last && up !== 'M')) break;
    if (up === 'Z') { if (cur) (cur as Sub).closed = true; cur = null; x = sx; y = sy; last = 'Z'; continue; }
    const a: number[] = [];
    for (let k = 0; k < n; k++) { const t = read(up === 'A' && (k === 3 || k === 4) ? flag : number); if (t === null) break; a.push(Number(t)); }
    if (a.length < n) break;
    const ox = cmd === up ? 0 : x, oy = cmd === up ? 0 : y;
    switch (up) {
      case 'M': x = sx = a[0]! + ox; y = sy = a[1]! + oy; cur = null; cmd = cmd === up ? 'L' : 'l'; break; // more pairs are lines
      case 'L': line(a[0]! + ox, a[1]! + oy); break;
      case 'H': line(a[0]! + ox, y); break;
      case 'V': line(x, a[0]! + oy); break;
      case 'C': cx = a[2]! + ox; cy = a[3]! + oy; cubic(a[0]! + ox, a[1]! + oy, cx, cy, a[4]! + ox, a[5]! + oy); break;
      case 'S': { const [rx, ry] = last === 'C' || last === 'S' ? [2 * x - cx, 2 * y - cy] : [x, y]; cx = a[0]! + ox; cy = a[1]! + oy; cubic(rx, ry, cx, cy, a[2]! + ox, a[3]! + oy); break; }
      case 'Q': case 'T': {
        if (up === 'Q') { cx = a[0]! + ox; cy = a[1]! + oy; } else if (last === 'Q' || last === 'T') { cx = 2 * x - cx; cy = 2 * y - cy; } else { cx = x; cy = y; }
        const ex = a[n - 2]! + ox, ey = a[n - 1]! + oy;
        cubic(x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y), ex + (2 / 3) * (cx - ex), ey + (2 / 3) * (cy - ey), ex, ey);
        break;
      }
      case 'A': arc(x, y, a[0]!, a[1]!, a[2]!, !!a[3], !!a[4], a[5]! + ox, a[6]! + oy, cubic, line); break;
    }
    last = up;
  }
  return subs.filter((s) => s.segs.length);
}

/** An SVG arc as cubics of a quarter turn at most, following the SVG implementation notes. */
function arc(x1: number, y1: number, rxIn: number, ryIn: number, rot: number, large: boolean, sweep: boolean, x2: number, y2: number, cubic: (...n: [number, number, number, number, number, number]) => void, line: (x: number, y: number) => void) {
  let rx = Math.abs(rxIn), ry = Math.abs(ryIn);
  if (x1 === x2 && y1 === y2) return;
  if (!rx || !ry) return line(x2, y2);
  const phi = (rot * Math.PI) / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = c * dx + s * dy, yp = -s * dx + c * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const t0 = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  let dt = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - t0;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), h = dt / n, k = (4 / 3) * Math.tan(h / 4);
  const place = (u: number, v: number): XY => [cx + c * rx * u - s * ry * v, cy + s * rx * u + c * ry * v];
  for (let i = 0; i < n; i++) {
    const a = t0 + i * h, b = a + h;
    const [ax, ay] = place(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a));
    const [bx, by] = place(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b));
    const [ex, ey] = i === n - 1 ? [x2, y2] : place(Math.cos(b), Math.sin(b));
    cubic(ax, ay, bx, by, ex, ey);
  }
}

const f = (n: number) => String(+n.toFixed(4));
/** Path data with absolute M, L, C and Z only. */
export const writePath = (subs: Sub[]): string => subs.map((s) => `M${f(s.start[0])} ${f(s.start[1])}${s.segs.map((g) => `${g.length === 1 ? 'L' : 'C'}${g.map(([x, y]) => `${f(x)} ${f(y)}`).join(' ')}`).join('')}${s.closed ? 'Z' : ''}`).join('');

/** A sub-path as points no further than `tolerance` from the true curve. The first point is not repeated at the end of a closed one. */
export function flattenSub(s: Sub, tolerance = 0.02): XY[] {
  const out: XY[] = [s.start];
  let from = s.start;
  for (const g of s.segs) { if (g.length === 1) out.push(g[0]); else curve(from, g[0], g[1], g[2], out, tolerance, 0); from = g[g.length - 1]!; }
  if (s.closed && out.length > 1) { const [a, b] = [out[0]!, out[out.length - 1]!]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3) out.pop(); }
  return out;
}
function curve(p0: XY, p1: XY, p2: XY, p3: XY, out: XY[], tol: number, depth: number): void {
  const dx = p3[0] - p0[0], dy = p3[1] - p0[1], len2 = dx * dx + dy * dy;
  // how far a control point is from the chord itself, so a curve that doubles back is still divided
  const off = (p: XY) => { const t = len2 ? Math.min(1, Math.max(0, ((p[0] - p0[0]) * dx + (p[1] - p0[1]) * dy) / len2)) : 0; return Math.hypot(p[0] - p0[0] - t * dx, p[1] - p0[1] - t * dy); };
  if (depth >= 14 || Math.max(off(p1), off(p2)) <= tol) { out.push(p3); return; }
  const mid = (a: XY, b: XY): XY => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = mid(p0, p1), b = mid(p1, p2), c = mid(p2, p3), d = mid(a, b), e = mid(b, c), m = mid(d, e);
  curve(p0, a, d, m, out, tol, depth + 1);
  curve(m, e, c, p3, out, tol, depth + 1);
}
