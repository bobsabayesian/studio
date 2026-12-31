import { DEFAULT_PENS, newDoc, toolLayer, type Layer } from '../doc/types';
import { evaluatePage } from '../engine/evaluate';
import { pathData } from '../export/svg';
import { simplifyXY } from '../geo/simplify';
import { toolById } from '../tools/registry';

/** What each tool does, drawn by the tool itself. Modifiers change the same small drawing. */
const SHOW: Record<string, Record<string, unknown>> = {
  'flow-field': { spacing: 4 }, 'circle-packing': { min: 3 }, truchet: { cols: 8, rows: 8 }, 'moire-curtain': { pitch: 3 }, spirograph: { size: 110 }, radial: { radius: 32 }, 'polar-wrap': { inner: 15, outer: 58 }, linear: { cols: 3, rows: 3, dx: 38, dy: 38, scale: 100 },
  'line-modifier': { amplitude: 3, wavelength: 8 }, fill: { spacing: 3 }, lens: { radius: 40 },
};
/** kept small for tools that make copies */
const SMALL = new Set(['linear', 'radial']);
const kept = new Map<string, string>();

export async function thumb(id: string): Promise<string> {
  const have = kept.get(id);
  if (have !== undefined) return have;
  const tool = toolById(id)!, pens = DEFAULT_PENS, layer = toolLayer(id, pens, 3), layers: Layer[] = [layer];
  if ('params' in layer) for (const [k, v] of Object.entries(SHOW[id] ?? {})) if (k in tool.params) layer.params[k] = v;
  if (tool.kind === 'modifier') {
    const under = toolLayer(id === 'fill' ? 'circle-packing' : id === 'shatter' || id === 'lens' || id === 'polar-wrap' ? 'truchet' : 'spirograph', pens, 2);
    if (under.kind === 'generator' && SMALL.has(id)) under.place = { ...under.place, scale: id === 'linear' ? 0.28 : 0.4 };
    if (under.tool === 'truchet') Object.assign(under.params, { cols: 10, rows: 10 });
    layers.unshift(under);
  }
  const doc = { ...newDoc(), pens }, page = { ...doc.pages[0]!, widthMm: 130, heightMm: 130, marginMm: 5, layers };
  let d = '';
  try { d = (await evaluatePage(doc, page)).paths.slice(0, 1500).map((p) => pathData({ ...p, pts: simplifyXY(p.pts, 0.15) })).join(''); } catch { /* the name is enough */ }
  kept.set(id, d);
  return d;
}
export const thumbNow = (id: string) => kept.get(id);
