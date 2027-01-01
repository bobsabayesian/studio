import { DEFAULT_PENS, newDoc, toolLayer, type Layer } from '../doc/types';
import { evaluatePage } from '../engine/evaluate';
import { pathData } from '../export/svg';
import { simplifyXY } from '../geo/simplify';
import { toolById } from '../tools/registry';

/** What each tool does, drawn by the tool itself with the settings it names. Modifiers change the same small drawing. */
const kept = new Map<string, string>();

export async function thumb(id: string): Promise<string> {
  const have = kept.get(id);
  if (have !== undefined) return have;
  const tool = toolById(id)!, pens = DEFAULT_PENS, layer = toolLayer(id, pens, 3), layers: Layer[] = [layer];
  if ('params' in layer) Object.assign(layer.params, tool.thumb?.params);
  if (tool.kind === 'modifier') {
    const { on = 'spirograph', onParams, onScale = 1 } = tool.thumb ?? {}, under = toolLayer(on, pens, 2);
    if (under.kind === 'generator') under.place = { ...under.place, scale: onScale };
    Object.assign(under.params, onParams);
    layers.unshift(under);
  }
  const doc = { ...newDoc(), pens }, page = { ...doc.pages[0]!, widthMm: 130, heightMm: 130, marginMm: 5, layers };
  let d = '';
  try { d = (await evaluatePage(doc, page)).paths.slice(0, 1500).map((p) => pathData({ ...p, pts: simplifyXY(p.pts, 0.15) })).join(''); } catch { /* the name is enough */ }
  kept.set(id, d);
  return d;
}
export const thumbNow = (id: string) => kept.get(id);
