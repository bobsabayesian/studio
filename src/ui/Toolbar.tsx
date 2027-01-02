import { NumberField } from './Fields';
import { finish, setSnaps, setTool } from './drawing';
import { Icon, type IconName } from './Icon';
import { parts } from './keys';
import { useStudio, type Tool } from './store';

const TOOLS: [Tool, IconName, string, string][] = [
  ['hand', 'hand', 'Hand', 'H'], ['select', 'select', 'Select', 'V'], ['points', 'points', 'Points', 'A'], ['pen', 'pen', 'Pen', 'P'], ['pencil', 'pencil', 'Pencil', 'N'], ['line', 'line', 'Line', 'L'], ['arc', 'arc', 'Arc', 'C'], ['rect', 'rect', 'Rectangle', 'R'], ['oval', 'oval', 'Oval', 'O'], ['polygon', 'polygon', 'Polygon', 'G'], ['star', 'star', 'Star', 'S'], ['text', 'text', 'Text', 'T'],
  ['dimension', 'dimension', 'Dimension', 'D'], ['cut', 'cut', 'Cut', 'K'], ['trim', 'trim', 'Trim', 'X'],
];
const HELP: Partial<Record<Tool, string>> = {
  select: 'Click a line to choose it. Drag to move, Shift for several.', points: 'Choose a shape, then drag its points. Double-click a line for a new point, or a point to change its kind.', pen: 'Click for corners, drag for curves. Enter to finish, or click the first point to close.', pencil: 'Draw freehand. End where you began to close the shape.', line: 'Drag. Shift keeps to 15° steps.', arc: 'Click the start, the end, then a place it passes. From the end of a line it runs on smoothly.', rect: 'Drag. Shift for a square.', oval: 'Drag. Shift for a circle.', polygon: 'Drag out from the middle. Shift keeps it upright.', star: 'Drag out from the middle. Shift keeps it upright.', text: 'Click where the words begin.',
  dimension: 'Click two points, then where the measurement goes. It follows shapes it is snapped to.', cut: 'Click a line to cut it there.', trim: 'Click the stretch to take away, up to the lines that cross it.',
};
export function Toolbar() {
  const tool = useStudio((s) => s.tool), snaps = useStudio((s) => s.snaps), under = useStudio((s) => s.tool === 'pen' && s.draft !== null), stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return <>
    <div className="tools" role="toolbar" aria-label="Drawing tools" onPointerDown={stop} onDoubleClick={stop}>
      {TOOLS.map(([id, icon, name, key]) => <button key={id} className="plain" aria-pressed={tool === id} aria-label={name} title={`${name} ( ${key} )`} onClick={() => setTool(id)}><Icon name={icon} /></button>)}
      <details className="snaps"><summary className="plain" aria-label="Rulers, grid and snapping" title="Rulers, grid and snapping"><Icon name="grid" /></summary>
        <div className="menu-in">
          <label className="check"><input type="checkbox" checked={snaps.objects} onChange={(e) => setSnaps({ objects: e.target.checked })} />Snap to shapes and the page<span className="hint">Hold Alt to place freely</span></label>
          <label className="check"><input type="checkbox" checked={snaps.grid} onChange={(e) => setSnaps({ grid: e.target.checked })} />Grid</label>
          {snaps.grid && <NumberField p={{ label: 'Grid size', min: 0.5, max: 200, step: 0.5, unit: 'mm' }} value={snaps.gridMm} onChange={(gridMm) => setSnaps({ gridMm })} />}
          <label className="check"><input type="checkbox" checked={snaps.rulers} onChange={(e) => setSnaps({ rulers: e.target.checked })} />Rulers</label>
          <p className="hint">Shown while a drawing tool is in use, and never exported.</p>
          <button onClick={() => parts.sheet()}>Keyboard shortcuts</button>
        </div>
      </details>
    </div>
    {HELP[tool] && <div className="tip" onPointerDown={stop}>{HELP[tool]}{under && <button onClick={finish}>Done</button>}</div>}
  </>;
}
