/** Changes to a list of layers with folders in it. Each returns a new list and leaves the old one alone, so undo can keep it. */
import type { Param } from '../tools/contract';
import { toolById } from '../tools/registry';
import type { Shape, Tie } from '../draw/shapes';
import { newId, type Layer } from './types';

/** The layer with each of its tool's settings passed through `f`, which is told what kind of setting it is. */
export function mapParams<L extends Layer>(l: L, f: (value: unknown, p: Param) => unknown): L {
  const t = l.kind === 'generator' || l.kind === 'modifier' ? toolById(l.tool) : undefined;
  if (!t || !('params' in l)) return l;
  return { ...l, params: Object.fromEntries(Object.entries(l.params).map(([k, v]) => { const p = t.params[k]; return [k, p ? f(v, p) : v]; })) };
}
/** The ids of the layers a layer uses through its settings, leaving out settings that are not in play. */
export function usedLayers(l: Layer): string[] {
  const t = l.kind === 'generator' || l.kind === 'modifier' ? toolById(l.tool) : undefined;
  if (!t || !('params' in l)) return [];
  return Object.entries(t.params).flatMap(([k, p]) => { const v = l.params[k]; return p.type === 'layer' && typeof v === 'string' && v && (!p.when || p.when(l.params)) ? [v] : []; });
}
/** The layers drawn before this one, lowest first: those its settings may use. A folder it sits in is not among them. */
export function layersBefore(layers: Layer[], id: string): Layer[] {
  const out: Layer[] = [];
  const walk = (list: Layer[]): boolean => list.some((l) => { if (l.id === id || (l.kind === 'folder' && walk(l.children))) return true; out.push(l); return false; });
  return walk(layers) ? out.filter((l) => l.kind !== 'reference') : [];
}

export function findLayer(layers: Layer[], id: string): Layer | undefined {
  for (const l of layers) {
    if (l.id === id) return l;
    if (l.kind === 'folder') { const f = findLayer(l.children, id); if (f) return f; }
  }
  return undefined;
}
export function updateLayer(layers: Layer[], id: string, f: (l: Layer) => Layer): Layer[] {
  return layers.map((l) => (l.id === id ? f(l) : l.kind === 'folder' ? { ...l, children: updateLayer(l.children, id, f) } : l));
}
export function removeLayer(layers: Layer[], id: string): Layer[] {
  return layers.filter((l) => l.id !== id).map((l) => (l.kind === 'folder' ? { ...l, children: removeLayer(l.children, id) } : l));
}
/** Put a layer directly above another, or at the top when there is no such layer. An open folder takes it inside, on top. */
export function insertAbove(layers: Layer[], id: string | null, layer: Layer, into = false): Layer[] {
  if (id === null || !findLayer(layers, id)) return [...layers, layer];
  return layers.flatMap((l): Layer[] => {
    if (l.id === id) return into && l.kind === 'folder' ? [{ ...l, children: [...l.children, layer] }] : [l, layer];
    return [l.kind === 'folder' ? { ...l, children: findLayer(l.children, id) ? insertAbove(l.children, id, layer, into) : l.children } : l];
  });
}
/** Move a layer beside another (above or below it on the page) or into a folder. Moving a folder into itself does nothing. */
export function moveLayer(layers: Layer[], id: string, target: string, where: 'above' | 'below' | 'into'): Layer[] {
  const moving = findLayer(layers, id);
  if (!moving || id === target || (moving.kind === 'folder' && findLayer(moving.children, target))) return layers;
  const put = (list: Layer[]): Layer[] => list.flatMap((l): Layer[] => {
    if (l.id !== target) return [l.kind === 'folder' ? { ...l, children: put(l.children) } : l];
    if (where === 'into' && l.kind === 'folder') return [{ ...l, children: [...l.children, moving] }];
    return where === 'below' ? [moving, l] : [l, moving];
  });
  return put(removeLayer(layers, id));
}
/** One step up or down among its neighbours. */
export function nudgeLayer(layers: Layer[], id: string, by: 1 | -1): Layer[] {
  const i = layers.findIndex((l) => l.id === id);
  if (i < 0) return layers.map((l) => (l.kind === 'folder' ? { ...l, children: nudgeLayer(l.children, id, by) } : l));
  const j = i + by;
  if (j < 0 || j >= layers.length) return layers;
  const out = [...layers];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}
/** A copy with ids of its own. Where a copied layer uses another copied one, the copies use each other. */
export function copyLayer(l: Layer): Layer {
  const ids = new Map(allLayers([l]).map((q) => [q.id, newId()]));
  const copy = (q: Layer): Layer => (q.kind === 'drawing' ? { ...q, id: ids.get(q.id)!, shapes: copyShapes(q.shapes) } : q.kind === 'folder' ? { ...q, id: ids.get(q.id)!, children: q.children.map(copy) } : mapParams({ ...q, id: ids.get(q.id)! }, (v, p) => (p.type === 'layer' ? (ids.get(v as string) ?? v) : v)));
  return copy(l);
}
/** Shapes with ids of their own. Those grouped or joined are so among themselves, and not with the ones they came from. */
export function copyShapes(shapes: Shape[]): Shape[] {
  const ids = new Map<string, string>(), fresh = (k: string) => ids.get(k) ?? (ids.set(k, newId()), ids.get(k)!);
  const made = new Map(shapes.map((s) => [s.id, newId()])), tie = (t: Tie | undefined) => (t && made.has(t.shape) ? { ...t, shape: made.get(t.shape)! } : undefined);
  return shapes.map((s) => {
    const c = { ...s, id: made.get(s.id)!, ...(s.group ? { group: fresh(`g${s.group}`) } : {}), ...(s.join ? { join: fresh(`j${s.join}`) } : {}) };
    if (c.kind !== 'dimension') return c;
    // a copy measures the copies, or, without them, just what it did
    const { tieA, tieB, ...rest } = c, a = tie(tieA), b = tie(tieB);
    return { ...rest, ...(a ? { tieA: a } : {}), ...(b ? { tieB: b } : {}) };
  });
}
/** Without the photos that are only there to be drawn over. */
export function withoutReferences(layers: Layer[]): Layer[] {
  return layers.filter((l) => l.kind !== 'reference').map((l) => (l.kind === 'folder' ? { ...l, children: withoutReferences(l.children) } : l));
}
export function allLayers(layers: Layer[]): Layer[] {
  return layers.flatMap((l) => (l.kind === 'folder' ? [l, ...allLayers(l.children)] : [l]));
}
