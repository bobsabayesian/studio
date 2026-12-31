// Copied from moire/src/ui/controls/math.ts (kept in step by hand).
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where a value sits on a logarithmic scale from `min` to `max`, 0 to 1. */
export function toLogPos(value: number, min: number, max: number): number {
  const v = clamp(value, min, max);
  return Math.log(v / min) / Math.log(max / min);
}

/** The value at a place (0 to 1) on a logarithmic scale from `min` to `max`. */
export function fromLogPos(pos: number, min: number, max: number): number {
  return min * Math.pow(max / min, clamp(pos, 0, 1));
}

/** Round to `decimals` places. */
export const roundTo = (v: number, decimals: number) => { const k = 10 ** decimals; return Math.round(v * k) / k; };

/** A line's direction wrapped into 0 to 180 degrees (a line at 190 degrees is the same line as one at 10). */
export const wrapLine = (deg: number) => ((deg % 180) + 180) % 180;

/** Snap to the nearest multiple of `step`. */
export const snapTo = (v: number, step: number) => Math.round(v / step) * step;

/** The direction, in degrees clockwise on screen from "along the x axis", of a pointer at (x, y) from a centre. Lines are the same both ways, so 0 to 180. */
export const lineAngleFrom = (cx: number, cy: number, x: number, y: number) => wrapLine((Math.atan2(y - cy, x - cx) * 180) / Math.PI);

/** The shortest signed turn from one line direction to another, -90 to 90. */
export function lineDelta(from: number, to: number): number {
  const d = wrapLine(to) - wrapLine(from);
  return d > 90 ? d - 180 : d < -90 ? d + 180 : d;
}
