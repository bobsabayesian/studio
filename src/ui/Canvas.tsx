import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { XY } from '../geo/paths';
import type { Layer, ReferenceLayer } from '../doc/types';
import { cleanValues } from '../tools/contract';
import { toolById } from '../tools/registry';
import { doubleClick, drawingLayer, pointerCancel, pointerDown, pointerMove, pointerUp, type Point } from './drawing';
import { DrawOverlay } from './DrawOverlay';
import { Icon } from './Icon';
import { parts } from './keys';
import { paint, toPaths } from './paint';
import { Grid, Rulers } from './Rulers';
import { addPoint, changeLayer, engine, pressCell, seal, setParam, useDoc, usePage, useSelected, useStudio } from './store';
import { Toolbar } from './Toolbar';
import { useView, type View } from './view';

export function Canvas() {
  const page = usePage(), doc = useDoc(), drawing = useStudio((s) => s.drawing), drawn = useStudio((s) => s.drawnDoc);
  const desk = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const { widthMm: W, heightMm: H } = page, { size, view: v, fitted: fit, setView, zoomBy, fit: fitPage } = useView(desk, W, H), tool = useStudio((q) => q.tool);
  useEffect(() => { parts.fit = fitPage; parts.zoom = (k) => zoomBy(k); }, [fitPage, zoomBy]);
  // the view can be moved with any tool while the space bar is held
  const [space, setSpace] = useState(false);
  useEffect(() => {
    const look = (e: KeyboardEvent) => { if (e.key === ' ' && !(e.target as HTMLElement).closest?.('input, textarea, select, button, summary, dialog')) setSpace(e.type === 'keydown'); }, off = () => setSpace(false);
    addEventListener('keydown', look); addEventListener('keyup', look); addEventListener('blur', off);
    return () => { removeEventListener('keydown', look); removeEventListener('keyup', look); removeEventListener('blur', off); };
  }, []);

  const paths = useMemo(() => toPaths(drawing?.plot ?? []), [drawing]);
  useLayoutEffect(() => {
    const el = canvas.current!, dpr = Math.min(3, devicePixelRatio || 1), w = Math.round(size.w * dpr), h = Math.round(size.h * dpr);
    const frame = requestAnimationFrame(() => {
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      const c = el.getContext('2d');
      if (!c) return;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, w, h);
      c.setTransform(v.zoom * dpr, 0, 0, v.zoom * dpr, v.x * dpr, v.y * dpr);
      c.save();
      c.beginPath(); c.rect(0, 0, W, H); c.clip();
      // pens as they are now: a new colour shows before the drawing is made again
      paint(c, paths, { ...(drawn ?? doc), pens: doc.pens }, 0.7 / v.zoom);
      c.restore();
    });
    return () => cancelAnimationFrame(frame);
  }, [paths, doc.pens, drawn, size, v.zoom, v.x, v.y, W, H]);

  const adding = useStudio((s) => s.adding);
  const drag = useRef<{ x: number; y: number; from: View; still: boolean } | null>(null);
  // two fingers zoom and move
  const touches = useRef(new Map<number, XY>());
  const m = page.marginMm;
  /** a drawing tool has hold of this pointer */
  const held = useRef<number | null>(null);
  const point = (e: { clientX: number; clientY: number; shiftKey: boolean; altKey: boolean }, touch = false): Point => { const r = desk.current!.getBoundingClientRect(); return { at: [(e.clientX - r.left - v.x) / v.zoom, (e.clientY - r.top - v.y) / v.zoom], px: 1 / v.zoom, shift: e.shiftKey, alt: e.altKey, touch }; };
  const draws = tool !== 'hand' && !space;
  return (
    <div className={['desk', adding && 'adding', draws && `draws ${tool}`].filter(Boolean).join(' ')} ref={desk} aria-label="Drawing" role="region"
      onPointerDown={(e) => {
        if (e.button > 1) return;
        (document.activeElement as HTMLElement | null)?.blur?.();
        e.currentTarget.setPointerCapture(e.pointerId);
        touches.current.set(e.pointerId, [e.clientX, e.clientY]);
        if (draws && e.button === 0 && touches.current.size === 1) {
          held.current = e.pointerId;
          pointerDown(point(e, e.pointerType === 'touch'));
          return;
        }
        if (held.current !== null) { held.current = null; pointerCancel(); }
        drag.current = { x: e.clientX, y: e.clientY, from: v, still: true };
      }}
      onDoubleClick={(e) => { if (draws) doubleClick(point(e)); }}
      onPointerMove={(e) => {
        const t = touches.current, was = t.get(e.pointerId);
        if (draws && (held.current === e.pointerId || (!was && e.pointerType !== 'touch'))) { pointerMove(point(e, e.pointerType === 'touch')); if (was) t.set(e.pointerId, [e.clientX, e.clientY]); return; }
        if (!was) return;
        if (t.size === 2) {
          const other = [...t].find(([id]) => id !== e.pointerId)![1], r = desk.current!.getBoundingClientRect();
          zoomBy(Math.hypot(e.clientX - other[0], e.clientY - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), [(e.clientX + other[0]) / 2 - r.left, (e.clientY + other[1]) / 2 - r.top]);
          drag.current = null;
        } else if (drag.current) { const d = drag.current; if (d.still && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return; d.still = false; setView({ ...d.from, x: d.from.x + e.clientX - d.x, y: d.from.y + e.clientY - d.y }); }
        t.set(e.pointerId, [e.clientX, e.clientY]);
      }}
      onPointerUp={(e) => {
        if (held.current === e.pointerId) { held.current = null; touches.current.delete(e.pointerId); pointerUp(point(e, e.pointerType === 'touch')); return; }
        const click = drag.current?.still && touches.current.size === 1;
        touches.current.delete(e.pointerId); drag.current = null;
        if (!click || !adding) return;
        const r = desk.current!.getBoundingClientRect(), mm = (n: number) => Math.round(n * 100) / 100;
        const spot: XY = [mm((e.clientX - r.left - v.x) / v.zoom - W / 2), mm((e.clientY - r.top - v.y) / v.zoom - H / 2)];
        if (!pressCell(adding.layer, adding.name, spot)) addPoint(adding.layer, adding.name, spot);
      }} onPointerCancel={(e) => { touches.current.delete(e.pointerId); drag.current = null; if (held.current === e.pointerId) { held.current = null; pointerCancel(); } }} onPointerLeave={() => { if (useStudio.getState().hover) useStudio.setState({ hover: null, mark: null }); }}>
      <div className="sheet" style={{ left: v.x, top: v.y, width: W * v.zoom, height: H * v.zoom, background: page.paper }}>
        {shown(page.layers).map((l) => <Photo key={l.id} layer={l} zoom={v.zoom} w={W} h={H} />)}
      </div>
      <canvas ref={canvas} style={{ width: size.w, height: size.h }} />
      <svg className="overlay" width={size.w} height={size.h} aria-hidden="true">
        {m > 0 && <rect className="margin" x={v.x + m * v.zoom} y={v.y + m * v.zoom} width={Math.max(0, W - 2 * m) * v.zoom} height={Math.max(0, H - 2 * m) * v.zoom} />}
        <Grid view={v} W={W} H={H} />
        {(tool === 'hand' || (tool === 'select' && !drawingLayer())) && <Handles view={v} />}
        <DrawOverlay view={v} size={size} />
      </svg>
      <Rulers view={v} size={size} W={W} H={H} />
      <Toolbar />
      <div className="zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button className="plain" aria-label="Zoom out" onClick={() => zoomBy(0.8)}><Icon name="minus" size={16} /></button>
        <output>{Math.round((v.zoom / fit.zoom) * 100)}%</output>
        <button className="plain" aria-label="Zoom in" onClick={() => zoomBy(1.25)}><Icon name="plus" size={16} /></button>
        <button className="plain" aria-label="Fit the page" title="Fit the page ( F )" onClick={fitPage}><Icon name="fit" size={16} /></button>
      </div>
      <Working />
    </div>
  );
}

const shown = (layers: Layer[]): ReferenceLayer[] => layers.flatMap((l) => (l.hidden ? [] : l.kind === 'reference' ? [l] : l.kind === 'folder' ? shown(l.children) : []));
/** A photo to draw over, on the paper and under every line. */
function Photo({ layer: { artId, place: p, opacity }, zoom, w, h }: { layer: ReferenceLayer; zoom: number; w: number; h: number }) {
  const art = useStudio((s) => s.arts[artId]);
  if (!art?.photo) return null;
  const wide = art.widthMm * p.scale * zoom, high = art.heightMm * p.scale * zoom;
  return <img className="under-photo" alt="" draggable={false} src={`data:${art.photo.type};base64,${art.photo.data}`} style={{ width: wide, height: high, left: (w / 2 + p.x) * zoom - wide / 2, top: (h / 2 + p.y) * zoom - high / 2, opacity, transform: `rotate(${p.turn}deg)` }} />;
}

/** Says so when a drawing takes a while, and lets it be given up. */
function Working() {
  const since = useStudio((s) => s.busySince), [slow, setSlow] = useState(false);
  useEffect(() => { setSlow(false); if (since === null) return; const t = setTimeout(() => setSlow(true), 600); return () => clearTimeout(t); }, [since]);
  return slow && since !== null ? <div className="working" role="status" onPointerDown={(e) => e.stopPropagation()}><i />Drawing…<button onClick={() => engine.cancel()}>Stop</button></div> : null;
}

/** What can be dragged for the chosen layer: where it sits, and any points among its settings. */
function Handles({ view: v }: { view: View }) {
  const spot = useStudio((s) => s.spot), layer = useSelected(), page = usePage(), pens = useDoc().pens, box = useStudio((s) => (layer ? s.drawing?.bounds[layer.id] : undefined)), adding = useStudio((s) => s.adding);
  if (!layer || layer.kind === 'folder' || layer.hidden) return null;
  const c: XY = [page.widthMm / 2, page.heightMm / 2], at = ([x, y]: XY): XY => [v.x + (c[0] + x) * v.zoom, v.y + (c[1] + y) * v.zoom];
  const tool = 'tool' in layer ? toolById(layer.tool) : undefined, values = tool && 'params' in layer ? cleanValues(tool.params, layer.params, pens) : undefined;
  const guide = values && tool?.guide?.(values), far = (page.widthMm + page.heightMm) * v.zoom;
  return (
    <g>
      {layer.kind !== 'modifier' && box && <rect className="bounds" x={v.x + box.x0 * v.zoom - 4} y={v.y + box.y0 * v.zoom - 4} width={(box.x1 - box.x0) * v.zoom + 8} height={(box.y1 - box.y0) * v.zoom + 8} />}
      {guide?.circle && (() => { const [x, y] = at(guide.circle.at); return <circle className="guide" cx={x} cy={y} r={guide.circle.r * v.zoom} />; })()}
      {guide?.line && <polyline className="guide" points={guide.line.map((q) => at(q).join()).join(' ')} />}
      {guide?.box && (() => { const { at: o, w, h } = guide.box, [x, y] = at([o[0] - w / 2, o[1] - h / 2]); return <rect className="guide" x={x} y={y} width={w * v.zoom} height={h * v.zoom} />; })()}
      {guide?.axes?.map((a, i) => { const [x, y] = at(a.at), k = (a.deg * Math.PI) / 180; return <line key={i} className="guide" x1={x - far * Math.cos(k)} y1={y - far * Math.sin(k)} x2={x + far * Math.cos(k)} y2={y + far * Math.sin(k)} />; })}
      {/* out of the way while the drawing itself is being clicked */}
      {layer.kind !== 'modifier' && !layer.locked && adding?.layer !== layer.id && <Handle at={at([layer.place.x, layer.place.y])} title="Drag to move" move onMove={(dx, dy, [x, y]) => changeLayer<typeof layer>(layer.id, (l) => ({ ...l, place: { ...l.place, x: x + dx / v.zoom, y: y + dy / v.zoom } }), 'xy')} from={[layer.place.x, layer.place.y]} />}
      {tool && values && Object.entries(tool.params).flatMap(([k, p]) => { if (p.type !== 'point' || (p.when && !p.when(values))) return []; const q = (values as Record<string, unknown>)[k] as XY; return [<Handle key={k} at={at(q)} title={p.label} from={q} onMove={(dx, dy, [x, y]) => setParam(layer.id, k, [x + dx / v.zoom, y + dy / v.zoom])} />]; })}
      {tool && values && Object.entries(tool.params).flatMap(([k, p]) => {
        if (p.type !== 'points' || (p.when && !p.when(values))) return [];
        const list = (values as Record<string, unknown>)[k] as XY[], rest = p.rest?.({ w: page.widthMm - 2 * page.marginMm, h: page.heightMm - 2 * page.marginMm }), where = list.map(([x, y], i): XY => (rest ? [rest[i]![0] + x, rest[i]![1] + y] : [x, y]));
        const n = rest ? Math.round(Math.sqrt(list.length)) : 0, net = rest ? where.flatMap((q, i) => [...(i % n < n - 1 ? [[q, where[i + 1]!]] : []), ...(i + n < where.length ? [[q, where[i + n]!]] : [])]) : [];
        return [
          ...net.map(([a, b], i) => { const [x1, y1] = at(a!), [x2, y2] = at(b!); return <line key={`${k}-net${i}`} className="guide" x1={x1} y1={y1} x2={x2} y2={y2} />; }),
          ...where.map((q, i) => <Handle key={`${k}${i}`} at={at(q)} title={rest ? p.label : `${p.label}: point ${i + 1}`} from={list[i]!} on={spot?.layer === layer.id && spot.name === k && spot.index === i} onTouch={() => useStudio.setState({ spot: { layer: layer.id, name: k, index: i } })}
            onMove={(dx, dy, [x, y]) => setParam(layer.id, k, list.map((o, j) => (j === i ? [x + dx / v.zoom, y + dy / v.zoom] : o)))} />),
        ];
      })}
    </g>
  );
}
function Handle({ at: [x, y], from, title, move = false, on = false, onTouch, onMove }: { at: XY; from: XY; title: string; move?: boolean; on?: boolean; onTouch?: () => void; onMove: (dx: number, dy: number, from: XY) => void }) {
  const drag = useRef<{ x: number; y: number; from: XY } | null>(null);
  return (
    <g className={on ? 'handle on' : 'handle'} transform={`translate(${x} ${y})`} onPointerDown={(e) => { e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur?.(); onTouch?.(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, from }; }}
      onPointerMove={(e) => { const d = drag.current; if (d) { e.stopPropagation(); const r = (n: number) => Math.round(n * 100) / 100; onMove(r(e.clientX - d.x), r(e.clientY - d.y), d.from); } }}
      onPointerUp={(e) => { e.stopPropagation(); drag.current = null; seal(); }} onPointerCancel={() => { drag.current = null; }}>
      <title>{title}</title><circle className="reach" r="16" /><circle className="knob" r={move ? 9 : 7} />{move ? <path d="M-5 0H5M0-5V5" /> : <circle className="dot" r="2" />}
    </g>
  );
}
