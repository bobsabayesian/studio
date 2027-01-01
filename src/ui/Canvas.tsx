import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { XY } from '../geo/paths';
import { cleanValues } from '../tools/contract';
import { toolById } from '../tools/registry';
import { Icon } from './Icon';
import { paint, toPaths } from './paint';
import { addPoint, changeLayer, engine, seal, setParam, useDoc, usePage, useSelected, useStudio } from './store';

interface View { zoom: number; x: number; y: number }
const PAD = 36;

export function Canvas() {
  const page = usePage(), doc = useDoc(), drawing = useStudio((s) => s.drawing), drawn = useStudio((s) => s.drawnDoc);
  const desk = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }), [view, setView] = useState<View | null>(null); // null: fitted to the window
  const { widthMm: W, heightMm: H } = page;

  useLayoutEffect(() => {
    const el = desk.current!, look = () => setSize({ w: el.clientWidth, h: el.clientHeight }), o = new ResizeObserver(look);
    look(); o.observe(el);
    return () => o.disconnect();
  }, []);
  const fit = useMemo((): View => { const zoom = Math.max(0.05, Math.min((size.w - 2 * PAD) / W, (size.h - 2 * PAD) / H)); return { zoom, x: (size.w - W * zoom) / 2, y: (size.h - H * zoom) / 2 }; }, [size, W, H]);
  const v = view ?? fit;
  const zoomBy = useCallback((k: number, at?: XY) => setView((old) => {
    const o = old ?? fit, zoom = Math.min(60, Math.max(fit.zoom / 4, o.zoom * k)), [px, py] = at ?? [size.w / 2, size.h / 2], r = zoom / o.zoom;
    return { zoom, x: px - (px - o.x) * r, y: py - (py - o.y) * r };
  }), [fit, size]);

  // the wheel zooms about the pointer (or scrolls sideways and down on a trackpad); it must not scroll the page
  useEffect(() => {
    const el = desk.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), line = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey || (e.deltaX === 0 && Math.abs(e.deltaY) * line >= 50)) zoomBy(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * line)) * (e.ctrlKey ? 0.008 : 0.0025)), [e.clientX - r.left, e.clientY - r.top]);
      else setView((o) => { const b = o ?? fit; return { ...b, x: b.x - e.deltaX * line, y: b.y - e.deltaY * line }; });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomBy, fit]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input, select, textarea, dialog')) return;
      if (e.key === 'f' || e.key === 'F') setView(null); else if (e.key === '+' || e.key === '=') zoomBy(1.25); else if (e.key === '-') zoomBy(0.8);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [zoomBy]);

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
  return (
    <div className={adding ? 'desk adding' : 'desk'} ref={desk} aria-label="Drawing" role="region"
      onPointerDown={(e) => {
        if (e.button > 1) return;
        (document.activeElement as HTMLElement | null)?.blur?.();
        e.currentTarget.setPointerCapture(e.pointerId);
        touches.current.set(e.pointerId, [e.clientX, e.clientY]);
        drag.current = { x: e.clientX, y: e.clientY, from: v, still: true };
      }}
      onPointerMove={(e) => {
        const t = touches.current, was = t.get(e.pointerId);
        if (!was) return;
        if (t.size === 2) {
          const other = [...t].find(([id]) => id !== e.pointerId)![1], r = desk.current!.getBoundingClientRect();
          zoomBy(Math.hypot(e.clientX - other[0], e.clientY - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), [(e.clientX + other[0]) / 2 - r.left, (e.clientY + other[1]) / 2 - r.top]);
          drag.current = null;
        } else if (drag.current) { const d = drag.current; if (d.still && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return; d.still = false; setView({ ...d.from, x: d.from.x + e.clientX - d.x, y: d.from.y + e.clientY - d.y }); }
        t.set(e.pointerId, [e.clientX, e.clientY]);
      }}
      onPointerUp={(e) => {
        const click = drag.current?.still && touches.current.size === 1;
        touches.current.delete(e.pointerId); drag.current = null;
        if (!click || !adding) return;
        const r = desk.current!.getBoundingClientRect(), mm = (n: number) => Math.round(n * 100) / 100;
        addPoint(adding.layer, adding.name, [mm((e.clientX - r.left - v.x) / v.zoom - W / 2), mm((e.clientY - r.top - v.y) / v.zoom - H / 2)]);
      }} onPointerCancel={(e) => { touches.current.delete(e.pointerId); drag.current = null; }}>
      <div className="sheet" style={{ left: v.x, top: v.y, width: W * v.zoom, height: H * v.zoom, background: page.paper }} />
      <canvas ref={canvas} style={{ width: size.w, height: size.h }} />
      <svg className="overlay" width={size.w} height={size.h} aria-hidden="true">
        {m > 0 && <rect className="margin" x={v.x + m * v.zoom} y={v.y + m * v.zoom} width={Math.max(0, W - 2 * m) * v.zoom} height={Math.max(0, H - 2 * m) * v.zoom} />}
        <Handles view={v} />
      </svg>
      <div className="zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button className="plain" aria-label="Zoom out" onClick={() => zoomBy(0.8)}><Icon name="minus" size={16} /></button>
        <output>{Math.round((v.zoom / fit.zoom) * 100)}%</output>
        <button className="plain" aria-label="Zoom in" onClick={() => zoomBy(1.25)}><Icon name="plus" size={16} /></button>
        <button className="plain" aria-label="Fit the page" title="Fit the page ( F )" onClick={() => setView(null)}><Icon name="fit" size={16} /></button>
      </div>
      <Working />
    </div>
  );
}

/** Says so when a drawing takes a while, and lets it be given up. */
function Working() {
  const since = useStudio((s) => s.busySince), [slow, setSlow] = useState(false);
  useEffect(() => { setSlow(false); if (since === null) return; const t = setTimeout(() => setSlow(true), 600); return () => clearTimeout(t); }, [since]);
  return slow && since !== null ? <div className="working" role="status" onPointerDown={(e) => e.stopPropagation()}><i />Drawing…<button onClick={() => engine.cancel()}>Stop</button></div> : null;
}

/** What can be dragged for the chosen layer: where it sits, and any points among its settings. */
function Handles({ view: v }: { view: View }) {
  const spot = useStudio((s) => s.spot), layer = useSelected(), page = usePage(), pens = useDoc().pens, box = useStudio((s) => (layer ? s.drawing?.bounds[layer.id] : undefined));
  if (!layer || layer.kind === 'folder' || layer.hidden) return null;
  const c: XY = [page.widthMm / 2, page.heightMm / 2], at = ([x, y]: XY): XY => [v.x + (c[0] + x) * v.zoom, v.y + (c[1] + y) * v.zoom];
  const tool = layer.kind === 'art' ? undefined : toolById(layer.tool), values = tool && layer.kind !== 'art' ? cleanValues(tool.params, layer.params, pens) : undefined;
  const guide = values && tool?.guide?.(values), far = (page.widthMm + page.heightMm) * v.zoom;
  return (
    <g>
      {layer.kind !== 'modifier' && box && <rect className="bounds" x={v.x + box.x0 * v.zoom - 4} y={v.y + box.y0 * v.zoom - 4} width={(box.x1 - box.x0) * v.zoom + 8} height={(box.y1 - box.y0) * v.zoom + 8} />}
      {guide?.circle && (() => { const [x, y] = at(guide.circle.at); return <circle className="guide" cx={x} cy={y} r={guide.circle.r * v.zoom} />; })()}
      {guide?.line && <polyline className="guide" points={guide.line.map((q) => at(q).join()).join(' ')} />}
      {guide?.box && (() => { const { at: o, w, h } = guide.box, [x, y] = at([o[0] - w / 2, o[1] - h / 2]); return <rect className="guide" x={x} y={y} width={w * v.zoom} height={h * v.zoom} />; })()}
      {guide?.axes?.map((a, i) => { const [x, y] = at(a.at), k = (a.deg * Math.PI) / 180; return <line key={i} className="guide" x1={x - far * Math.cos(k)} y1={y - far * Math.sin(k)} x2={x + far * Math.cos(k)} y2={y + far * Math.sin(k)} />; })}
      {layer.kind !== 'modifier' && <Handle at={at([layer.place.x, layer.place.y])} title="Drag to move" move onMove={(dx, dy, [x, y]) => changeLayer<typeof layer>(layer.id, (l) => ({ ...l, place: { ...l.place, x: x + dx / v.zoom, y: y + dy / v.zoom } }), 'xy')} from={[layer.place.x, layer.place.y]} />}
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
