/** Every keyboard shortcut, in one list: it runs the keys and fills the sheet that shows them. */
import { nudgeLayer } from '../doc/tree';
import { abandon, chooseAll, copyChosen, drawingLayer, duplicateChosen, finish, groupChosen, joinChosen, nudge, paste, removeChosen, setSnaps, setTool, stepBack } from './drawing';
import { changeLayers, duplicate, redoStep, remove, removePoint, say, seal, select, undoStep, useStudio, type Tool } from './store';

/** What only a part of the page can do, put here by that part. */
export const parts = { tools: () => {}, projects: () => {}, save: () => {}, sheet: () => {}, fit: () => {}, zoom: (_: number) => {} };
export interface Binding { section: 'Draw' | 'Shapes' | 'Layers' | 'View' | 'Project'; /** as written on the sheet: `Mod` is Ctrl or ⌘ */ keys: string[]; does: string; /** false: it did not apply, and the key is left to others */ run: (e: KeyboardEvent) => void | false; /** also while typing in a field */ typing?: true }

const get = useStudio.getState, shapes = () => drawingLayer() && get().chosen.length > 0, layer = () => get().selected !== 'page';
const tool = (key: string, t: Tool, does: string): Binding => ({ section: 'Draw', keys: [key], does, run: () => setTool(t) });
const arrow = (e: KeyboardEvent) => { if (!shapes()) return false as const; const by = e.shiftKey ? 10 : e.altKey ? 0.1 : 1; nudge(e.key === 'ArrowLeft' ? [-by, 0] : e.key === 'ArrowRight' ? [by, 0] : e.key === 'ArrowUp' ? [0, -by] : [0, by]); return undefined; };

export const BINDINGS: Binding[] = [
  tool('H', 'hand', 'Hand: move the view'), tool('V', 'select', 'Select shapes and layers'), tool('A', 'points', 'Edit points'), tool('P', 'pen', 'Pen'), tool('N', 'pencil', 'Pencil'), tool('L', 'line', 'Line'), tool('C', 'arc', 'Arc'), tool('R', 'rect', 'Rectangle'), tool('O', 'oval', 'Oval'), tool('G', 'polygon', 'Polygon'), tool('S', 'star', 'Star'), tool('T', 'text', 'Text'), tool('D', 'dimension', 'Dimension'), tool('K', 'cut', 'Cut a line'), tool('X', 'trim', 'Trim between crossings'),
  { section: 'Draw', keys: ['Enter'], does: 'Finish the line being drawn', run: () => (get().draft ? finish() : false) },
  { section: 'Shapes', keys: ['Mod A'], does: 'Choose every shape in the drawing', run: () => (drawingLayer() ? (get().tool !== 'points' && setTool('select'), chooseAll()) : false) },
  { section: 'Shapes', keys: ['Mod C'], does: 'Copy shapes', run: () => (shapes() && copyChosen() ? undefined : false) },
  { section: 'Shapes', keys: ['Mod X'], does: 'Cut shapes', run: () => { if (!shapes() || !copyChosen()) return false; useStudio.setState({ knots: [] }); removeChosen(); return undefined; } },
  { section: 'Shapes', keys: ['Mod V'], does: 'Paste shapes', run: () => paste() },
  { section: 'Shapes', keys: ['J'], does: 'Join lines, or close one', run: () => { if (!shapes()) return false; joinChosen(); return undefined; } },
  { section: 'Shapes', keys: ['Mod G'], does: 'Group', run: () => (shapes() ? groupChosen('group') : false) },
  { section: 'Shapes', keys: ['Mod Shift G'], does: 'Ungroup', run: () => (shapes() ? groupChosen('apart') : false) },
  { section: 'Shapes', keys: ['←', '↑', '→', '↓'], does: 'Move shapes 1 mm (Shift 10 mm, Alt 0.1 mm)', run: arrow },
  { section: 'Layers', keys: ['/'], does: 'Add a layer', run: () => parts.tools() },
  { section: 'Layers', keys: ['Mod D'], does: 'Duplicate the shapes or the layer', run: () => { if (!(shapes() && duplicateChosen()) && layer()) duplicate(get().selected); } },
  { section: 'Layers', keys: ['Delete', 'Backspace'], does: 'Delete the points, shapes or layer', run: () => { if (stepBack()) return; if (removeChosen()) return; if (!layer() || get().tool !== 'hand' && drawingLayer()) return; if (!get().spot) remove(get().selected); else if (!removePoint()) say('This needs all the points it has.'); } },
  { section: 'Layers', keys: [']'], does: 'Move the layer up', run: () => (layer() ? changeLayers((ls) => nudgeLayer(ls, get().selected, 1)) : false) },
  { section: 'Layers', keys: ['['], does: 'Move the layer down', run: () => (layer() ? changeLayers((ls) => nudgeLayer(ls, get().selected, -1)) : false) },
  { section: 'Layers', keys: ['Escape'], does: 'Finish or let go, one step at a time', run: () => {
    const s = get();
    if (s.draft) { if (s.tool === 'pen') finish(); else abandon(); } else if (s.adding) useStudio.setState({ adding: null }); else if (s.knots.length) useStudio.setState({ knots: [] }); else if (s.chosen.length) useStudio.setState({ chosen: [] }); else if (s.tool !== 'hand') setTool(s.tool === 'select' ? 'hand' : 'select'); else select('page');
  } },
  { section: 'View', keys: ['F'], does: 'Fit the page', run: () => parts.fit() },
  { section: 'View', keys: ['+', '='], does: 'Zoom in', run: () => parts.zoom(1.25) },
  { section: 'View', keys: ['-'], does: 'Zoom out', run: () => parts.zoom(0.8) },
  { section: 'View', keys: ['Space'], does: 'Hold to move the view with any tool', run: () => (get().tool === 'hand' ? false : undefined) },
  { section: 'View', keys: ["Mod '"], does: 'Show and use the grid', run: () => setSnaps({ grid: !get().snaps.grid }) },
  { section: 'View', keys: ['?'], does: 'This list', run: () => parts.sheet() },
  { section: 'Project', keys: ['Mod Z'], does: 'Undo', run: () => { if (!stepBack()) undoStep(); } },
  { section: 'Project', keys: ['Mod Shift Z', 'Mod Y'], does: 'Redo', run: () => redoStep() },
  { section: 'Project', keys: ['Mod S'], does: 'Save', run: () => parts.save(), typing: true },
];
const NAMES: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ' ': 'Space' };
/** A key press as the sheet writes it. Shift is named only with Ctrl or ⌘, since by itself it changes the letter or how far an arrow goes. */
export function written(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): string {
  const key = NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key), mod = e.ctrlKey || e.metaKey;
  return mod ? `Mod ${e.shiftKey ? 'Shift ' : ''}${key}` : key;
}
export function onKey(e: KeyboardEvent) {
  const at = e.target as HTMLElement | null, typing = !!at?.closest?.('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select');
  if (at?.closest?.('dialog') || document.querySelector('dialog[open]')) return;
  const key = written(e), b = BINDINGS.find((q) => q.keys.includes(key));
  if (!b || (typing && !b.typing) || (e.altKey && !key.match(/^[←↑→↓]$/))) return;
  // a button that has the focus keeps the keys that press it
  if ((key === 'Enter' || key === 'Space') && at?.closest?.('button, summary, a, input')) return;
  if (b.run(e) !== false) e.preventDefault();
  if (b.section === 'Shapes' && !e.repeat) seal();
}
