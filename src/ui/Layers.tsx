import { useState } from 'react';
import { findLayer, moveLayer, nudgeLayer } from '../doc/tree';
import type { Layer } from '../doc/types';
import { Icon } from './Icon';
import { addFolder, changeLayer, changeLayers, duplicate, remove, select, usePage, useStudio } from './store';

type Drop = { id: string; where: 'above' | 'below' | 'into' };

/** The stack, top layer first, with the page itself under everything. */
export function Layers({ onAdd }: { onAdd: () => void }) {
  const page = usePage(), selected = useStudio((s) => s.selected), errors = useStudio((s) => s.drawing?.errors);
  const [dragging, setDragging] = useState<string | null>(null), [drop, setDrop] = useState<Drop | null>(null), [naming, setNaming] = useState<string | null>(null), [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const layer = findLayer(page.layers, selected);

  const row = (l: Layer, depth: number): React.ReactNode => {
    const error = errors?.[l.id], open = !shut.has(l.id);
    const over = (e: React.DragEvent): Drop => {
      const r = e.currentTarget.getBoundingClientRect(), t = (e.clientY - r.top) / r.height;
      return { id: l.id, where: l.kind === 'folder' && t > 0.25 && t < 0.75 ? 'into' : t < 0.5 ? 'above' : 'below' };
    };
    return (
      <li key={l.id}>
        <div className={['layer', l.kind, selected === l.id && 'on', l.hidden && 'hidden', drop?.id === l.id && `drop-${drop.where}`].filter(Boolean).join(' ')} style={{ paddingLeft: 6 + depth * 16 }}
          draggable={naming !== l.id} onDragStart={(e) => { setDragging(l.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.name); }} onDragEnd={() => { setDragging(null); setDrop(null); }}
          onDragOver={(e) => { if (!dragging) return; e.preventDefault(); e.stopPropagation(); const d = over(e); if (d.id !== drop?.id || d.where !== drop.where) setDrop(d); }}
          onDrop={(e) => { if (!dragging) return; e.preventDefault(); const d = over(e); changeLayers((ls) => moveLayer(ls, dragging, d.id, d.where)); setDrop(null); setDragging(null); }}>
          {l.kind === 'folder' && <button className={open ? 'plain twist open' : 'plain twist'} aria-label={open ? `Close ${l.name}` : `Open ${l.name}`} aria-expanded={open} onClick={() => setShut((s) => { const n = new Set(s); if (!n.delete(l.id)) n.add(l.id); return n; })}><Icon name="chevron" size={13} /></button>}
          {naming === l.id
            ? <input className="rename" autoFocus defaultValue={l.name} aria-label="Layer name" onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = l.name; e.currentTarget.blur(); } }}
                onBlur={(e) => { const name = e.target.value.trim().slice(0, 80); if (name && name !== l.name) changeLayer(l.id, (q) => ({ ...q, name })); setNaming(null); }} />
            : <button className="plain name" aria-pressed={selected === l.id} onClick={() => select(l.id)} onDoubleClick={() => setNaming(l.id)} title="Double-click to rename">
                <Icon name={l.kind} size={16} /><span>{l.name}</span>
                {l.kind === 'modifier' && <small title={l.scope === 'below' ? 'Changes the layer directly below' : 'Changes everything below'}>{l.scope === 'below' ? '1 below' : 'all below'}</small>}
              </button>}
          {error && <span className="warn" title={error}><Icon name="warn" size={15} /></span>}
          <button className="plain eye" aria-label={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`} onClick={() => changeLayer(l.id, (q) => { const { hidden, ...rest } = q; return (hidden ? rest : { ...rest, hidden: true }) as Layer; })}><Icon name={l.hidden ? 'eyeOff' : 'eye'} size={16} /></button>
        </div>
        {l.kind === 'folder' && open && (l.children.length ? <ul>{[...l.children].reverse().map((c) => row(c, depth + 1))}</ul> : <p className="empty-folder" style={{ paddingLeft: 30 + depth * 16 }}>Empty. Drag layers here.</p>)}
      </li>
    );
  };

  return (
    <section className="panel layers" aria-label="Layers">
      <header><h2>Layers</h2><button className="primary" onClick={onAdd} title="Add a generator or modifier ( / )"><Icon name="plus" size={16} />Add</button></header>
      <ul className="stack">
        {[...page.layers].reverse().map((l) => row(l, 0))}
        <li><div className={selected === 'page' ? 'layer page on' : 'layer page'}><button className="plain name" aria-pressed={selected === 'page'} onClick={() => select('page')}><Icon name="page" size={16} /><span>Page and pens</span></button></div></li>
      </ul>
      <footer>
        <button className="plain" disabled={!layer} aria-label="Move up" title="Move up ( ] )" onClick={() => changeLayers((ls) => nudgeLayer(ls, selected, 1))}><Icon name="up" /></button>
        <button className="plain" disabled={!layer} aria-label="Move down" title="Move down ( [ )" onClick={() => changeLayers((ls) => nudgeLayer(ls, selected, -1))}><Icon name="down" /></button>
        <button className="plain" aria-label="New folder" title={layer ? 'Put this layer in a new folder' : 'New folder'} onClick={addFolder}><Icon name="folder" /></button>
        <button className="plain" disabled={!layer} aria-label="Duplicate" title="Duplicate (Ctrl D)" onClick={() => duplicate(selected)}><Icon name="copy" /></button>
        <button className="plain" disabled={!layer} aria-label="Delete" title="Delete" onClick={() => remove(selected)}><Icon name="trash" /></button>
      </footer>
    </section>
  );
}
