// Copied from moire/src/ui/controls/ScrubInput.tsx (kept in step by hand).
import { useRef, useState } from 'react';
import { clamp, roundTo } from './math';

export interface ScrubInputProps {
  /** the value, in whatever unit the caller keeps it (the field shows `format(value)`) */
  value: number;
  onChange: (v: number) => void;
  /** names it for screen readers (there is no visible label of its own) */
  label: string;
  min?: number;
  max?: number;
  /** how much one step is: an arrow key, or `pxPerStep` pixels of dragging */
  step?: number;
  /** digits kept after the point */
  decimals?: number;
  /** how many pixels of sideways drag make one step */
  pxPerStep?: number;
  /** a short unit shown after the number ("mm", "%", "°") */
  suffix?: string;
  /** how the value is written in the field, and read back from it (null: not a number) */
  format?: (v: number) => string;
  parse?: (text: string) => number | null;
  name?: string;
}

/**
 * A number you can type into, step with the arrow keys (Shift for ten steps, Alt for a tenth), or drag sideways
 * across to scrub. Dragging uses pointer capture, so it keeps working when the pointer leaves the field.
 */
export function ScrubInput({ value, onChange, label, min = -Infinity, max = Infinity, step = 1, decimals = 2, pxPerStep = 6, suffix, format, parse, name }: ScrubInputProps) {
  const show = (v: number) => (format ? format(v) : String(roundTo(v, decimals)));
  // what has been typed since the field was last in step with the value (null: show the value itself)
  const [typed, setTyped] = useState<string | null>(null);
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null);

  const commit = (v: number) => onChange(roundTo(clamp(v, min, max), decimals));
  const finishTyping = () => {
    const t = typed;
    setTyped(null);
    if (t === null) return;
    const v = parse ? parse(t) : Number(t.replace(',', '.'));
    if (v !== null && Number.isFinite(v)) commit(v);
  };

  return (
    <span className="scrub">
      <input
        name={name} type="text" inputMode="decimal" autoComplete="off" spellCheck={false}
        role="spinbutton" aria-label={label} aria-valuenow={value} aria-valuemin={Number.isFinite(min) ? min : undefined} aria-valuemax={Number.isFinite(max) ? max : undefined} aria-valuetext={`${show(value)}${suffix ? ` ${suffix}` : ''}`}
        value={typed ?? show(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={finishTyping}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); return; }
          if (e.key === 'Escape') { setTyped(null); (e.target as HTMLInputElement).blur(); return; }
          const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
          if (!dir) return;
          e.preventDefault();
          commit(value + dir * step * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1));
        }}
      />
      {suffix && <span className="scrub-suffix" aria-hidden="true">{suffix}</span>}
      {/* the grip: drag it sideways to change the number */}
      <span
        className="scrub-grip" aria-hidden="true" title="Drag sideways to change"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, start: value, moved: false }; }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !(e.buttons & 1)) return;
          d.moved = true;
          const k = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
          commit(d.start + Math.round((e.clientX - d.x) / pxPerStep) * step * k);
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      >⇔</span>
    </span>
  );
}
