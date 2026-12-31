import { useId, type ReactNode } from 'react';
import type { Pen } from '../doc/types';
import type { NumberParam, Param } from '../tools/contract';
import { AngleDial } from './controls/AngleDial';
import { ScrubInput } from './controls/ScrubInput';
import { seal, useDoc, useStudio } from './store';

const INCH = 25.4;
/** A length as shown in the chosen unit, and read back; "2 in" and "50 mm" are understood in either. */
export function readLength(text: string, units: 'mm' | 'in'): number | null {
  const m = /^\s*([-+]?(?:\d+[.,]?\d*|[.,]\d+))\s*(mm|cm|in|")?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]!.replace(',', '.')), u = (m[2] ?? units).toLowerCase();
  return n * (u === 'mm' ? 1 : u === 'cm' ? 10 : INCH);
}
const showLength = (mm: number, units: 'mm' | 'in') => String(units === 'in' ? +(mm / INCH).toFixed(3) : +mm.toFixed(2));

export function Row({ label, hint, children, id }: { label: string; hint?: string | undefined; children: ReactNode; id?: string }) {
  return <div className="row"><label className="row-label" htmlFor={id} title={hint}>{label}</label><div className="row-value">{children}</div>{hint && <p className="hint">{hint}</p>}</div>;
}

const decimalsOf = (step: number) => Math.max(0, (String(step).split('.')[1] ?? '').length);

export function NumberField({ p, value, onChange }: { p: Pick<NumberParam, 'label' | 'min' | 'max' | 'step' | 'unit' | 'hint'>; value: number; onChange: (v: number) => void }) {
  const units = useStudio((s) => s.units), length = p.unit === 'mm';
  // a wide range gets a slider with more room for its small values
  const curved = p.min >= 0 && p.max - p.min > 60 * Math.max(p.min, p.step * 10), k = curved ? 3 : 1, span = p.max - p.min;
  const snap = (v: number) => +(Math.round(v / p.step) * p.step).toFixed(decimalsOf(p.step));
  const place = Math.round(1000 * Math.max(0, (value - p.min) / span) ** (1 / k));
  return (
    <div className="row num">
      <span className="row-label" title={p.hint}>{p.label}</span>
      <div className="row-value">
        {p.unit === '°' && Math.abs(p.max) <= 360 && p.min < 0 && <AngleDial label={`${p.label} dial`} full size={24} value={value} onChange={(v) => onChange(Math.max(p.min, Math.min(p.max, p.min < 0 && v > 180 ? v - 360 : v)))} />}
        <ScrubInput label={p.label} value={value} min={p.min} max={p.max} step={p.step} decimals={length ? 3 : decimalsOf(p.step)} onChange={onChange}
          {...(p.unit ? { suffix: length ? units : p.unit } : {})} {...(length ? { format: (v: number) => showLength(v, units), parse: (t: string) => readLength(t, units) } : {})} />
      </div>
      <input type="range" min={0} max={1000} value={place} aria-label={`${p.label} slider`} tabIndex={-1} style={{ '--at': `${place / 10}%` } as React.CSSProperties}
        onChange={(e) => onChange(Math.min(p.max, Math.max(p.min, snap(p.min + span * (Number(e.target.value) / 1000) ** k))))} onPointerUp={seal} />
      {p.hint && <p className="hint">{p.hint}</p>}
    </div>
  );
}

export function PenSelect({ value, onChange, label, none, id }: { value: string; onChange: (id: string) => void; label: string; none?: string; id?: string }) {
  const pens = useDoc().pens, pen = pens.find((p: Pen) => p.id === value);
  return (
    <span className="pen-select"><i className="swatch" style={{ background: pen?.color ?? 'transparent' }} />
      <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {none !== undefined && <option value="">{none}</option>}
        {pens.map((p, i) => <option key={p.id} value={p.id}>{i + 1}: {p.name}</option>)}
      </select>
    </span>
  );
}

export function ParamField({ p, value, onChange }: { p: Param; value: unknown; onChange: (v: unknown) => void }) {
  const id = useId();
  switch (p.type) {
    case 'number': return <NumberField p={p} value={value as number} onChange={onChange} />;
    case 'choice': return <Row label={p.label} hint={p.hint} id={id}><select id={id} value={value as string} onChange={(e) => onChange(e.target.value)}>{p.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Row>;
    case 'toggle': return <label className="check" title={p.hint}><input type="checkbox" checked={value as boolean} onChange={(e) => onChange(e.target.checked)} />{p.label}{p.hint && <span className="hint">{p.hint}</span>}</label>;
    case 'pen': return <Row label={p.label} hint={p.hint} id={id}><PenSelect id={id} label={p.label} value={value as string} onChange={onChange} /></Row>;
    case 'point': { const v = value as [number, number]; return <PairField label={p.label} value={v} onChange={onChange} />; }
  }
}
export function PairField({ label, value: [x, y], onChange }: { label: string; value: readonly [number, number]; onChange: (v: [number, number]) => void }) {
  const units = useStudio((s) => s.units), more = { min: -5000, max: 5000, step: 1, decimals: 3, suffix: units, format: (v: number) => showLength(v, units), parse: (t: string) => readLength(t, units) };
  return (
    <div className="row pair"><span className="row-label" title="Measured from the middle of the page. You can also drag it on the drawing.">{label}</span>
      <div className="row-value"><ScrubInput label={`${label}, across`} value={x} onChange={(v) => onChange([v, y])} {...more} /><ScrubInput label={`${label}, down`} value={y} onChange={(v) => onChange([x, v])} {...more} /></div>
    </div>
  );
}
