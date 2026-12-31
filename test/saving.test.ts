import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newDoc } from '../src/doc/types';
import { handleProjects, type ProjectStore } from '../worker/projects';

const kept = new Map<string, unknown>();
vi.mock('../src/project/draft', () => ({ readDraft: async () => kept.get('draft'), keepDraft: async (d: unknown) => { kept.set('draft', structuredClone(d)); } }));

function store(): ProjectStore {
  const files = new Map<string, { body: ArrayBuffer; etag: string }>();
  let n = 0;
  return {
    get: async (k) => files.get(k) ?? null,
    put: async (k, body, if_) => { if (if_ !== undefined && (files.get(k)?.etag ?? null) !== if_) return null; const etag = `v${++n}`; files.set(k, { body: typeof body === 'string' ? new TextEncoder().encode(body).buffer as ArrayBuffer : body, etag }); return { etag }; },
    delete: async (ks) => { for (const k of ks) files.delete(k); }, list: async (p) => [...files.keys()].filter((k) => k.startsWith(p)),
  } as ProjectStore;
}
let online = true;
async function open() {
  vi.resetModules();
  return { ...(await import('../src/ui/store')), ...(await import('../src/ui/saving')) };
}
beforeEach(() => {
  kept.clear(); online = true;
  const s = store(), local = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v) });
  vi.stubGlobal('location', { hash: '', pathname: '/', origin: 'http://x' });
  vi.stubGlobal('history', { replaceState: (_: unknown, __: string, to: string) => { location.hash = to.includes('#') ? to.slice(to.indexOf('#')) : ''; } });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => { if (!online) throw new TypeError('offline'); return (await handleProjects(new Request(`http://x${path}`, init), s))!; });
});
afterEach(() => void vi.unstubAllGlobals());
const until = (f: () => boolean) => vi.waitFor(() => expect(f()).toBe(true), { timeout: 5000 });

it('saves by itself after a change, and opens the same again from its link', async () => {
  const a = await open();
  await a.start();
  await a.saveAsNew('Piece');
  a.addTool('spirograph');
  expect(a.useStudio.getState().saveState).toBe('waiting');
  await until(() => a.useStudio.getState().saveState === 'saved');
  expect(a.useStudio.getState().saved!.dirty).toBe(false);
  kept.clear();
  const b = await open();
  await b.start();
  expect(b.docNow()).toEqual(a.docNow());
});
it('does not overwrite what another device saved', async () => {
  const a = await open(); await a.start(); await a.saveAsNew('Piece');
  const b = await open(); kept.clear(); await b.start();
  b.addTool('truchet'); await b.saveNow();
  a.addTool('spirograph'); await a.saveNow();
  expect(a.useStudio.getState().saveState).toBe('conflict');
  a.addTool('lens');
  expect(a.useStudio.getState().saveState).toBe('conflict');
  await a.saveAsNew('Piece (mine)');
  expect(a.useStudio.getState().saveState).toBe('saved');
  const { ws, id } = b.useStudio.getState().saved!;
  await a.openProject(ws, id);
  expect(a.pageNow().layers.map((l) => l.name)).toEqual(['Truchet Tiles']);
});
it('keeps unsaved changes across a reload while offline', async () => {
  const a = await open(); await a.start(); await a.saveAsNew('Piece');
  online = false;
  a.addTool('spirograph'); await a.saveNow();
  expect(a.useStudio.getState().saveState).toBe('offline');
  online = true;
  const b = await open(); await b.start();
  expect(b.pageNow().layers).toHaveLength(1);
  await until(() => b.useStudio.getState().saveState === 'saved');
});
it('a saved project that is opened is not saved again until it changes', async () => {
  const a = await open(); await a.start(); await a.saveAsNew('Piece');
  const { ws, id, version } = a.useStudio.getState().saved!;
  a.load(newDoc(), {}, null); await a.openProject(ws, id);
  await a.settle();
  expect(a.useStudio.getState().saved).toEqual({ ws, id, version, dirty: false });
});
