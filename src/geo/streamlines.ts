// The line tracer from moire/src/hatch/flow.ts, with a length limit and a seed added.
import { mulberry32 } from './random';
import { simplifyXY, type XY } from './simplify';

export interface Box { x0: number; y0: number; w: number; h: number }

export interface FlowParams {
  /** distance between lines where coverage is 1 (a solid fill), mm */
  spacingMm: number;
  /** the ink's coverage (0 to 1) at a page position in mm: sets how far apart lines are */
  coverage: (x: number, y: number) => number;
  /** no lines where coverage is below this */
  minCoverage: number;
  /** direction to draw in at a page position in mm, radians (lines run either way along it) */
  angleAt: (x: number, y: number) => number;
  /** a line stops growing at about this length, mm (none: as long as it can) */
  maxLengthMm?: number;
  /** which starting points are tried first */
  seed?: number;
  /** shortest line worth drawing, mm */
  minLengthMm?: number;
}

/** A line stops when it comes within this fraction of the wanted spacing of another (Jobard and Lefer used 0.5). */
const END_FRACTION = 0.75;

/** The farthest apart lines may be, as a multiple of the solid-fill spacing. */
const MAX_SEPARATION = 16;

/**
 * Evenly spaced streamlines with a spacing that follows tone (Jobard and Lefer's method, with the separation varying
 * by place): lines follow `angleAt`, stay about `spacing / coverage` apart, stop when they come too close to a line
 * already drawn or leave the ink, and new lines start in the gaps beside existing ones. The result is continuous
 * curved lines that are dense where the ink is heavy and sparse where it is light, with no thresholds or dropped rows.
 * Only the part inside `box` is drawn.
 */
export function flowRows(box: Box, p: FlowParams): XY[][] {
  const { spacingMm: pitch, coverage, minCoverage, angleAt } = p;
  if (!(pitch > 0)) return [];
  const reach = (p.maxLengthMm ?? Infinity) / 2; // each way from the start
  const minLength = p.minLengthMm ?? Math.max(1.5, pitch * 4);
  const x1 = box.x0 + box.w, y1 = box.y0 + box.h;
  const cell = pitch;
  const gw = Math.ceil(box.w / cell) + 2, gh = Math.ceil(box.h / cell) + 2;
  const grid: (number[] | undefined)[] = new Array(gw * gh);
  const px: number[] = [], py: number[] = [], pLine: number[] = [], pIdx: number[] = [], dead: number[] = [];

  const inBox = (x: number, y: number) => x >= box.x0 && x <= x1 && y >= box.y0 && y <= y1;
  /** how far apart lines should be here, mm; 0 means no line here */
  const sepAt = (x: number, y: number) => {
    const c = coverage(x, y);
    if (!(c >= minCoverage) || !(c > 0)) return 0;
    return pitch / Math.min(1, Math.max(c, 1 / MAX_SEPARATION));
  };
  const cellOf = (v: number, o: number) => Math.floor((v - o) / cell);
  const insert = (x: number, y: number, line: number, idx: number) => {
    const id = px.length;
    px.push(x); py.push(y); pLine.push(line); pIdx.push(idx); dead.push(0);
    const k = Math.min(gh - 1, Math.max(0, cellOf(y, box.y0))) * gw + Math.min(gw - 1, Math.max(0, cellOf(x, box.x0)));
    (grid[k] ??= []).push(id);
  };
  /** is a line (not just this one's recent points) within d of (x, y)? */
  const tooClose = (x: number, y: number, d: number, line: number, idx: number, skip: number) => {
    const r = Math.ceil(d / cell);
    const cx = cellOf(x, box.x0), cy = cellOf(y, box.y0);
    const d2 = d * d;
    for (let j = Math.max(0, cy - r); j <= Math.min(gh - 1, cy + r); j++) {
      for (let i = Math.max(0, cx - r); i <= Math.min(gw - 1, cx + r); i++) {
        const ids = grid[j * gw + i];
        if (!ids) continue;
        for (const id of ids) {
          if (dead[id]) continue;
          if (pLine[id] === line && Math.abs(idx - pIdx[id]!) < skip) continue;
          const dx = px[id]! - x, dy = py[id]! - y;
          if (dx * dx + dy * dy < d2) return true;
        }
      }
    }
    return false;
  };

  let lineCount = 0;
  const lines: XY[][] = [];
  const queueX: number[] = [], queueY: number[] = [];

  /** follow the field from a point in one direction (sign +1 or -1), adding points as it goes; returns the points in order */
  const trace = (x0: number, y0: number, sign: 1 | -1, line: number, firstIdx: number): XY[] => {
    const pts: XY[] = [];
    let x = x0, y = y0, idx = firstIdx;
    let dirX = 0, dirY = 0, gone = 0;
    const unit = (a: number): XY => [Math.cos(a) * sign, Math.sin(a) * sign];
    [dirX, dirY] = unit(angleAt(x, y));
    for (let n = 0; n < 200000; n++) {
      const sep = sepAt(x, y);
      if (sep === 0) break;
      const h = Math.min(1, Math.max(0.3, sep * 0.8));
      // midpoint step; the direction never flips (the field only knows a line, not which way along it)
      const align = (a: number, rx: number, ry: number): XY => { const [ux, uy] = [Math.cos(a), Math.sin(a)]; return ux * rx + uy * ry >= 0 ? [ux, uy] : [-ux, -uy]; };
      const [d1x, d1y] = align(angleAt(x, y), dirX, dirY);
      const [d2x, d2y] = align(angleAt(x + (d1x * h) / 2, y + (d1y * h) / 2), d1x, d1y);
      const nx = x + d2x * h, ny = y + d2y * h;
      if (!inBox(nx, ny)) break;
      const s = sepAt(nx, ny);
      if (s === 0) break;
      // a line ends when it gets closer than this to one already drawn: that is what thins lines out where less ink is wanted
      if (tooClose(nx, ny, END_FRACTION * s, line, idx, Math.ceil((3 * s) / h) + 3)) break;
      // points along the step close enough together that nothing can slip between them
      const sub = Math.max(1, Math.ceil(h / (0.5 * pitch)));
      for (let k = 1; k <= sub; k++) {
        const t = k / sub;
        const qx = x + (nx - x) * t, qy = y + (ny - y) * t;
        idx += sign;
        insert(qx, qy, line, idx);
        pts.push([qx, qy]);
      }
      gone += h;
      if (gone >= reach) break;
      x = nx; y = ny; dirX = d2x; dirY = d2y;
    }
    return pts;
  };

  const tryLine = (sx: number, sy: number): boolean => {
    const s = sepAt(sx, sy);
    if (s === 0 || !inBox(sx, sy)) return false;
    const line = lineCount;
    if (tooClose(sx, sy, s, -1, 0, 0)) return false;
    insert(sx, sy, line, 0);
    const first = px.length - 1;
    const fwd = trace(sx, sy, 1, line, 0);
    const bwd = trace(sx, sy, -1, line, 0);
    const pts: XY[] = [...bwd.reverse(), [sx, sy], ...fwd];
    let length = 0;
    for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    if (length < minLength) {
      for (let id = first; id < px.length; id++) dead[id] = 1; // too short to keep: free its space
      return false;
    }
    lineCount++;
    lines.push(simplifyXY(pts, 0.02));
    // new lines can start one separation to either side of this one
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]!, [bx, by] = pts[i]!;
      acc += Math.hypot(bx - ax, by - ay);
      const sepHere = sepAt(bx, by);
      if (sepHere > 0 && acc >= sepHere) {
        acc = 0;
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const nx = -(by - ay) / len, ny = (bx - ax) / len;
        queueX.push(bx + nx * sepHere, bx - nx * sepHere); queueY.push(by + ny * sepHere, by - ny * sepHere);
      }
    }
    return true;
  };

  // starting points over the whole picture, in a fixed random order, for ink the lines from earlier starts never reach
  const rand = mulberry32(p.seed ?? 12345);
  const lattice = Math.max(pitch * 5, 1);
  const seeds: XY[] = [];
  for (let y = box.y0 + lattice / 2; y < y1; y += lattice) for (let x = box.x0 + lattice / 2; x < x1; x += lattice) seeds.push([x + (rand() - 0.5) * lattice * 0.5, y + (rand() - 0.5) * lattice * 0.5]);
  for (let i = seeds.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [seeds[i], seeds[j]] = [seeds[j]!, seeds[i]!]; }

  let head = 0;
  for (const [sx, sy] of seeds) {
    if (!tryLine(sx, sy)) continue;
    while (head < queueX.length) { tryLine(queueX[head]!, queueY[head]!); head++; }
    queueX.length = 0; queueY.length = 0; head = 0;
  }
  return lines;
}
