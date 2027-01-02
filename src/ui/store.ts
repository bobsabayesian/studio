import { create } from 'zustand';
import { pushHistory, redo, sealHistory, startHistory, undo, type History } from '../doc/history';
import { copyLayer, findLayer, insertAbove, moveLayer, removeLayer, updateLayer } from '../doc/tree';
import { HOME, newDoc, newId, toolLayer, type Art, type Arts, type ArtLayer, type Doc, type DrawingLayer, type Layer, type Page, type ReferenceLayer } from '../doc/types';
import { Engine } from '../engine/client';
import type { Drawing } from '../engine/protocol';
import type { PathShape, Shape } from '../draw/shapes';
import { knotsThrough } from '../draw/fromLines';
import { inverse, moved, tidy, toPage } from '../draw/shapes';
import { contextFor } from '../engine/evaluate';
import type { Snapped } from '../draw/snap';
import { apply, translate, type Bounds, type XY } from '../geo/paths';
import type { Face } from '../geo/strokefont';
import { cleanValues, type Mark } from '../tools/contract';
import { toolById } from '../tools/registry';
import type { Imported } from '../import/svg';
import { artHash, matchPens } from '../import/svg';

export type Units = 'mm' | 'in';
export type Saved = { ws: string; id: string; version: string; dirty: boolean };
export type SaveState = 'browser' | 'saving' | 'saved' | 'waiting' | 'conflict' | 'offline' | 'refused';

export type Tool = 'hand' | 'select' | 'points' | 'pen' | 'pencil' | 'line' | 'arc' | 'rect' | 'oval' | 'polygon' | 'star' | 'text' | 'dimension' | 'cut' | 'trim';

interface State {
  history: History<Doc>;
  arts: Arts;
  /** a layer's id, or 'page' */
  selected: string;
  drawing: Drawing | null;
  /** the document the drawing was made from */
  drawnDoc: Doc | null;
  /** when the drawing under way began, or null */
  busySince: number | null;
  units: Units;
  saved: Saved | null;
  saveState: SaveState;
  notice: { text: string; kind: 'info' | 'error' } | null;
  /** the point last touched among a setting's points, which Delete takes away */
  spot: { layer: string; name: string; index: number } | null;
  /** the setting that clicks on the drawing add points to */
  adding: { layer: string; name: string } | null;

  tool: Tool;
  /** the ids of the chosen shapes of the chosen drawing, and its chosen points as `shape:index` */
  chosen: string[];
  knots: string[];
  /** the shape being drawn, as it lies on the page, and where a click would put its next point */
  draft: Shape | null;
  hover: XY | null;
  /** what the pointer was pulled to */
  mark: Snapped | null;
  /** the stretch a click would cut away */
  doomed: PathShape | null;
  /** the box being dragged round things to choose them */
  band: Bounds | null;
  /** a text shape was just made: its words are to be typed */
  typing: boolean;
  /** how new shapes are made */
  nib: { pen: string; sides: number; points: number; depth: number; size: number; face: Face; /** the lettering of measured lengths, mm */ label: number };
  snaps: { rulers: boolean; grid: boolean; gridMm: number; objects: boolean };
}
const pref = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* kept for this visit only */ } };

const SNAPS = { rulers: true, grid: false, gridMm: 10, objects: true };
function readSnaps(): State['snaps'] {
  try { const v = JSON.parse(pref('studio.snaps') ?? '{}') as Partial<State['snaps']>, on = (k: 'rulers' | 'grid' | 'objects') => (typeof v[k] === 'boolean' ? v[k] : SNAPS[k]); return { rulers: on('rulers'), grid: on('grid'), objects: on('objects'), gridMm: typeof v.gridMm === 'number' && v.gridMm >= 0.5 && v.gridMm <= 200 ? v.gridMm : SNAPS.gridMm }; } catch { return { ...SNAPS }; }
}
/** nothing chosen, and nothing under way */
const IDLE = { spot: null, adding: null, chosen: [], knots: [], draft: null, hover: null, mark: null, doomed: null, band: null, typing: false };

export const useStudio = create<State>(() => ({
  history: startHistory(newDoc()), arts: {}, selected: 'page', drawing: null, drawnDoc: null, busySince: null,
  units: pref('studio.units') === 'in' ? 'in' : 'mm', saved: null, saveState: 'browser', notice: null, ...IDLE, tool: 'hand', nib: { pen: '', sides: 6, points: 5, depth: 0.5, size: 8, face: 'sans', label: 3 }, snaps: readSnaps(),
}));
const { setState: set, getState: get } = useStudio;

export const engine = new Engine({
  drawn: (drawing, drawnDoc) => set({ drawing, drawnDoc }),
  failed: (text) => set({ notice: { text, kind: 'error' } }),
  busy: (on) => set({ busySince: on ? (get().busySince ?? performance.now()) : null }),
});

export const docNow = () => get().history.now;
export const pageNow = () => docNow().pages[0]!;
export const useDoc = () => useStudio((s) => s.history.now);
export const usePage = () => useStudio((s) => s.history.now.pages[0]!);
export const useSelected = (): Layer | undefined => useStudio((s) => findLayer(s.history.now.pages[0]!.layers, s.selected));

/** what is drawn depends on these and not on, say, the project's name */
const looks = (d: Doc) => [d.pens, d.pages[0]] as const;
function show(before: Doc, after: Doc) { const a = looks(before), b = looks(after); if (a.some((v, i) => v !== b[i])) engine.draw(after); }

/** Change the document. Changes with the same `key` in a row (a slider being dragged) are one step of undo. */
export function change(f: (d: Doc) => Doc, key: string | null = null) {
  const { history: h } = get(), next = pushHistory(h, f(h.now), key);
  if (next === h) return;
  set({ history: next });
  show(h.now, next.now);
}
export const seal = () => set((s) => { const h = sealHistory(s.history); return h === s.history ? s : { history: h }; });
function step(f: typeof undo) {
  const h = get().history, next = f(h);
  if (next === h) return;
  set({ history: next, knots: [], ...(get().selected !== 'page' && !findLayer(next.now.pages[0]!.layers, get().selected) ? { selected: 'page', ...IDLE } : {}) });
  show(h.now, next.now);
}
export const undoStep = () => step(undo);
export const redoStep = () => step(redo);

export const changePage = (f: (p: Page) => Page, key: string | null = null) => change((d) => { const p = f(d.pages[0]!); return p === d.pages[0] ? d : { ...d, pages: [p, ...d.pages.slice(1)] }; }, key);
export const changeLayers = (f: (l: Layer[]) => Layer[], key: string | null = null) => changePage((p) => { const layers = f(p.layers); return layers === p.layers ? p : { ...p, layers }; }, key);
export const changeLayer = <L extends Layer>(id: string, f: (l: L) => Layer, key: string | null = null) => changeLayers((ls) => updateLayer(ls, id, (l) => f(l as L)), key && `${id}:${key}`);
export const setParam = (id: string, name: string, value: unknown) => changeLayer<Extract<Layer, { params: unknown }>>(id, (l) => ({ ...l, params: { ...l.params, [name]: value } }), name);
export const select = (selected: string) => { seal(); set({ selected, ...IDLE }); };
export const say = (text: string, kind: 'info' | 'error' = 'info') => set({ notice: { text, kind } });
export const setUnits = (units: Units) => { setPref('studio.units', units); set({ units }); };

function place(layer: Layer) {
  const { selected } = get(), at = selected === 'page' ? null : selected;
  changeLayers((ls) => insertAbove(ls, at, layer, true));
  select(layer.id);
}
export function addTool(id: string) {
  const layer = toolLayer(id, docNow().pens, 1 + Math.floor(Math.random() * 9999));
  if (!toolById(id)!.seeded) layer.seed = 1;
  // with one of several layers chosen, a modifier is most likely meant for that one
  const chosen = findLayer(pageNow().layers, get().selected);
  if (layer.kind === 'modifier' && chosen && chosen.kind !== 'modifier' && pageNow().layers.length > 1) layer.scope = 'below';
  place(layer);
}
export function addFolder() {
  const chosen = findLayer(pageNow().layers, get().selected), folder: Layer = { id: newId(), name: 'Folder', kind: 'folder', children: chosen ? [chosen] : [] };
  if (!chosen) { place(folder); return; }
  changeLayers((ls) => updateLayer(ls, chosen.id, () => folder));
  select(folder.id);
}
export async function addArt(name: string, { art, colors }: Imported) {
  const id = await artHash(art), arts = { [id]: art };
  engine.addArt(arts);
  set((s) => ({ arts: { ...s.arts, ...arts } }));
  const outlined = !art.shapes.some((s) => s.fill);
  const layer: ArtLayer = { id: newId(), name: name.slice(0, 80) || 'Artwork', kind: 'art', artId: id, place: { ...HOME }, pens: matchPens(colors.map((c) => c.color), docNow().pens), fill: outlined ? 'outline' : 'both', hatchMm: 0.8, hatchDeg: 45 };
  place(layer);
}
/** A photo to draw over, as large as fits inside the margins, under everything else. */
export async function addReference(name: string, art: Art) {
  const artId = await artHash(art), page = pageNow();
  set((s) => ({ arts: { ...s.arts, [artId]: art } }));
  const scale = Math.min((page.widthMm - 2 * page.marginMm) / art.widthMm, (page.heightMm - 2 * page.marginMm) / art.heightMm);
  const layer: ReferenceLayer = { id: newId(), name: name.slice(0, 80) || 'Reference', kind: 'reference', artId, place: { ...HOME, scale }, opacity: 0.5 };
  changeLayers((ls) => [layer, ...ls]);
  select(layer.id);
}
/** What a layer draws now, as a Drawing layer above it that can be edited point by point. The layers it came from are hidden, not removed. */
export async function turnIntoDrawing(id: string): Promise<boolean> {
  await engine.settled();
  const was = pageNow(), l = findLayer(was.layers, id);
  if (!l) return false;
  const got = await engine.shapes(id);
  if ('error' in got) { say(got.error, 'error'); return false; }
  if (pageNow() !== was) { say('The drawing changed meanwhile. Try again.', 'error'); return false; }
  const layer: DrawingLayer = { id: newId(), name: `${l.name}, drawn`.slice(0, 80), kind: 'drawing', place: { ...HOME }, shapes: got.shapes.map((s) => tidy(moved(s, translate(-was.widthMm / 2, -was.heightMm / 2)))) };
  changeLayers((ls) => insertAbove(got.from.reduce((q, k) => updateLayer(q, k, (o) => ({ ...o, hidden: true })), ls), id, layer));
  select(layer.id);
  say(`${got.shapes.length.toLocaleString('en')} ${got.shapes.length === 1 ? 'shape' : 'shapes'} to edit. ${got.from.length > 1 ? 'The layers it came from are' : 'The layer it came from is'} hidden.`);
  return true;
}
/** The knife's own line as a path in a drawing under it, with curve handles. The drawing is hidden, so the cut itself is not plotted. */
export function knifeToDrawing(id: string) {
  const l = findLayer(pageNow().layers, id);
  if (l?.kind !== 'modifier' || l.tool !== 'knife') return;
  const v = cleanValues(toolById('knife')!.params, l.params, docNow().pens) as unknown as { line: XY[]; smooth: boolean }, knots = v.smooth ? knotsThrough(v.line) : v.line.map((at) => ({ at }));
  const cut: DrawingLayer = { id: newId(), name: 'Cut', kind: 'drawing', hidden: true, place: { ...HOME }, shapes: [tidy({ id: newId(), kind: 'path', pen: docNow().pens[0]!.id, closed: false, knots })] };
  changeLayers((ls) => updateLayer(moveLayer(insertAbove(ls, id, cut), cut.id, id, 'below'), id, (q) => ({ ...q, params: { ...l.params, cutter: cut.id } }) as Layer));
  select(cut.id);
  set({ tool: 'points', chosen: [cut.shapes[0]!.id] });
}
export function duplicate(id: string) {
  const l = findLayer(pageNow().layers, id);
  if (!l) return;
  const copy = copyLayer(l);
  changeLayers((ls) => insertAbove(ls, id, copy));
  select(copy.id);
}
export function remove(id: string) { changeLayers((ls) => removeLayer(ls, id)); select('page'); }

const pointsOf = (id: string, name: string) => {
  const l = findLayer(pageNow().layers, id), t = l && 'tool' in l ? toolById(l.tool) : undefined, p = t?.params[name];
  return l && 'params' in l && p?.type === 'points' ? { p, now: cleanValues({ [name]: p }, l.params, docNow().pens)[name] as unknown as XY[] } : null;
};
/** Add a point where the drawing was clicked (mm from the page's middle). On a line it goes into the stretch it is nearest to, or on at the end. */
export function addPoint(id: string, name: string, at: XY) {
  const got = pointsOf(id, name);
  if (!got || got.now.length >= got.p.max) return;
  const { p, now } = got, far = (a: XY, b: XY) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / l : 0; return { d: Math.hypot(at[0] - a[0] - Math.max(0, Math.min(1, t)) * dx, at[1] - a[1] - Math.max(0, Math.min(1, t)) * dy), t }; };
  let to = now.length;
  if (p.line && now.length > 1) {
    let least = Infinity;
    for (let i = 1; i < now.length; i++) { const { d, t } = far(now[i - 1]!, now[i]!); if (d < least) { least = d; to = i === 1 && t < 0 ? 0 : i === now.length - 1 && t > 1 ? now.length : i; } }
  }
  setParam(id, name, [...now.slice(0, to), at, ...now.slice(to)]);
  seal();
  set({ spot: { layer: id, name, index: to } });
}
/** A click on the drawing for a setting made of cells: the cell under it changes. `at` is in mm from the page's middle. */
export function pressCell(id: string, name: string, at: XY): boolean {
  const l = findLayer(pageNow().layers, id), t = l && 'tool' in l ? toolById(l.tool) : undefined, p = t?.params[name];
  if (!l || !t || !('params' in l) || p?.type !== 'marks') return false;
  const page = pageNow(), values = cleanValues(t.params, l.params, docNow().pens) as unknown as Record<string, unknown>, now = values[name] as Mark[];
  // the layer may have been moved, turned or scaled
  const [x, y] = l.kind === 'generator' ? apply(inverse(toPage(l.place, page.widthMm, page.heightMm)), [at[0] + page.widthMm / 2, at[1] + page.heightMm / 2]) : at;
  const got = p.press(values, contextFor(page, l.seed), [x + page.widthMm / 2, y + page.heightMm / 2]);
  if (!got) return true;
  const rest = now.filter(([i, j]) => i !== got[0] || j !== got[1]);
  if (rest.length >= p.max) { say(`At most ${p.max.toLocaleString('en')} can be set by hand.`); return true; }
  setParam(id, name, [...rest, got]); seal();
  return true;
}
/** Start or stop clicking on the drawing for a setting. The hand is the tool whose clicks do that. */
export const setAdding = (adding: State['adding']) => set({ adding, ...(adding ? { tool: 'hand' as const } : {}) });
/** Take away the point last touched. False when there is none, or none to spare. */
export function removePoint(): boolean {
  const s = get().spot, got = s && s.layer === get().selected ? pointsOf(s.layer, s.name) : null;
  if (!s || !got || got.p.rest || got.now.length <= got.p.min || !got.now[s.index]) return false;
  setParam(s.layer, s.name, got.now.filter((_, i) => i !== s.index));
  seal();
  set({ spot: null });
  return true;
}
/** Keep a photo with the project and give it to a layer's setting. */
export async function usePicture(id: string, name: string, art: Art) {
  const artId = await artHash(art), arts = { [artId]: art };
  engine.addArt(arts);
  set((s) => ({ arts: { ...s.arts, ...arts } }));
  setParam(id, name, { artId });
  seal();
}

/** Put another project on the page. Its undo starts afresh. */
export function load(doc: Doc, arts: Arts, saved: Saved | null) {
  engine.addArt(arts);
  set({ history: startHistory(doc), arts, saved, selected: doc.pages[0]!.layers.at(-1)?.id ?? 'page', saveState: saved ? (saved.dirty ? 'waiting' : 'saved') : 'browser', notice: null, ...IDLE, drawing: null, drawnDoc: null });
  engine.draw(doc);
}
