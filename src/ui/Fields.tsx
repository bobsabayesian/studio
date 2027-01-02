import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { findLayer, layersBefore } from '../doc/tree';
import type { Pen } from '../doc/types';
import { contextFor } from '../engine/evaluate';
import { cleanValues, type ImageParam, type ImageRef, type LayerParam, type Link, type LinksParam, type Mark, type MarksParam, type NumberParam, type Param, type PointsParam, type TextParam } from '../tools/contract';
import { toolById } from '../tools/registry';
import { readTable } from '../tools/table';
import { AngleDial } from './controls/AngleDial';
import { ScrubInput } from './controls/ScrubInput';
import { readPicture, showPicture } from './picture';
import { removePoint, say, seal, setAdding, useDoc, usePage, usePicture, useStudio } from './store';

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

/** A layer lower in the stack. */
function LayerField({ p, value, onChange, layer }: { p: LayerParam; value: string; onChange: (v: string) => void; layer: string }) {
  const id = useId(), page = usePage(), below = layersBefore(page.layers, layer).reverse(), chosen = value ? findLayer(page.layers, value) : undefined;
  return (
    <Row label={p.label} hint={below.length ? p.hint : 'Put a layer below this one to use it here.'} id={id}>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{p.none}</option>
        {value && !below.some((l) => l.id === value) && <option value={value}>{chosen ? `${chosen.name} (not below)` : 'A layer that is gone'}</option>}
        {below.map((l) => <option key={l.id} value={l.id}>{l.name}{l.hidden ? ' (hidden)' : ''}</option>)}
      </select>
    </Row>
  );
}
/** Words, several lines of them, or a table that can also come from a file. */
function TextField({ p, value, onChange }: { p: TextParam; value: string; onChange: (v: string) => void }) {
  const id = useId(), file = useRef<HTMLInputElement>(null);
  if (!p.lines && !p.table) return <Row label={p.label} hint={p.hint} id={id}><input id={id} type="text" value={value} maxLength={p.max} onChange={(e) => onChange(e.target.value)} onBlur={seal} /></Row>;
  const read = async (f: File) => {
    if (f.size > p.max * 4) { say('This file is too large. Use a shorter table.', 'error'); return; }
    const t = await f.text();
    if (t.includes('\0')) { say('This is not a text file. Save the sheet as CSV first.', 'error'); return; }
    if (t.length > p.max) { say('This table is too long. Use a shorter one.', 'error'); return; }
    onChange(t); seal();
  };
  const rows = p.table ? readTable(value).rows.length : 0;
  return (
    <div className="row words"><label className="row-label" htmlFor={id} title={p.hint}>{p.label}</label>
      <div className="row-value">{p.table && <><output>{rows} {rows === 1 ? 'row' : 'rows'}</output><button onClick={() => file.current!.click()}>Open CSV…</button></>}</div>
      <textarea id={id} value={value} rows={p.table ? 7 : 4} maxLength={p.max} spellCheck={false} wrap={p.table ? 'off' : 'soft'} onChange={(e) => onChange(e.target.value)} onBlur={seal} />
      {p.hint && <p className="hint">{p.hint}</p>}
      {p.table && <input ref={file} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden aria-label="CSV file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />}
    </div>
  );
}
function PointsField({ p, name, value, onChange, layer }: { p: PointsParam; name: string; value: [number, number][]; onChange: (v: unknown) => void; layer: string }) {
  const adding = useStudio((s) => s.adding?.layer === layer && s.adding.name === name), spot = useStudio((s) => (s.spot?.layer === layer && s.spot.name === name ? s.spot.index : null));
  const page = usePage(), pens = useDoc().pens, take = () => { const l = findLayer(page.layers, layer), t = l && 'tool' in l ? toolById(l.tool) : undefined; if (!t || !l || !('params' in l)) return; onChange(p.from!(cleanValues(t.params, l.params, pens), contextFor(page, l.seed))); seal(); };
  const moved = p.rest ? value.filter(([x, y]) => x || y).length : 0;
  return (
    <div className="row points"><span className="row-label" title={p.hint}>{p.label}</span>
      <div className="row-value"><output>{p.rest ? `${moved} moved` : p.from && !value.length ? 'automatic' : `${value.length} ${value.length === 1 ? 'point' : 'points'}`}</output></div>
      <div className="buttons">
        {p.from && !value.length && <button onClick={take}>Move by hand</button>}
        {!p.rest && (!p.from || value.length > 0) && <button aria-pressed={adding} onClick={() => setAdding(adding ? null : { layer, name })}>{adding ? 'Done adding' : 'Add points'}</button>}
        {!p.rest && (!p.from || value.length > 0) && <button disabled={spot === null || value.length <= p.min} onClick={removePoint} title="Remove the point last touched (Delete)">Remove point</button>}
        <button disabled={p.rest ? !moved : JSON.stringify(value) === JSON.stringify(p.default)} onClick={() => { onChange(p.default); useStudio.setState({ spot: null }); }}>Reset</button>
      </div>
      <p className="hint">{adding ? 'Click on the drawing.' : p.hint ?? 'Drag the handles on the drawing.'}</p>
    </div>
  );
}
/** Cells of the drawing set by clicking them. */
function MarksField({ p, name, value, onChange, layer }: { p: MarksParam; name: string; value: Mark[]; onChange: (v: unknown) => void; layer: string }) {
  const adding = useStudio((s) => s.adding?.layer === layer && s.adding.name === name);
  return (
    <div className="row points"><span className="row-label" title={p.hint}>{p.label}</span>
      <div className="row-value"><output>{value.length || 'none'}</output></div>
      <div className="buttons"><button aria-pressed={adding} onClick={() => setAdding(adding ? null : { layer, name })}>{adding ? 'Done' : 'Turn tiles'}</button><button disabled={!value.length} onClick={() => onChange([])}>Let all go</button></div>
      <p className="hint">{adding ? 'Click a tile to turn it and keep it.' : p.hint}</p>
    </div>
  );
}
/** A tile whose marks are joined by dragging from one to another. */
function LinksField({ p, value, all, onChange, layer }: { p: LinksParam; value: Link[]; all: Record<string, unknown>; onChange: (v: unknown) => void; layer: string }) {
  const page = usePage(), svg = useRef<SVGSVGElement>(null), [from, setFrom] = useState<number | null>(null), [at, setAt] = useState<[number, number] | null>(null);
  const face = p.face(all), n = face.ports.length, l = findLayer(page.layers, layer), own = value.filter(([a, b]) => a < n && b < n), auto = !own.length, list = auto ? p.start(all, contextFor(page, l && 'seed' in l ? l.seed : 1)) : own, loose = face.ports.filter((_, i) => !list.some((q) => q.includes(i))).length;
  const xs = face.corners.map((c) => c[0]), ys = face.corners.map((c) => c[1]), x0 = Math.min(...xs) - 0.12, y0 = Math.min(...ys) - 0.12, w = Math.max(...xs) + 0.12 - x0, h = Math.max(...ys) + 0.12 - y0;
  const place = (e: React.PointerEvent): [number, number] => { const r = svg.current!.getBoundingClientRect(), k = Math.min(r.width / w, r.height / h); return [x0 + (e.clientX - r.left - (r.width - w * k) / 2) / k, y0 + (e.clientY - r.top - (r.height - h * k) / 2) / k]; };
  const nearest = ([x, y]: [number, number], reach: number) => { let best = -1, least = reach; face.ports.forEach((q, i) => { const d = Math.hypot(q[0] - x, q[1] - y); if (d < least) { least = d; best = i; } }); return best; };
  const set = (v: Link[]) => { onChange(v); seal(); }, reach = (w * 22) / 200;
  const end = (to: number) => { if (from !== null && to >= 0 && to !== from) { if (!list.some((q) => q.includes(from) && q.includes(to))) set([...list, [from, to]]); setFrom(null); setAt(null); return true; } return false; };
  return (
    <div className="row links"><span className="row-label" title={p.hint}>{p.label}</span>
      <div className="row-value"><output>{auto ? 'automatic' : `${own.length} ${own.length === 1 ? 'line' : 'lines'}`}</output></div>
      <svg ref={svg} viewBox={`${x0} ${y0} ${w} ${h}`} role="group" aria-label={`${p.label}: a tile with ${n} marks`}
        onPointerDown={(e) => { const q = place(e), i = nearest(q, reach); if (i < 0) { setFrom(null); setAt(null); return; } e.currentTarget.setPointerCapture(e.pointerId); if (!end(i)) { setFrom(from === i ? null : i); setAt(q); } }}
        onPointerMove={(e) => { if (from !== null) setAt(place(e)); }} onPointerUp={(e) => { if (from !== null) { const i = nearest(place(e), reach); if (i !== from) { if (!end(i)) { setFrom(null); setAt(null); } } } }}>
        <polygon points={face.corners.map((c) => c.join()).join(' ')} />
        {list.map((q, i) => { const d = face.draw([q]).map((s) => `M${s.map((v) => v.map((k) => k.toFixed(4)).join(' ')).join('L')}`).join(''); return <g key={q.join()} className="link" role="button" tabIndex={0} aria-label={`Take away the line from mark ${q[0] + 1} to ${q[1] + 1}`} onClick={() => set(list.filter((_, j) => j !== i))} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set(list.filter((_, j) => j !== i)); } }}><path className="reach" d={d} /><path d={d} /></g>; })}
        {from !== null && at && <line x1={face.ports[from]![0]} y1={face.ports[from]![1]} x2={at[0]} y2={at[1]} />}
        {face.ports.map((q, i) => <circle key={i} className={i === from ? 'on' : ''} cx={q[0]} cy={q[1]} r={w * 0.022} />)}
      </svg>
      <div className="buttons"><button onClick={() => set(p.start(all, contextFor(page, 1 + Math.floor(Math.random() * 99_999))))}>Another design</button><button disabled={auto} onClick={() => set([])}>Automatic</button></div>
      <p className="hint">{loose ? `${loose} ${loose === 1 ? 'mark is' : 'marks are'} not joined, so lines will stop there.` : p.hint}</p>
    </div>
  );
}
function PictureField({ p, name, value, onChange, layer }: { p: ImageParam; name: string; value: ImageRef; onChange: (v: unknown) => void; layer: string }) {
  const file = useRef<HTMLInputElement>(null), canvas = useRef<HTMLCanvasElement>(null), art = useStudio((s) => (value ? s.arts[value.artId] : undefined));
  useEffect(() => { if (canvas.current && art?.picture) showPicture(canvas.current, art.picture); }, [art]);
  const pick = async (f: File) => { try { await usePicture(layer, name, await readPicture(f)); } catch (e) { say(e instanceof Error ? e.message : 'The picture could not be read.', 'error'); } };
  return (
    <div className="row picture"><span className="row-label" title={p.hint}>{p.label}</span>
      <div className="row-value">{art?.picture ? <canvas ref={canvas} aria-label="The chosen picture" role="img" /> : <output>{value ? 'Missing' : p.none}</output>}</div>
      <div className="buttons"><button onClick={() => file.current!.click()}>{value ? 'Change…' : 'Choose a photo…'}</button>{value && <button onClick={() => onChange(null)}>Remove</button>}</div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f); }} />
    </div>
  );
}

export function ParamField({ p, name, layer, value, all, onChange }: { p: Param; name: string; layer: string; value: unknown; /** the tool's other settings */ all: Record<string, unknown>; onChange: (v: unknown) => void }) {
  const id = useId();
  switch (p.type) {
    case 'text': return <TextField p={p} value={value as string} onChange={onChange} />;
    case 'number': if (p.names) { const names = p.names(all), v = Math.round(value as number); return <Row label={p.label} hint={p.hint} id={id}><select id={id} value={v} onChange={(e) => onChange(Number(e.target.value))}>{names.map((n, i) => <option key={i} value={i + 1}>{n}</option>)}{v > names.length && <option value={v}>{`Column ${v} (none)`}</option>}</select></Row>; }
      return <NumberField p={p} value={value as number} onChange={onChange} />;
    case 'choice': return <Row label={p.label} hint={p.hint} id={id}><select id={id} value={value as string} onChange={(e) => onChange(e.target.value)}>{p.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Row>;
    case 'toggle': return <label className="check" title={p.hint}><input type="checkbox" checked={value as boolean} onChange={(e) => onChange(e.target.checked)} />{p.label}{p.hint && <span className="hint">{p.hint}</span>}</label>;
    case 'pen': return <Row label={p.label} hint={p.hint} id={id}><PenSelect id={id} label={p.label} value={value as string} onChange={onChange} /></Row>;
    case 'layer': return <LayerField p={p} value={value as string} onChange={onChange} layer={layer} />;
    case 'points': return <PointsField p={p} name={name} value={value as [number, number][]} onChange={onChange} layer={layer} />;
    case 'marks': return <MarksField p={p} name={name} value={value as Mark[]} onChange={onChange} layer={layer} />;
    case 'links': return <LinksField p={p} value={value as Link[]} all={all} onChange={onChange} layer={layer} />;
    case 'image': return <PictureField p={p} name={name} value={value as ImageRef} onChange={onChange} layer={layer} />;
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
