/** Keeping the project: always in this browser, and in a workspace once it has been saved there. */
import { cleanDoc, newDoc, newId, type Arts, type Doc } from '../doc/types';
import { readProject } from '../export/svg';
import { cleanArt } from '../import/svg';
import { artIds, openSaved, SaveError, saveDoc, sendArts } from '../project/api';
import { keepDraft, readDraft } from '../project/draft';
import { myWorkspace, selectWorkspace } from '../project/workspaces';
import { cleanCode } from '../../worker/projects';
import { change, docNow, load, say, useStudio, type Saved } from './store';

const get = useStudio.getState, set = useStudio.setState;
const AUTOSAVE_MS = 1500;
let sent = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined, draftTimer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> | null = null;

const usedArts = (doc: Doc, arts: Arts): Arts => Object.fromEntries(artIds(doc).flatMap((id) => (arts[id] ? [[id, arts[id]]] : [])));
const draftNow = () => { const s = get(); return keepDraft({ doc: s.history.now, arts: usedArts(s.history.now, s.arts), saved: s.saved }); };

/** Save now if there is something to save. Only one save runs at a time, and a change made meanwhile is saved after it. */
export function saveNow(): Promise<void> {
  clearTimeout(timer);
  return (saving ??= run().finally(() => { saving = null; if (get().saved?.dirty && get().saveState === 'saved') later(); }));
}
async function run(): Promise<void> {
  const { saved, history, arts } = get();
  if (!saved?.dirty) return;
  const doc = history.now, same = () => get().saved?.id === saved.id && get().saved?.ws === saved.ws;
  set({ saveState: 'saving' });
  try {
    const version = await saveDoc(saved.ws, saved.id, doc, saved.version || null);
    // the new version counts at once, even if the artwork then fails: the next save starts from it
    if (same()) set({ saved: { ...saved, version, dirty: true } });
    await sendArts(saved.ws, saved.id, doc, arts, sent);
    if (same()) set({ saved: { ...saved, version, dirty: get().history.now !== doc }, saveState: 'saved' });
  } catch (e) {
    if (!same()) return;
    const kind = e instanceof SaveError ? e.kind : 'refused';
    set({ saveState: kind === 'conflict' ? 'conflict' : kind === 'offline' ? 'offline' : 'refused' });
    if (kind === 'offline') timer = setTimeout(() => void saveNow(), 15_000);
    else if (kind === 'gone') say('This project was deleted from the workspace. Save it as a new one to keep it there.', 'error');
    else if (kind !== 'conflict') say(e instanceof Error ? e.message : 'The project could not be saved.', 'error');
  }
  void draftNow();
}
const later = () => { clearTimeout(timer); set({ saveState: 'waiting' }); timer = setTimeout(() => void saveNow(), AUTOSAVE_MS); };

const point = (saved: Saved | null) => history.replaceState(null, '', saved ? linkTo(saved) : location.pathname);
/** The code stays after the #, so it is never sent to a server in an address. */
export const linkTo = (s: { ws: string; id?: string }) => `${location.pathname}#ws=${s.ws}${s.id ? `&p=${s.id}` : ''}`;

export async function saveAsNew(name = docNow().name) {
  await saving;
  if (name !== docNow().name) change((d) => ({ ...d, name }));
  sent = new Set();
  const saved = { ws: myWorkspace(), id: newId(), version: '', dirty: true };
  set({ saved, saveState: 'waiting' });
  await saveNow();
  // a first save that was refused leaves the project where it was: in this browser
  if (get().saved?.id === saved.id && get().saveState === 'refused' && !get().saved?.version) set({ saved: null, saveState: 'browser' });
  point(get().saved);
}
/** Finish saving what is open before something else takes its place. False when it could not be saved. */
export async function settle(): Promise<boolean> {
  await saving;
  await saveNow();
  return !get().saved?.dirty;
}
export async function openProject(ws: string, id: string) {
  const { raw, version, art } = await openSaved(ws, id), clean = cleanDoc(raw);
  if (!clean) throw new Error('This project was made by a newer version of Studio.');
  const arts = await art(artIds(clean.doc));
  sent = new Set(Object.keys(arts));
  put(clean.doc, arts, { ws, id, version, dirty: false }, clean.lost);
}
function put(doc: Doc, arts: Arts, saved: Saved | null, lost: string[] = []) {
  clearTimeout(timer);
  if (!saved) sent = new Set();
  load(doc, arts, saved);
  point(saved);
  if (lost.length) say(`Left out, because this version of Studio cannot draw them: ${lost.join(', ')}.`, 'error');
  void draftNow();
}
export const startNew = () => put(newDoc(), {}, null);

/** The project inside an exported SVG, or null when there is none. */
export function projectIn(svg: string): { doc: Doc; arts: Arts; lost: string[] } | null {
  const raw = readProject(svg) as { doc?: unknown; arts?: unknown } | null, clean = raw && cleanDoc(raw.doc);
  if (!clean) return null;
  const arts = Object.fromEntries(Object.entries((raw.arts ?? {}) as Record<string, unknown>).flatMap(([id, a]) => { const art = cleanArt(a); return art && /^[0-9a-f]{32}$/.test(id) ? [[id, art]] : []; }));
  return { ...clean, arts };
}
export const openFile = (p: { doc: Doc; arts: Arts; lost: string[] }) => put(p.doc, p.arts, null, p.lost);

/** What the address asks for, else what this browser had open, else a clean page. */
export async function start() {
  const hash = new URLSearchParams(location.hash.slice(1)), ws = cleanCode(hash.get('ws') ?? ''), id = hash.get('p');
  const draft = await readDraft(), kept = draft && cleanDoc(draft.doc);
  // unsaved changes in this browser win over opening the same project again; the server will say if it moved on
  const mine = kept && draft.saved?.dirty && draft.saved.ws === ws && draft.saved.id === id;
  if (ws) selectWorkspace(ws);
  if (ws && id && !mine) {
    try { await openProject(ws, id); return watch(); } catch (e) { say(e instanceof Error ? e.message : 'The project could not be opened.', 'error'); }
  }
  const notice = get().notice;
  if (kept && (!ws || !id || mine)) { sent = new Set(); put(kept.doc, draft.arts, draft.saved, kept.lost); } else load(docNow(), {}, null);
  if (notice) set({ notice });
  watch();
  if (get().saved?.dirty) later();
}
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  useStudio.subscribe((s, was) => {
    if (s.history.now === was.history.now) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => void draftNow(), 400);
    // another project was opened, rather than this one changed
    if (!s.saved || s.saved !== was.saved) return;
    if (!s.saved.dirty) set({ saved: { ...s.saved, dirty: true } });
    if (!saving && s.saveState !== 'conflict') later();
  });
  addEventListener('pagehide', () => void draftNow());
}
