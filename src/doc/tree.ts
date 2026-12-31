/** Changes to a list of layers with folders in it. Each returns a new list and leaves the old one alone, so undo can keep it. */
import { newId, type Layer } from './types';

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
export function copyLayer(l: Layer): Layer {
  return l.kind === 'folder' ? { ...l, id: newId(), children: l.children.map(copyLayer) } : { ...l, id: newId() };
}
export function allLayers(layers: Layer[]): Layer[] {
  return layers.flatMap((l) => (l.kind === 'folder' ? [l, ...allLayers(l.children)] : [l]));
}
