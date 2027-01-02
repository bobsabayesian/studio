import { subOf, toPath, boxOf, type PathShape, type Shape } from '../draw/shapes';
import { linesOf } from '../draw/shapes';
import { drawn, type XY } from '../geo/paths';
import { drawingLayer, grips, knotsChosen, onPage } from './drawing';
import { useDoc, usePage, useSelected, useStudio } from './store';
import type { View } from './view';

/** What the drawing tools show over the page: the shape under way, what is chosen, and what can be taken hold of. */
export function DrawOverlay({ view: v, size }: { view: View; size: { w: number; h: number } }) {
  const s = useStudio(), layer = useSelected(), pens = useDoc().pens;
  usePage();
  if (s.tool === 'hand') return null;
  const at = ([x, y]: XY): XY => [v.x + x * v.zoom, v.y + y * v.zoom], f = (p: XY) => at(p).map((n) => n.toFixed(1)).join(' ');
  /** the shape's line as an SVG path in screen pixels */
  const d = (q: Shape): string => {
    const p = toPath(q);
    if (!p) return linesOf(q, 0.05).map((l) => `M${drawn(l).map(f).join('L')}`).join('');
    const sub = subOf(p);
    return `M${f(sub.start)}${sub.segs.map((g) => (g.length === 1 ? `L${f(g[0])}` : `C${g.map(f).join(' ')}`)).join('')}${sub.closed ? 'Z' : ''}`;
  };
  // a hidden drawing that other layers use is not on the page, so it is shown here
  const mine = drawingLayer(), ghost = mine?.hidden ? onPage(mine) : [];
  const shapes = mine && layer?.kind === 'drawing' ? onPage({ ...layer, shapes: layer.shapes.filter((q) => s.chosen.includes(q.id)) }) : [], box = s.tool === 'select' ? boxOf(shapes) : null;
  const { draft, hover, mark, band } = s, color = pens.find((p) => p.id === draft?.pen)?.color, last = draft?.kind === 'path' && s.tool === 'pen' ? draft.knots[draft.knots.length - 1] : undefined;
  const paths = s.tool === 'points' ? shapes.flatMap((q) => toPath(q) ?? []) : [];
  return (
    <g className="drawing">
      {ghost.map((q) => <path key={q.id} className="unplotted" d={d(q)} />)}
      {s.doomed && <path className="doomed" d={d(s.doomed)} />}
      {shapes.map((q) => <path key={q.id} className="picked" d={d(q)} />)}
      {draft && <path className="draft" d={d(draft)} style={{ stroke: color }} />}
      {last && hover && <path className="next" d={last.out ? `M${f(last.at)}Q${f([last.at[0] + last.out[0], last.at[1] + last.out[1]])} ${f(hover)}` : `M${f(last.at)}L${f(hover)}`} />}
      {draft?.kind === 'path' && s.tool === 'pen' && <Knots p={draft} at={at} on={[draft.knots.length - 1]} />}
      {paths.map((p) => <Knots key={p.id} p={p} at={at} on={knotsChosen(p.id)} />)}
      {box && (() => { const [x0, y0] = at([box.x0, box.y0]), [x1, y1] = at([box.x1, box.y1]), all = grips(box, 1 / v.zoom), spin = at(all[0]!.at); return (
        <g className="box"><rect x={x0 - 6} y={y0 - 6} width={x1 - x0 + 12} height={y1 - y0 + 12} /><line x1={spin[0]} y1={spin[1]} x2={spin[0]} y2={y0 - 6} />
          {all.map((g, i) => { const [x, y] = at(g.at); return g.ways ? <rect key={i} className="grip" x={x - 4} y={y - 4} width="8" height="8" rx="1.5" /> : <circle key={i} className="grip" cx={x} cy={y} r="5" />; })}</g>); })()}
      {band && (() => { const [x0, y0] = at([band.x0, band.y0]), [x1, y1] = at([band.x1, band.y1]); return <rect className="band" x={x0} y={y0} width={x1 - x0} height={y1 - y0} />; })()}
      {mark && <g className="mark">
        {mark.x !== undefined && <line x1={at([mark.x, 0])[0]} x2={at([mark.x, 0])[0]} y1="0" y2={size.h} />}
        {mark.y !== undefined && <line y1={at([0, mark.y])[1]} y2={at([0, mark.y])[1]} x1="0" x2={size.w} />}
        {mark.kind !== 'page' && (() => { const [x, y] = at(mark.at); return mark.kind === 'crossing' ? <path d={`M${x - 5} ${y - 5}l10 10M${x + 5} ${y - 5}l-10 10`} /> : mark.kind === 'middle' ? <path d={`M${x} ${y - 6}l6 10h-12Z`} /> : mark.kind === 'centre' ? <path d={`M${x - 7} ${y}h14M${x} ${y - 7}v14`} /> : <rect x={x - 5} y={y - 5} width="10" height="10" />; })()}
      </g>}
    </g>
  );
}
function Knots({ p, at, on }: { p: PathShape; at: (q: XY) => XY; on: number[] }) {
  return <>{p.knots.map((k, i) => {
    const [x, y] = at(k.at), held = on.includes(i);
    return <g key={i} className={held ? 'knot on' : 'knot'}>
      {held && (['in', 'out'] as const).map((w) => { const h = k[w]; if (!h) return null; const [u, v] = at([k.at[0] + h[0], k.at[1] + h[1]]); return <g key={w}><line x1={x} y1={y} x2={u} y2={v} /><circle cx={u} cy={v} r="3.5" /></g>; })}
      {k.smooth ? <circle className="at" cx={x} cy={y} r="4.5" /> : <rect className="at" x={x - 4} y={y - 4} width="8" height="8" />}
    </g>;
  })}</>;
}
