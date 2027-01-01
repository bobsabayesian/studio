import { useEffect, useRef, useState } from 'react';
import { findLayer, nudgeLayer } from '../doc/tree';
import { importSvg, MAX_SVG_BYTES } from '../import/svg';
import { Canvas } from './Canvas';
import { Catalogue } from './Catalogue';
import { Dialog } from './Dialog';
import { exportPng, exportSvg, exportTile, tileOf } from './files';
import { Icon } from './Icon';
import { Inspector } from './Inspector';
import { Layers } from './Layers';
import { readPicture } from './picture';
import { Projects } from './Projects';
import { openFile, openProject, projectIn, saveAsNew, saveNow, settle, start, startNew } from './saving';
import { addArt, addTool, changeLayers, docNow, duplicate, engine, pageNow, redoStep, remove, removePoint, say, seal, select, setPref, undoStep, useDoc, usePage, usePicture, useStudio, type SaveState } from './store';
import { toolById } from '../tools/registry';

const STATES: Record<SaveState, string> = { browser: 'In this browser only', saving: 'Saving…', saved: 'Saved', waiting: 'Saving soon…', conflict: 'Changed elsewhere', offline: 'Offline, will try again', refused: 'Not saved' };
type Ask = { title: string; text: string; options: [string, () => unknown][] };
const wantsCurves = () => { try { return localStorage.getItem('studio.curves') === '1'; } catch { return false; } };

export function App() {
  const doc = useDoc(), page = usePage(), { past, future } = useStudio((s) => s.history), saveState = useStudio((s) => s.saveState), notice = useStudio((s) => s.notice), counts = useStudio((s) => s.drawing?.counts), stale = useStudio((s) => s.busySince === null && !!s.drawnDoc && (s.drawnDoc.pages[0] !== s.history.now.pages[0] || s.drawnDoc.pens !== s.history.now.pens));
  const [ready, setReady] = useState(false), [open, setOpen] = useState<'tools' | 'projects' | null>(null), [ask, setAsk] = useState<Ask | null>(null), [over, setOver] = useState(false), [curves, setCurves] = useState(wantsCurves);
  const file = useRef<HTMLInputElement>(null), menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => { void start().finally(() => setReady(true)); }, []);
  useEffect(() => { document.title = doc.name && doc.name !== 'Untitled' ? `${doc.name} – Studio` : 'Studio'; }, [doc.name]);
  useEffect(() => { if (notice?.kind !== 'info') return; const t = setTimeout(() => useStudio.setState({ notice: null }), 5000); return () => clearTimeout(t); }, [notice]);

  /** Do something that puts another project on the page, once this one is safe or the user has let it go. */
  const replace = async (what: () => unknown) => {
    const s = useStudio.getState(), empty = !s.history.now.pages[0]!.layers.length;
    if (s.saved ? await settle() : empty) { await what(); return; }
    setAsk({ title: 'Keep this project?', text: s.saved ? 'Its latest changes could not be saved to the workspace.' : `“${s.history.now.name}” is only in this browser, and opening another project replaces it.`, options: [
      [s.saved ? 'Save as a new project' : 'Save to workspace first', async () => { await saveAsNew(); if (useStudio.getState().saveState === 'saved') await what(); }], ['Replace it', what]] });
  };
  /** A photo goes to the chosen layer when it takes one, and otherwise to a new Image Overlay. */
  const addPhoto = async (f: File) => {
    try {
      const art = await readPicture(f), nameIn = () => { const l = findLayer(pageNow().layers, useStudio.getState().selected), t = l && 'tool' in l ? toolById(l.tool) : undefined; return Object.entries(t?.params ?? {}).find(([, p]) => p.type === 'image')?.[0]; };
      if (!nameIn()) { if (!pageNow().layers.length) addTool('moire-curtain'); addTool('image-overlay'); }
      await usePicture(useStudio.getState().selected, nameIn()!, art);
    } catch (e) { say(e instanceof Error ? e.message : 'The picture could not be read.', 'error'); }
  };
  const addFile = async (f: File) => {
    if (!/\.svg$/i.test(f.name) && f.type !== 'image/svg+xml') { if (f.type.startsWith('image/')) await addPhoto(f); else say('Only SVG files and photos can be imported.', 'error'); return; }
    if (f.size > MAX_SVG_BYTES) { say(`That file is larger than ${MAX_SVG_BYTES / 1024 / 1024} MB.`, 'error'); return; }
    const text = await f.text();
    const asArt = async () => { try { const got = importSvg(text); await addArt(f.name.replace(/\.svg$/i, ''), got); if (got.notes.length) say(got.notes.join(' ')); } catch (e) { say(e instanceof Error ? e.message : 'The file could not be read.', 'error'); } };
    const project = projectIn(text);
    if (!project) { await asArt(); return; }
    setAsk({ title: 'This file holds a Studio project', text: `Open “${project.doc.name}” to go on editing it, or add its lines to the page as artwork.`, options: [['Open project', () => replace(() => openFile(project))], ['Add as artwork', asArt]] });
  };
  const pickFile = () => file.current!.click();
  const save = (f: () => Promise<void>) => { menu.current!.open = false; f().catch((e: unknown) => say(e instanceof Error ? e.message : 'The file could not be made.', 'error')); };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement, typing = !!at.closest?.('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select'), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (at.closest?.('dialog') || document.querySelector('dialog[open]')) return;
      const does = (f: () => void) => { e.preventDefault(); f(); };
      if (mod && k === 's') return does(() => (useStudio.getState().saved ? void saveNow() : setOpen('projects')));
      if (typing) return;
      const { selected } = useStudio.getState(), layer = selected !== 'page';
      if (mod && k === 'z') does(e.shiftKey ? redoStep : undoStep);
      else if (mod && k === 'y') does(redoStep);
      else if (mod && k === 'd') does(() => layer && duplicate(selected));
      else if (mod || e.altKey) return;
      else if (k === '/') does(() => setOpen('tools'));
      else if ((k === 'delete' || k === 'backspace') && layer) does(() => { if (!useStudio.getState().spot) remove(selected); else if (!removePoint()) say('This needs all the points it has.'); });
      else if (k === ']' && layer) changeLayers((ls) => nudgeLayer(ls, selected, 1));
      else if (k === '[' && layer) changeLayers((ls) => nudgeLayer(ls, selected, -1));
      else if (k === 'escape') { if (useStudio.getState().adding) useStudio.setState({ adding: null }); else select('page'); }
    };
    const shut = (e: PointerEvent) => { if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false; };
    // letting go ends a drag, and with it the step of undo
    const up = () => setTimeout(seal);
    addEventListener('keydown', key); addEventListener('pointerup', up); addEventListener('pointerdown', shut);
    return () => { removeEventListener('keydown', key); removeEventListener('pointerup', up); removeEventListener('pointerdown', shut); };
  }, []);

  const conflicted = saveState === 'conflict';
  return (
    <div className="app" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); void addFile(e.dataTransfer.files[0]!); }}>
      <header className="top">
        <button className="project" onClick={() => setOpen('projects')} title="Projects and workspaces"><b>{doc.name || 'Untitled'}</b><small className={saveState} aria-live="polite">{STATES[saveState]}</small></button>
        <span className="pair-buttons"><button className="plain" disabled={!past.length} aria-label="Undo" title="Undo (Ctrl Z)" onClick={undoStep}><Icon name="undo" /></button><button className="plain" disabled={!future.length} aria-label="Redo" title="Redo (Ctrl Shift Z)" onClick={redoStep}><Icon name="redo" /></button></span>
        <span className="gap" />
        <button onClick={pickFile}>Import</button>
        <details className="menu" ref={menu}><summary className="primary">Export</summary>
          <div className="menu-in">
            <button className="primary" onClick={() => save(() => exportSvg(curves))}>SVG for plotting</button>
            <label className="check"><input type="checkbox" checked={curves} onChange={(e) => { setCurves(e.target.checked); setPref('studio.curves', e.target.checked ? '1' : '0'); }} />Smooth lines as curves<span className="hint">A smaller file, within 0.05 mm</span></label>
            <p className="hint">One layer for each pen. The project is inside the file, so importing it opens it again.</p>
            <button onClick={() => save(exportPng)}>PNG picture</button>
            {tileOf(page) && <><button onClick={() => save(() => exportTile(curves))}>SVG of one tile</button><p className="hint">At the tile’s own size, for other programs to repeat.</p></>}
          </div>
        </details>
        <input ref={file} type="file" accept=".svg,image/svg+xml,image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addFile(f); }} />
      </header>
      {conflicted && <div className="banner" role="alert"><span>This project was changed on another device or tab. Your changes here are not saved.</span>
        <button onClick={() => void saveAsNew(`${doc.name} (mine)`.slice(0, 80))}>Save mine as a copy</button>
        <button onClick={() => { const s = useStudio.getState().saved; if (s) openProject(s.ws, s.id).catch((e: unknown) => say(e instanceof Error ? e.message : 'The project could not be opened.', 'error')); }}>Open the other version</button></div>}
      <Layers onAdd={() => setOpen('tools')} />
      <main>
        <Canvas />
        {ready && !page.layers.length && <div className="start"><h1>Start a drawing</h1><p>Add a generator to draw lines, then stack modifiers on top to change them.</p>
          <div className="buttons"><button className="primary" onClick={() => setOpen('tools')}>Browse tools</button><button onClick={() => addTool('flow-field')}>Flow field</button><button onClick={() => addTool('spirograph')}>Spirograph</button><button onClick={pickFile}>Import SVG</button></div></div>}
        <div className="counts" title="As exported. Order the lines with your own optimiser to cut down the travel.">{counts && page.layers.length > 0 && <><span><b>{counts.paths.toLocaleString()}</b> paths</span><span><b>{counts.points.toLocaleString()}</b> points</span><span><b>{counts.lifts.toLocaleString()}</b> pen lifts</span><span><b>{(counts.lengthMm / 1000).toFixed(1)}</b> m of line</span><span className="soft">not optimised</span></>}{stale && <span className="stale" role="status">Stopped: this is the drawing before your last change. <button onClick={() => engine.draw(docNow())}>Draw again</button></span>}</div>
      </main>
      <Inspector />
      {notice && <div className={`toast ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}><span>{notice.text}</span><button className="plain" aria-label="Dismiss" onClick={() => useStudio.setState({ notice: null })}><Icon name="close" size={15} /></button></div>}
      {over && <div className="drop-here">Drop an SVG or a photo</div>}
      {open === 'tools' && <Catalogue onClose={() => setOpen(null)} onImport={pickFile} />}
      {open === 'projects' && <Projects onClose={() => setOpen(null)} replace={(f) => void replace(f)} onNew={() => void replace(() => { startNew(); setOpen(null); })} />}
      {ask && <Dialog title={ask.title} onClose={() => setAsk(null)}><p>{ask.text}</p><div className="buttons end"><button onClick={() => setAsk(null)}>Cancel</button>{[...ask.options].reverse().map(([label, f], i, all) => <button key={label} className={i === all.length - 1 ? 'primary' : ''} onClick={() => { setAsk(null); void f(); }}>{label}</button>)}</div></Dialog>}
    </div>
  );
}
