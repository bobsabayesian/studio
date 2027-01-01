import { useStudio, type Units } from './store';
import type { View } from './view';

export const RULER = 20;
/** Marks for a ruler: `far` units between numbers, divided into `parts`, with at least 50 pixels between numbers. */
export function ticks(zoom: number, units: Units): { mm: number; far: number; parts: number } {
  const mm = units === 'in' ? 25.4 : 1;
  const steps: [number, number][] = units === 'in' ? [[0.125, 2], [0.25, 4], [0.5, 4], [1, 8], [2, 4], [6, 6], [12, 4], [24, 4]] : [[0.5, 5], [1, 10], [2, 4], [5, 5], [10, 10], [20, 4], [50, 5], [100, 10], [200, 4], [500, 5]];
  const [far, parts] = steps.find(([s]) => s * mm * zoom >= 50) ?? steps[steps.length - 1]!;
  return { mm, far, parts };
}
/** The grid under the drawing and, along two edges, rulers measured from the page's corner. They belong to the editor and are never exported. */
export function Grid({ view: v, W, H }: { view: View; W: number; H: number }) {
  const { grid, gridMm } = useStudio((s) => s.snaps), tool = useStudio((s) => s.tool);
  if (!grid || tool === 'hand') return null;
  // lines closer than this would be a grey wash
  const every = [1, 2, 5, 10, 20, 50, 100].find((k) => k * gridMm * v.zoom >= 7) ?? 100, step = gridMm * every, d: string[] = [];
  for (let i = 1; i * step < W; i++) d.push(`M${v.x + i * step * v.zoom} ${v.y}v${H * v.zoom}`);
  for (let i = 1; i * step < H; i++) d.push(`M${v.x} ${v.y + i * step * v.zoom}h${W * v.zoom}`);
  return <path className="grid" d={d.join('')} />;
}
export function Rulers({ view: v, size, W, H }: { view: View; size: { w: number; h: number }; W: number; H: number }) {
  const units = useStudio((s) => s.units), on = useStudio((s) => s.snaps.rulers && s.tool !== 'hand'), hover = useStudio((s) => s.hover);
  if (!on || !size.w) return null;
  const { mm, far, parts } = ticks(v.zoom, units), px = far * mm * v.zoom, name = (k: number) => String(+(k * far).toFixed(3));
  const marks = (from: number, long: number, across: boolean) => {
    const out: React.ReactNode[] = [], d: string[] = [];
    for (let k = Math.floor((RULER - from) / px); from + k * px < long; k++) {
      const p = from + k * px;
      for (let j = 0; j < parts; j++) { const q = p + (j * px) / parts, l = j === 0 ? RULER : j * 2 === parts ? 8 : 5; if (q >= RULER) d.push(across ? `M${q.toFixed(1)} ${RULER}v${-l}` : `M${RULER} ${q.toFixed(1)}h${-l}`); }
      if (p >= RULER - 2) out.push(across ? <text key={k} x={p + 3} y="9">{name(k)}</text> : <text key={k} transform={`translate(9 ${p + 3}) rotate(-90)`} textAnchor="end">{name(k)}</text>);
    }
    return <>{out}<path d={d.join('')} /></>;
  };
  return (
    <svg className="rulers" width={size.w} height={size.h} aria-hidden="true">
      <rect width={size.w} height={RULER} /><rect width={RULER} height={size.h} />
      <rect className="span" x={Math.max(RULER, v.x)} y={RULER - 2} width={Math.max(0, v.x + W * v.zoom - Math.max(RULER, v.x))} height="2" /><rect className="span" y={Math.max(RULER, v.y)} x={RULER - 2} height={Math.max(0, v.y + H * v.zoom - Math.max(RULER, v.y))} width="2" />
      {marks(v.x, size.w, true)}{marks(v.y, size.h, false)}
      {hover && <path className="here" d={`M${v.x + hover[0] * v.zoom} 0v${RULER}M0 ${v.y + hover[1] * v.zoom}h${RULER}`} />}
      <rect className="corner" width={RULER} height={RULER} />
    </svg>
  );
}
