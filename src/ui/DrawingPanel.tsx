import { useEffect, useRef } from 'react';
import { canRound, boxOf, MAX_TEXT, measured, scaleAbout, type DimensionShape, type Shape } from '../draw/shapes';
import type { Edge } from '../draw/edit';
import { turnAbout, type XY } from '../geo/paths';
import { FACES, type Face } from '../geo/strokefont';
import type { DrawingLayer } from '../doc/types';
import { alignChosen, calmChosen, changeChosen, chosenOnPage, distributeChosen, groupChosen, ink, joinChosen, knotsChosen, nudge, pathsChosen, removeChosen, roundCorners, setNib, smoothKnots, transformChosen } from './drawing';
import { NumberField, PairField, PenSelect, Row } from './Fields';
import { Icon } from './Icon';
import { seal, useStudio } from './store';

const MAKES = ['pen', 'pencil', 'line', 'arc', 'rect', 'oval', 'polygon', 'star', 'text', 'dimension'];
/** How the next shape will be made. */
export function NibSettings() {
  const tool = useStudio((s) => s.tool), nib = useStudio((s) => s.nib);
  if (!MAKES.includes(tool)) return null;
  return (
    <div className="group"><h3>New shapes</h3>
      <Row label="Pen"><PenSelect label="Pen for new shapes" value={ink()} onChange={(pen) => setNib({ pen })} /></Row>
      {tool === 'polygon' && <NumberField p={{ label: 'Sides', min: 3, max: 60, step: 1 }} value={nib.sides} onChange={(sides) => setNib({ sides })} />}
      {tool === 'star' && <><NumberField p={{ label: 'Points', min: 3, max: 60, step: 1 }} value={nib.points} onChange={(points) => setNib({ points })} /><NumberField p={{ label: 'Depth', min: 5, max: 95, step: 1, unit: '%' }} value={Math.round(nib.depth * 100)} onChange={(v) => setNib({ depth: v / 100 })} /></>}
      {tool === 'text' && <NumberField p={{ label: 'Letter height', min: 1, max: 200, step: 0.5, unit: 'mm' }} value={nib.size} onChange={(size) => setNib({ size })} />}
      {tool === 'dimension' && <NumberField p={{ label: 'Letter height', min: 1, max: 50, step: 0.5, unit: 'mm' }} value={nib.label} onChange={(label) => setNib({ label })} />}
    </div>
  );
}
/** The same value for all of them, or undefined when they differ. */
const same = <T,>(list: T[]): T | undefined => (list.every((v) => v === list[0]) ? list[0] : undefined);

export function DrawingPanel({ layer }: { layer: DrawingLayer }) {
  useStudio((s) => s.chosen); useStudio((s) => s.nib); const knots = useStudio((s) => s.knots), tool = useStudio((s) => s.tool), shapes = chosenOnPage(layer);
  if (!shapes.length) return <p className="about">{layer.shapes.length ? `${layer.shapes.length} ${layer.shapes.length === 1 ? 'shape' : 'shapes'}. Use Select to choose some, or any drawing tool to add more.` : 'Nothing is drawn here yet. Choose a drawing tool beside the page.'}</p>;
  const open = shapes.filter((s) => s.kind === 'path' && !s.closed).length, lines = shapes.some((s) => s.kind === 'path');
  const box = boxOf(shapes), one = shapes.length === 1 ? shapes[0]! : null, pen = same(shapes.map((s) => s.pen)), editing = tool === 'points' && knots.length > 0;
  return <>
    <div className="group"><h3>{one ? NAMES[one.kind] : `${shapes.length} shapes`}</h3>
      <Row label="Pen"><PenSelect label="Pen for the chosen shapes" value={pen ?? ''} {...(pen === undefined ? { none: 'Several' } : {})} onChange={(id) => { if (id) { changeChosen((s) => ({ ...s, pen: id })); setNib({ pen: id }); } }} /></Row>
      {one?.kind === 'text' && <Words s={one} />}
      {one?.kind === 'dimension' ? <Measure s={one} /> : editing ? <KnotSettings /> : box && <>
        <PairField label="Position, from the page’s corner" value={[box.x0, box.y0]} onChange={([x, y]) => transformChosen([1, 0, 0, 1, x - box.x0, y - box.y0], 'place')} />
        {one?.kind !== 'text' && <PairField label="Width and height" value={[box.x1 - box.x0, box.y1 - box.y0]} onChange={([w, h]) => { const W = box.x1 - box.x0, H = box.y1 - box.y0; transformChosen(scaleAbout([box.x0, box.y0], W > 1e-6 && w > 0 ? w / W : 1, H > 1e-6 && h > 0 ? h / H : 1), 'size'); }} />}
        {one && 'turn' in one && <NumberField p={{ label: 'Turn', min: -180, max: 180, step: 1, unit: '°' }} value={one.turn} onChange={(turn) => changeChosen((s) => ('turn' in s ? { ...s, turn } : s), 'angle')} />}
        {one?.kind === 'regular' && <><NumberField p={{ label: one.depth ? 'Points' : 'Sides', min: 3, max: 60, step: 1 }} value={one.sides} onChange={(sides) => changeChosen((s) => ({ ...s, sides }) as Shape, 'sides')} />
          <NumberField p={{ label: 'Depth', min: 0, max: 95, step: 1, unit: '%', hint: '0 is a polygon' }} value={Math.round(one.depth * 100)} onChange={(v) => changeChosen((s) => ({ ...s, depth: v / 100 }) as Shape, 'depth')} /></>}
        <Rounding shapes={shapes} />
        <div className="buttons">{([[-90, 'turnLeft', 'Turn a quarter left'], [90, 'turnRight', 'Turn a quarter right']] as const).map(([deg, icon, name]) => <button key={icon} aria-label={name} title={name} onClick={() => transformChosen(turnAbout([(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2], deg))}><Icon name={icon} /></button>)}
          {([[-1, 1, 'flipAcross', 'Mirror left to right'], [1, -1, 'flipDown', 'Mirror top to bottom']] as const).map(([x, y, icon, name]) => <button key={icon} aria-label={name} title={name} disabled={shapes.some((s) => s.kind === 'text')} onClick={() => transformChosen(scaleAbout([(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2], x, y))}><Icon name={icon} /></button>)}
          <button onClick={() => removeChosen()}>Delete</button></div>
      </>}
    </div>
    {lines && <div className="group"><h3>Line</h3><div className="buttons">
      <button disabled={!open} title="End to end, nearest ends first. One line by itself is closed. ( J )" onClick={() => joinChosen()}>{open === 1 ? 'Close' : 'Join ends'}</button>
      <button title="Each press evens out larger wobbles" onClick={calmChosen}>Smooth</button></div></div>}
    {shapes.length > 1 && !editing && <Arrange shapes={shapes} />}
  </>;
}
const NAMES: Record<Shape['kind'], string> = { path: 'Path', oval: 'Oval', regular: 'Polygon', text: 'Text', dimension: 'Dimension' };

function Measure({ s }: { s: DimensionShape }) {
  const set = (v: Partial<DimensionShape>, key: string | null = null) => changeChosen((q) => (q.kind === 'dimension' ? { ...q, ...v } : q), key), ties = [s.tieA, s.tieB].filter(Boolean).length;
  return <>
    <Row label="Length"><output>{measured(s)}</output></Row>
    <NumberField p={{ label: 'Distance', min: -200, max: 200, step: 0.5, unit: 'mm', hint: 'From what it measures' }} value={s.off} onChange={(off) => set({ off }, 'off')} />
    <NumberField p={{ label: 'Letter height', min: 1, max: 50, step: 0.5, unit: 'mm' }} value={s.size} onChange={(size) => { set({ size }, 'size'); setNib({ label: size }); }} />
    <Row label="Measured in"><select aria-label="Measured in" value={s.units} onChange={(e) => set({ units: e.target.value as 'mm' | 'in' })}><option value="mm">mm</option><option value="in">inches</option></select></Row>
    <p className="hint">{ties === 2 ? 'Both ends follow the shapes they were snapped to.' : ties ? 'One end follows the shape it was snapped to.' : 'Its ends stay where they were placed.'}</p>
    <div className="buttons"><button onClick={() => removeChosen()}>Delete</button></div>
  </>;
}
function Rounding({ shapes }: { shapes: Shape[] }) {
  const all = shapes.flatMap((s) => (s.kind === 'regular' ? [s.round] : s.kind === 'path' ? s.knots.flatMap((k, i) => (canRound(s, i) ? [k.round ?? 0] : [])) : []));
  return all.length ? <NumberField p={{ label: 'Round corners', min: 0, max: 100, step: 0.5, unit: 'mm' }} value={same(all) ?? Math.max(...all)} onChange={roundCorners} /> : null;
}
function KnotSettings() {
  const paths = pathsChosen(), list = paths.flatMap((p) => knotsChosen(p.id).flatMap((i) => (p.knots[i] ? [{ p, i, k: p.knots[i]! }] : []))), one = list.length === 1 ? list[0]!.k : null, curved = list.some(({ k }) => k.in || k.out), corners = list.filter(({ p, i }) => canRound(p, i));
  return <>
    <p className="about">{list.length === 1 ? 'One point' : `${list.length} points`}</p>
    {one && <PairField label="Position, from the page’s corner" value={one.at} onChange={([x, y]) => { nudge([x - one.at[0], y - one.at[1]] as XY); seal(); }} />}
    {corners.length > 0 && <NumberField p={{ label: 'Round', min: 0, max: 100, step: 0.5, unit: 'mm' }} value={Math.max(...corners.map(({ k }) => k.round ?? 0))} onChange={roundCorners} />}
    <div className="buttons"><button disabled={!curved} onClick={() => smoothKnots(false)}>Corner</button><button disabled={list.every(({ k }) => k.smooth)} onClick={() => smoothKnots(true)}>Smooth</button><button onClick={() => removeChosen()}>Delete</button></div>
  </>;
}
function Words({ s }: { s: Extract<Shape, { kind: 'text' }> }) {
  const typing = useStudio((q) => q.typing), ref = useRef<HTMLTextAreaElement>(null), set = (v: Partial<typeof s>, key: string | null = null) => changeChosen((q) => (q.kind === 'text' ? { ...q, ...v } : q), key);
  useEffect(() => { if (!typing) return; useStudio.setState({ typing: false }); ref.current?.focus(); ref.current?.select(); }, [typing]);
  return <>
    <textarea ref={ref} className="type" aria-label="Words" rows={2} maxLength={MAX_TEXT} value={s.text} onChange={(e) => set({ text: e.target.value }, 'words')} onBlur={seal} />
    <NumberField p={{ label: 'Letter height', min: 0.5, max: 300, step: 0.5, unit: 'mm' }} value={s.size} onChange={(size) => { set({ size }, 'size'); setNib({ size }); }} />
    <Row label="Letters"><select aria-label="Letters" value={s.face} onChange={(e) => { const face = e.target.value as Face; set({ face }); setNib({ face }); }}>{FACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Row>
    <Row label="Line up"><select aria-label="Line up" value={s.align} onChange={(e) => set({ align: e.target.value as typeof s.align })}><option value="left">Left</option><option value="middle">Centre</option><option value="right">Right</option></select></Row>
  </>;
}
const EDGES: [Edge, 'alignLeft' | 'alignCentre' | 'alignRight' | 'alignTop' | 'alignMiddle' | 'alignBottom', string][] = [['left', 'alignLeft', 'Align left edges'], ['centre', 'alignCentre', 'Align centres across'], ['right', 'alignRight', 'Align right edges'], ['top', 'alignTop', 'Align top edges'], ['middle', 'alignMiddle', 'Align middles down'], ['bottom', 'alignBottom', 'Align bottom edges']];
function Arrange({ shapes }: { shapes: Shape[] }) {
  const grouped = shapes.some((s) => s.group || s.join), closed = shapes.filter((s) => s.kind !== 'text' && s.kind !== 'dimension' && (s.kind !== 'path' || s.closed)).length;
  return (
    <div className="group"><h3>Arrange</h3>
      <div className="buttons tight">{EDGES.map(([to, icon, name]) => <button key={to} aria-label={name} title={name} onClick={() => alignChosen(to)}><Icon name={icon} /></button>)}</div>
      {shapes.length > 2 && <div className="buttons"><button onClick={() => distributeChosen('across')}>Space across</button><button onClick={() => distributeChosen('down')}>Space down</button></div>}
      <div className="buttons"><button onClick={() => groupChosen('group')}>Group</button><button disabled={!grouped} onClick={() => groupChosen('apart')}>{shapes.some((s) => s.join) ? 'Take apart' : 'Ungroup'}</button>
        <button disabled={closed < 2} title="An outline inside another becomes a hole when filled" onClick={() => groupChosen('join')}>Join as one shape</button></div>
    </div>
  );
}
