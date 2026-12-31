import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

/** A window over the page: Escape or a click outside closes it, and focus goes back to where it was. */
export function Dialog({ title, onClose, wide = false, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  const pressed = useRef(false);
  return (
    <dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { pressed.current = e.target === ref.current; }} onClick={(e) => { if (e.target === ref.current && pressed.current) onClose(); }}>
      <div className="dialog-in">
        <header><h2>{title}</h2><button className="plain" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>
        {children}
      </div>
    </dialog>
  );
}
