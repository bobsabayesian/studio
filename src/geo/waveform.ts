// Copied from moire/src/hatch/waveform.ts (kept in step by hand).
/** How a wave swings across its row: a smooth sine, a triangle, a sawtooth (a slow ramp and a sharp drop), a square wave, or a row of arches from a superformula. */
export type WaveForm = 'sine' | 'triangle' | 'saw' | 'square' | 'super';
export const WAVE_FORMS: WaveForm[] = ['sine', 'triangle', 'saw', 'square', 'super'];

// the superformula r(phi) = (|cos(m phi/4)|^n2 + |sin(m phi/4)|^n3)^(-1/n1) with m = 1, n1 = n2 = n3 = 1, run over one wavelength (phi from 0 to 2 pi): a scalloped row of arches meeting in points, scaled to run from -1 to 1
const SUPER = (() => {
  const r = (t: number) => { const a = (2 * Math.PI * t) / 4; return Math.pow(Math.pow(Math.abs(Math.cos(a)), 1) + Math.pow(Math.abs(Math.sin(a)), 1), -1 / 1); };
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 5000; i++) { const v = r(i / 5000); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return (t: number) => (hi > lo ? Math.max(-1, Math.min(1, ((r(t) - lo) / (hi - lo)) * 2 - 1)) : 0);
})();

/** The swing, from -1 to 1, of a wave form at `turns` whole wavelengths along the row (sine is 0 at 0 and rises). */
export function waveValue(form: WaveForm | undefined, turns: number): number {
  const f = turns - Math.floor(turns);
  switch (form) {
    case 'triangle': return 1 - 4 * Math.abs(((f + 0.25) % 1) - 0.5);
    case 'saw': return 2 * f - 1;
    case 'square': return Math.max(-1, Math.min(1, 3 * Math.sin(2 * Math.PI * turns)));
    case 'super': return SUPER(f);
    default: return Math.sin(2 * Math.PI * turns);
  }
}
