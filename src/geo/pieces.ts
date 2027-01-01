/** Cutting drawings up so that nothing is lost: every bit of line goes to exactly one piece, and the pieces fit back together. */
import { assertSize, drawn, lengthOf, walkLine, type Path, type XY } from './paths';

export interface Cutter {
  /** where a step from a to b crosses a cut, as shares of the step (0 to 1, in any order) */
  crossings(a: XY, b: XY): number[];
  /** which piece a place belongs to, or null too near a cut to say */
  piece(p: XY): number | null;
}

/** The drawing's lines sorted into pieces. A closed line that is not cut stays as it is. */
export function cutUp(paths: Path[], c: Cutter): Map<number, Path[]> {
  const out = new Map<number, Path[]>();
  const put = (k: number, p: Path) => { const at = out.get(k); if (at) at.push(p); else out.set(k, [p]); };
  for (const path of paths) {
    // the stretches between one crossing and the next: all of a stretch is on one side
    const line = drawn(path), stretches: XY[][] = [], runs: { k: number; pts: XY[] }[] = [];
    let open: XY[] | null = null;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, ts = c.crossings(a, b).filter((t) => t > -1e-9 && t < 1 + 1e-9);
      if (ts.some((t) => t <= 1e-9)) open = null;
      const stops = [0, ...ts.filter((t) => t > 1e-9 && t < 1 - 1e-9).sort((x, y) => x - y), 1];
      const at = (t: number): XY => (t === 0 ? a : t === 1 ? b : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      for (let k = 1; k < stops.length; k++) {
        const s = stops[k - 1]!, e = stops[k]!;
        if (e - s < 1e-9) continue;
        if (!open || k > 1) { open = [at(s)]; stretches.push(open); }
        open.push(at(e));
      }
      if (ts.some((t) => t >= 1 - 1e-9)) open = null;
    }
    for (const pts of stretches) {
      // asked at its longest step first: a short one beside a cut may be too near it to tell
      const steps = pts.slice(1).map((q, i) => ({ m: [(q[0] + pts[i]![0]) / 2, (q[1] + pts[i]![1]) / 2] as XY, l: Math.hypot(q[0] - pts[i]![0], q[1] - pts[i]![1]) })).sort((x, y) => y.l - x.l), cur = runs[runs.length - 1];
      let k: number | null = null;
      for (const { m } of steps) if ((k = c.piece(m)) !== null) break;
      k ??= cur?.k ?? 0;
      if (cur?.k === k) { for (let i = 1; i < pts.length; i++) cur.pts.push(pts[i]!); } else runs.push({ k, pts });
    }
    if (runs.length === 1) { put(runs[0]!.k, path); continue; }
    // the start of a closed line is not a cut
    if (path.closed && runs.length > 1 && runs[0]!.k === runs[runs.length - 1]!.k) { const last = runs.pop()!; runs[0]!.pts = [...last.pts, ...runs[0]!.pts.slice(1)]; }
    for (const r of runs) put(r.k, { pts: r.pts, closed: false, pen: path.pen });
  }
  return out;
}

/** Where a step crosses the stretches of a line. */
export function crossLine(a: XY, b: XY, cut: XY[]): number[] {
  const out: number[] = [], dx = b[0] - a[0], dy = b[1] - a[1], x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  for (let i = 1; i < cut.length; i++) {
    const p = cut[i - 1]!, q = cut[i]!;
    if (Math.max(p[0], q[0]) < x0 || Math.min(p[0], q[0]) > x1 || Math.max(p[1], q[1]) < y0 || Math.min(p[1], q[1]) > y1) continue;
    const ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) { out.push(0, 1); continue; } // running along the cut: look again which side it is on
    const u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / den;
    if (u >= -1e-9 && u <= 1 + 1e-9) out.push(((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / den);
  }
  return out;
}
/** Where a step crosses a circle. */
export function crossCircle(a: XY, b: XY, [cx, cy]: XY, r: number): number[] {
  const dx = b[0] - a[0], dy = b[1] - a[1], fx = a[0] - cx, fy = a[1] - cy, A = dx * dx + dy * dy, B = fx * dx + fy * dy, D = B * B - A * (fx * fx + fy * fy - r * r);
  return A < 1e-18 || D <= 0 ? [] : [(-B - Math.sqrt(D)) / A, (-B + Math.sqrt(D)) / A];
}

/** The stretches of the lines where `keep` is true. It is asked every `step` mm, and the ends are then found exactly. */
export function keepWhere(paths: Path[], keep: (p: XY, path: number) => boolean, step: number): Path[] {
  const out: Path[] = [];
  paths.forEach((path, k) => {
    const line = drawn(path), total = lengthOf(line);
    if (!(total > 0)) return;
    assertSize(total / step);
    // the line's own corners are kept: looked at in between, never moved
    const marks: { p: XY; on: boolean; corner: boolean }[] = [];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let j = i === 1 ? 0 : 1; j <= n; j++) { const p: XY = j === 0 ? a : j === n ? b : [a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]; marks.push({ p, on: keep(p, k), corner: j === 0 || j === n }); }
    }
    if (marks.every((m) => m.on)) { out.push(path); return; }
    const edge = (a: XY, b: XY, on: boolean): XY => { let s = a, e = b; for (let i = 0; i < 12; i++) { const m: XY = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2]; if (keep(m, k) === on) s = m; else e = m; } return s; };
    const runs: XY[][] = [];
    let cur: XY[] | null = null;
    marks.forEach((m, i) => {
      const was = marks[i - 1];
      if (m.on) {
        if (!cur) { cur = was ? [edge(m.p, was.p, true)] : []; runs.push(cur); }
        if (m.corner) cur.push(m.p);
      } else if (cur) { cur.push(edge(was!.p, m.p, true)); cur = null; }
    });
    if (path.closed && runs.length > 1 && marks[0]!.on && marks[marks.length - 1]!.on) { const last = runs.pop()!; runs[0] = [...last, ...runs[0]!.slice(1)]; }
    for (const pts of runs) if (pts.length > 1 && lengthOf(pts) > 1e-6) out.push({ pts, closed: false, pen: path.pen });
  });
  return out;
}

/** A smooth line through all the points (centripetal Catmull-Rom), or the points themselves when there are two. */
export function throughPoints(p: XY[], closed = false, tolerance = 0.3): XY[] {
  if (p.length < 3) return p;
  const n = p.length, at = (i: number): XY => (closed ? p[(i + n) % n]! : i < 0 ? [2 * p[0]![0] - p[1]![0], 2 * p[0]![1] - p[1]![1]] : i >= n ? [2 * p[n - 1]![0] - p[n - 2]![0], 2 * p[n - 1]![1] - p[n - 2]![1]] : p[i]!);
  const out: XY[] = [p[0]!];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], gap = (q: XY, r: XY) => Math.max(1e-4, Math.sqrt(Math.hypot(q[0] - r[0], q[1] - r[1])));
    const t1 = gap(a, b), t2 = t1 + gap(b, c), t3 = t2 + gap(c, d), steps = Math.min(200, Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / (tolerance * 4))));
    for (let k = 1; k <= steps; k++) {
      const t = t1 + ((t2 - t1) * k) / steps, mix = (q: XY, r: XY, s: number, e: number): XY => [(q[0] * (e - t) + r[0] * (t - s)) / (e - s), (q[1] * (e - t) + r[1] * (t - s)) / (e - s)];
      const A = mix(a, b, 0, t1), B = mix(b, c, t1, t2), D = mix(c, d, t2, t3);
      out.push(k === steps ? c : mix(mix(A, B, 0, t2), mix(B, D, t1, t3), t1, t2));
    }
  }
  return closed ? out.slice(0, -1) : out;
}

/** `n` points at even distances along a line; a closed one does not repeat its first. */
export function resample(p: Path, n: number): XY[] {
  const line = drawn(p), total = lengthOf(line), gaps = p.closed ? n : n - 1;
  if (!(total > 0)) return Array.from({ length: n }, () => line[0]!);
  const w = walkLine(line, (total / gaps) * (1 + 1e-9)).map((s) => s.p);
  return p.closed ? w.slice(0, n) : w;
}
