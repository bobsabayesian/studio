import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, type Tool } from '../tools/contract';
import { searchTools, TOOLS } from '../tools/registry';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { addTool, setPref } from './store';
import { thumb, thumbNow } from './thumbs';

const FAVOURITES = 'studio.favourites';
const readFavourites = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(FAVOURITES) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };

export function Catalogue({ onClose, onImport }: { onClose: () => void; onImport: () => void }) {
  const [query, setQuery] = useState(''), [group, setGroup] = useState('All'), [stars, setStars] = useState(readFavourites), [, drawn] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    // one at a time, so that typing stays quick
    let on = true;
    void (async () => { for (const t of TOOLS) { if (thumbNow(t.id) !== undefined) continue; await new Promise((r) => setTimeout(r, 15)); if (!on) return; await thumb(t.id); if (on) drawn((n) => n + 1); } })();
    return () => { on = false; };
  }, []);
  const star = (id: string) => { const next = stars.includes(id) ? stars.filter((s) => s !== id) : [...stars, id]; setStars(next); setPref(FAVOURITES, JSON.stringify(next)); };
  const pick = (t: Tool) => { addTool(t.id); onClose(); };
  const found = searchTools(query).filter((t) => query || group === 'All' || (group === 'Favourites' ? stars.includes(t.id) : t.category === group));
  const card = (t: Tool) => (
    <li key={t.id} className="card">
      <button className="card-pick" onClick={() => pick(t)}>
        <svg viewBox="0 0 130 130" aria-hidden="true"><path d={thumbNow(t.id) ?? ''} /></svg>
        <b>{t.name}</b><span>{t.description}</span>
      </button>
      <button className={stars.includes(t.id) ? 'plain star on' : 'plain star'} aria-pressed={stars.includes(t.id)} aria-label={`Favourite: ${t.name}`} onClick={() => star(t.id)}><Icon name="star" size={16} /></button>
    </li>
  );
  const sections = [['Generators', 'Draw something new', found.filter((t) => t.kind === 'generator')], ['Modifiers', 'Change what is below them', found.filter((t) => t.kind === 'modifier')]] as const;
  return (
    <Dialog title="Add a layer" onClose={onClose} wide>
      <div className="find"><Icon name="search" /><input ref={field} type="search" placeholder="Search tools" aria-label="Search tools" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && query && found[0]) { e.preventDefault(); pick(found[0]); } }} />
        <button onClick={() => { onClose(); onImport(); }}>Import SVG or photo…</button></div>
      <div className="chips" role="group" aria-label="Category">{['All', 'Favourites', ...CATEGORIES].map((c) => <button key={c} aria-pressed={!query && group === c} onClick={() => { setQuery(''); setGroup(c); }}>{c}</button>)}</div>
      <div className="cards">
        {sections.map(([name, what, tools]) => tools.length > 0 && <section key={name}><h3>{name} <small>{what}</small></h3><ul>{tools.map(card)}</ul></section>)}
        {!found.length && <p className="nothing">{query ? `No tool matches “${query}”.` : group === 'Favourites' ? 'Star a tool to keep it here.' : 'Nothing here yet.'}</p>}
      </div>
    </Dialog>
  );
}
