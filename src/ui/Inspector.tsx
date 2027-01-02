import { useEffect, useState } from 'react';
import { MAX_PAGE_MM, MIN_PAGE_MM, newId, PAPERS, type ArtLayer, type Doc, type DrawingLayer, type GeneratorLayer, type Layer, type Pen, type Placement, type ReferenceLayer } from '../doc/types';
import { COMMON_PENS, fetchStorePens, LOGIN, widthsOf, type StoreAnswer } from '../project/pens';
import { mapParams } from '../doc/tree';
import { cleanValues } from '../tools/contract';
import { toolById } from '../tools/registry';
import { DrawingPanel, NibSettings } from './DrawingPanel';
import { NumberField, PairField, ParamField, PenSelect, Row } from './Fields';
import { Icon } from './Icon';
import { change, changeLayer, changePage, knifeToDrawing, setParam, setUnits, turnIntoDrawing, useDoc, usePage, useSelected, useStudio } from './store';

export function Inspector() {
  const layer = useSelected(), doc = useDoc(), error = useStudio((s) => (layer ? s.drawing?.errors[layer.id] : undefined));
  if (!layer) return <section className="panel inspector" aria-label="Page and pens"><NibSettings /><PageSettings /><Pens /></section>;
  const tool = layer.kind === 'generator' || layer.kind === 'modifier' ? toolById(layer.tool) : undefined;
  return (
    <section className="panel inspector" aria-label={`${layer.name} settings`} key={layer.id}>
      <header><h2>{layer.name}</h2></header>
      {tool && <p className="about">{tool.description}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <NibSettings />
      {layer.kind === 'drawing' && <DrawingPanel layer={layer} />}
      {layer.kind === 'folder' && <p className="about">Modifiers inside a folder change only what is in it. A modifier above it treats the folder as one layer.</p>}
      {layer.kind === 'modifier' && (
        <div className="segments" role="group" aria-label="What it changes">
          {([['below', 'Layer below'], ['all', 'Everything below']] as const).map(([v, l]) => <button key={v} aria-pressed={layer.scope === v} onClick={() => changeLayer(layer.id, (q) => ({ ...q, scope: v }) as typeof layer)}>{l}</button>)}
        </div>
      )}
      {(layer.kind === 'generator' || layer.kind === 'modifier') && tool && (() => {
        const values = cleanValues(tool.params, layer.params, doc.pens) as Record<string, unknown>;
        return (
          <div className="group">
            {Object.entries(tool.params).map(([k, p]) => (!p.when || p.when(values) ? <ParamField key={k} p={p} name={k} layer={layer.id} all={values} value={values[k]} onChange={(v) => setParam(layer.id, k, v)} /> : null))}
            {tool.seeded && <div className="row"><span className="row-label" title="The same number always gives the same drawing">Seed</span><div className="row-value"><SeedField value={layer.seed} onChange={(seed) => changeLayer(layer.id, (q) => ({ ...q, seed }) as typeof layer, 'seed')} /></div></div>}
          </div>
        );
      })()}
      {layer.kind === 'art' && <ArtSettings layer={layer} />}
      {layer.kind === 'reference' && <ReferenceSettings layer={layer} />}
      {(layer.kind === 'generator' || layer.kind === 'art' || layer.kind === 'drawing') && <PlaceSettings layer={layer} />}
      {layer.kind !== 'drawing' && layer.kind !== 'reference' && <div className="group"><div className="buttons">
        {layer.kind === 'modifier' && layer.tool === 'knife' && !layer.params.cutter && <button onClick={() => knifeToDrawing(layer.id)} title="Makes the cut a path with curve handles">Edit the cut as a drawing</button>}
        <button onClick={() => void turnIntoDrawing(layer.id)} title="Makes an editable copy of what it draws now, and hides it">Turn into drawing</button></div></div>}
    </section>
  );
}

function SeedField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return <><input className="seed" inputMode="numeric" aria-label="Seed" value={value} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '').slice(0, 9)); onChange(n); }} /><button onClick={() => onChange(1 + Math.floor(Math.random() * 9999))} title="Another version"><Icon name="dice" size={16} />New</button></>;
}

function PlaceSettings({ layer }: { layer: GeneratorLayer | ArtLayer | DrawingLayer }) {
  const p = layer.place, put = (v: Partial<Placement>, key: string) => changeLayer<typeof layer>(layer.id, (l) => ({ ...l, place: { ...l.place, ...v } }), key);
  return (
    <div className="group"><h3>{layer.kind === 'drawing' ? 'Place of the whole layer' : 'Place'}</h3>
      <PairField label="Position" value={[p.x, p.y]} onChange={([x, y]) => put({ x, y }, 'xy')} />
      <NumberField p={{ label: 'Turn', min: -180, max: 180, step: 1, unit: '°' }} value={p.turn} onChange={(turn) => put({ turn }, 'turn')} />
      <NumberField p={{ label: 'Scale', min: 5, max: 1000, step: 1, unit: '%' }} value={+(p.scale * 100).toFixed(2)} onChange={(v) => put({ scale: v / 100 }, 'scale')} />
    </div>
  );
}

function ReferenceSettings({ layer }: { layer: ReferenceLayer }) {
  const art = useStudio((s) => s.arts[layer.artId]), p = layer.place, off = !!layer.locked, set = (v: Partial<ReferenceLayer>, key: string | null = null) => changeLayer<ReferenceLayer>(layer.id, (l) => ({ ...l, ...v }), key);
  return (
    <>
      <p className="about">A photo to draw over. It stays in the editor and in your workspace, and is left out of every file you export.</p>
      {!art?.photo && <p className="error" role="alert">The photo is missing. Import it again.</p>}
      <div className="group">
        <NumberField p={{ label: 'Opacity', min: 5, max: 100, step: 1, unit: '%' }} value={Math.round(layer.opacity * 100)} onChange={(v) => set({ opacity: v / 100 }, 'opacity')} />
        <label className="check"><input type="checkbox" checked={off} onChange={(e) => changeLayer<ReferenceLayer>(layer.id, ({ locked: _, ...l }) => (e.target.checked ? { ...l, locked: true } : l))} />Lock its place</label>
      </div>
      {!off && <div className="group"><h3>Place</h3>
        <PairField label="Position" value={[p.x, p.y]} onChange={([x, y]) => set({ place: { ...p, x, y } }, 'xy')} />
        {art && <NumberField p={{ label: 'Width', min: 5, max: 2000, step: 1, unit: 'mm' }} value={art.widthMm * p.scale} onChange={(w) => set({ place: { ...p, scale: w / art.widthMm } }, 'size')} />}
        <NumberField p={{ label: 'Turn', min: -180, max: 180, step: 1, unit: '°' }} value={p.turn} onChange={(turn) => set({ place: { ...p, turn } }, 'turn')} />
      </div>}
    </>
  );
}

function ArtSettings({ layer }: { layer: ArtLayer }) {
  const art = useStudio((s) => s.arts[layer.artId]), set = (v: Partial<ArtLayer>, key: string | null = null) => changeLayer<ArtLayer>(layer.id, (l) => ({ ...l, ...v }), key);
  const colors = [...new Set(art?.shapes.map((s) => s.color) ?? [])], filled = !!art?.shapes.some((s) => s.fill);
  return (
    <>
      <div className="group"><h3>Colours to pens</h3>
        {colors.slice(0, 40).map((c) => <Row key={c} label={c}><i className="swatch" style={{ background: c }} /><span aria-hidden="true">→</span><PenSelect label={`Pen for ${c}`} none="Leave out" value={layer.pens[c] ?? ''} onChange={(id) => set({ pens: { ...layer.pens, [c]: id } })} /></Row>)}
        {colors.length > 40 && <p className="hint">{colors.length - 40} more colours use the pen closest to them.</p>}
      </div>
      {filled && (
        <div className="group"><h3>Filled shapes</h3>
          <Row label="Draw as"><select aria-label="Draw filled shapes as" value={layer.fill} onChange={(e) => set({ fill: e.target.value as ArtLayer['fill'] })}><option value="both">Outline and hatching</option><option value="outline">Outline</option><option value="hatch">Hatching</option><option value="skip">Nothing</option></select></Row>
          {(layer.fill === 'both' || layer.fill === 'hatch') && <>
            <NumberField p={{ label: 'Hatch spacing', min: 0.1, max: 20, step: 0.05, unit: 'mm' }} value={layer.hatchMm} onChange={(hatchMm) => set({ hatchMm }, 'hatch')} />
            <NumberField p={{ label: 'Hatch angle', min: -90, max: 90, step: 1, unit: '°' }} value={layer.hatchDeg} onChange={(hatchDeg) => set({ hatchDeg }, 'angle')} />
          </>}
        </div>
      )}
    </>
  );
}

function PageSettings() {
  const page = usePage(), units = useStudio((s) => s.units), { widthMm: w, heightMm: h } = page;
  const same = (a: number, b: number) => Math.abs(a - b) < 0.2;
  const paper = PAPERS.find(([, a, b]) => (same(a, w) && same(b, h)) || (same(a, h) && same(b, w)))?.[0] ?? 'custom';
  const size = (widthMm: number, heightMm: number, key: string | null = null) => changePage((p) => ({ ...p, widthMm, heightMm, marginMm: Math.min(p.marginMm, Math.min(widthMm, heightMm) / 2 - 5) }), key);
  return (
    <div className="group"><header><h2>Page</h2>
      <div className="segments small" role="group" aria-label="Units">{(['mm', 'in'] as const).map((u) => <button key={u} aria-pressed={units === u} onClick={() => setUnits(u)}>{u}</button>)}</div></header>
      <Row label="Paper"><select aria-label="Paper size" value={paper} onChange={(e) => { const f = PAPERS.find(([n]) => n === e.target.value); if (f) size(...((w > h ? [f[2], f[1]] : [f[1], f[2]]) as [number, number])); }}>{paper === 'custom' && <option value="custom">Custom</option>}{PAPERS.map(([n]) => <option key={n}>{n}</option>)}</select>
        <button onClick={() => size(h, w)} title="Turn the page">{w > h ? 'Landscape' : 'Portrait'}</button></Row>
      <NumberField p={{ label: 'Width', min: MIN_PAGE_MM, max: MAX_PAGE_MM, step: 1, unit: 'mm' }} value={w} onChange={(v) => size(v, h, 'width')} />
      <NumberField p={{ label: 'Height', min: MIN_PAGE_MM, max: MAX_PAGE_MM, step: 1, unit: 'mm' }} value={h} onChange={(v) => size(w, v, 'height')} />
      <NumberField p={{ label: 'Margin', min: 0, max: Math.min(w, h) / 2 - 5, step: 1, unit: 'mm' }} value={page.marginMm} onChange={(marginMm) => changePage((p) => ({ ...p, marginMm }), 'margin')} />
      <label className="check"><input type="checkbox" checked={page.cropToMargins} onChange={(e) => changePage((p) => ({ ...p, cropToMargins: e.target.checked }))} />Crop to the margins</label>
      <Row label="Paper colour"><input type="color" aria-label="Paper colour" value={page.paper} onChange={(e) => changePage((p) => ({ ...p, paper: e.target.value }), 'paper')} /></Row>
    </div>
  );
}

function Pens() {
  const doc = useDoc(), [store, setStore] = useState<StoreAnswer | null>(null);
  useEffect(() => {
    const look = () => void fetchStorePens().then(setStore);
    look();
    // back from signing in in another tab
    const again = () => { if (document.visibilityState === 'visible') look(); };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, []);
  const set = (id: string, v: Partial<Pen>, key: string | null = null) => change((d) => ({ ...d, pens: d.pens.map((p) => (p.id === id ? { ...p, ...v } : p)) }), key && `pen:${id}:${key}`);
  const move = (i: number) => change((d) => { const pens = [...d.pens]; [pens[i - 1], pens[i]] = [pens[i]!, pens[i - 1]!]; return { ...d, pens }; });
  const add = (value: string) => {
    const [kind, a, b] = value.split(':');
    const from = kind === 'my' && store?.state === 'in' ? store.pens[Number(a)] : undefined, pen = from ? { name: from.name, color: from.color, widthMm: widthsOf(from)[Number(b)]!.widthMm } : COMMON_PENS[Number(a)];
    if (pen) change((d) => ({ ...d, pens: [...d.pens, { ...pen, id: newId() }] }));
  };
  return (
    <div className="group pens"><h2>Pens</h2>
      <p className="about">Each pen is a layer of its own in the file, plotted in this order.</p>
      <ol>{doc.pens.map((p, i) => (
        <li key={p.id}>
          <input type="color" aria-label={`Colour of pen ${i + 1}`} value={p.color} onChange={(e) => set(p.id, { color: e.target.value }, 'color')} />
          <input className="pen-name" aria-label={`Name of pen ${i + 1}`} value={p.name} maxLength={60} onChange={(e) => set(p.id, { name: e.target.value }, 'name')} />
          <input className="pen-width" type="number" aria-label={`Width of pen ${i + 1}, mm`} min={0.05} max={20} step={0.05} value={p.widthMm} onChange={(e) => { const v = Number(e.target.value); if (v >= 0.05 && v <= 20) set(p.id, { widthMm: v }, 'width'); }} /><span className="unit">mm</span>
          <button className="plain" disabled={i === 0} aria-label={`Plot ${p.name} earlier`} onClick={() => move(i)}><Icon name="up" size={15} /></button>
          <button className="plain" disabled={doc.pens.length === 1} aria-label={`Remove ${p.name}`} title="Its lines go to the first pen" onClick={() => change((d) => removePen(d, p.id))}><Icon name="close" size={15} /></button>
        </li>))}
      </ol>
      <select className="add-pen" aria-label="Add a pen" value="" onChange={(e) => add(e.target.value)}>
        <option value="" disabled>Add a pen…</option>
        {store?.state === 'in' && store.pens.length > 0 && <optgroup label="My pens">{store.pens.flatMap((p, a) => widthsOf(p).map((w, b) => <option key={`${a}:${b}`} value={`my:${a}:${b}`}>{p.name}, {w.label}</option>))}</optgroup>}
        <optgroup label="Common pens">{COMMON_PENS.map((p, a) => <option key={a} value={`std:${a}`}>{p.name}, {p.widthMm} mm</option>)}</optgroup>
      </select>
      {store?.state === 'out' && <p className="hint"><a href={LOGIN} target="_blank" rel="noreferrer">Sign in</a> to use the pens in your library.</p>}
      {store?.state === 'unreachable' && <p className="hint">Your pen library did not answer.</p>}
    </div>
  );
}
/** Without the pen; whatever drew with it uses the first pen that is left. */
export function removePen(d: Doc, id: string): Doc {
  const pens = d.pens.filter((p) => p.id !== id), to = pens[0]!.id;
  const swap = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).map(([k, q]) => [k, q === id ? to : q]));
  const fix = (l: Layer): Layer => (l.kind === 'folder' ? { ...l, children: l.children.map(fix) } : l.kind === 'drawing' ? { ...l, shapes: l.shapes.map((s) => (s.pen === id ? { ...s, pen: to } : s)) } : l.kind === 'art' ? { ...l, pens: swap(l.pens) as Record<string, string> } : mapParams(l, (v, q) => (q.type === 'pen' && v === id ? to : v)));
  return { ...d, pens, pages: d.pages.map((p) => ({ ...p, layers: p.layers.map(fix) })) };
}
