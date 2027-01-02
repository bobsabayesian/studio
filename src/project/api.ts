import type { Art, Arts, Doc } from '../doc/types';
import { allLayers } from '../doc/tree';
import { cleanArt } from '../import/svg';
import type { ImageRef } from '../tools/contract';
import { toolById } from '../tools/registry';

export interface Listed { id: string; name: string; savedAt: string }
export class SaveError extends Error { constructor(message: string, readonly kind: 'conflict' | 'gone' | 'offline' | 'refused') { super(message); } }
type Fetch = typeof fetch;

async function ask(f: Fetch, path: string, init?: RequestInit): Promise<Response> {
  let r: Response;
  try { r = await f(`/api/workspace/${path}`, init); } catch { throw new SaveError('The server could not be reached.', 'offline'); }
  if (r.ok) return r;
  const said = ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `The server refused (${r.status}).`;
  throw new SaveError(said, r.status === 412 ? 'conflict' : r.status === 404 ? 'gone' : r.status >= 500 ? 'offline' : 'refused');
}
const JSON_TYPE = { 'content-type': 'application/json' };

/** The stored files a project needs: imported artwork, and pictures among tools' settings. */
export const artIds = (doc: Doc): string[] => [...new Set(doc.pages.flatMap((p) => allLayers(p.layers)).flatMap((l) => {
  if (l.kind === 'art' || l.kind === 'reference') return [l.artId];
  if (l.kind === 'folder' || l.kind === 'drawing') return [];
  return Object.entries(toolById(l.tool)?.params ?? {}).flatMap(([k, p]) => { const id = p.type === 'image' ? (l.params[k] as ImageRef | undefined)?.artId : undefined; return id ? [id] : []; });
}))];
export const listSaved = async (ws: string, f: Fetch = fetch): Promise<Listed[]> => ((await (await ask(f, ws)).json()) as { projects: Listed[] }).projects;
export const deleteSaved = async (ws: string, id: string, f: Fetch = fetch): Promise<void> => { await ask(f, `${ws}/${id}`, { method: 'DELETE' }); };

/** Save, naming the version this was made from (null for a new project). Returns the new version. */
export async function saveDoc(ws: string, id: string, doc: Doc, version: string | null, f: Fetch = fetch): Promise<string> {
  const r = await ask(f, `${ws}/${id}`, { method: 'PUT', headers: { ...JSON_TYPE, ...(version === null ? { 'if-none-match': '*' } : { 'if-match': version }) }, body: JSON.stringify(doc) });
  return r.headers.get('etag') ?? '';
}
/** Artwork the project uses and the server does not have yet. The server drops what a saved project no longer uses, and so does `sent`. */
export async function sendArts(ws: string, id: string, doc: Doc, arts: Arts, sent: Set<string>, f: Fetch = fetch): Promise<void> {
  const used = artIds(doc);
  for (const a of [...sent]) if (!used.includes(a)) sent.delete(a);
  for (const a of used) {
    if (sent.has(a) || !arts[a]) continue;
    await ask(f, `${ws}/${id}/art/${a}`, { method: 'PUT', headers: JSON_TYPE, body: JSON.stringify(arts[a]) });
    sent.add(a);
  }
}
/** A saved project with its artwork. Artwork that cannot be read is left out: its layer says so. */
export async function openSaved(ws: string, id: string, f: Fetch = fetch): Promise<{ raw: unknown; version: string; art: (ids: string[]) => Promise<Arts> }> {
  const r = await ask(f, `${ws}/${id}`);
  return {
    raw: await r.json(), version: r.headers.get('etag') ?? '',
    art: async (ids) => Object.fromEntries((await Promise.all(ids.map(async (a): Promise<[string, Art][]> => {
      try { const art = cleanArt(await (await ask(f, `${ws}/${id}/art/${a}`)).json()); return art ? [[a, art]] : []; } catch (e) { if (e instanceof SaveError && e.kind === 'offline') throw e; return []; }
    }))).flat()),
  };
}
