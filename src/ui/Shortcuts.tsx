import { Dialog } from './Dialog';
import { BINDINGS } from './keys';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');
export function Sheet() {
  return <div className="sheet-keys">{(['Draw', 'Shapes', 'Layers', 'View', 'Project'] as const).map((s) => <section key={s}><h3>{s}</h3><dl>{BINDINGS.filter((b) => b.section === s).map((b) => <div key={b.does}><dt>{b.does}</dt><dd>{b.keys.map((k) => <kbd key={k}>{k.replace('Mod', mac ? '⌘' : 'Ctrl')}</kbd>)}</dd></div>)}</dl></section>)}</div>;
}
export const Shortcuts = ({ onClose }: { onClose: () => void }) => <Dialog title="Keyboard shortcuts" onClose={onClose}><Sheet /></Dialog>;
