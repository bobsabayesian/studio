/**
 * Saved projects, kept in a visitor's workspace. After moire's worker/projects.ts, with two differences: artwork is kept
 * in files of its own, and a save says which version it was made from, so two devices cannot overwrite each other.
 *
 * A workspace is a random code made by the browser. The code is the only key: anyone who has it can see and change that
 * workspace's projects, and nobody can list workspaces, so it is long enough not to be guessed (10 characters from 32).
 */

export interface Found { body: ArrayBuffer; etag: string }
export interface ProjectStore {
  get(key: string): Promise<Found | null>;
  /** `ifEtag`: write only over that version; null: only if there is nothing yet. Returns the new version, or null when it was not written. */
  put(key: string, body: ArrayBuffer | string, ifEtag?: string | null): Promise<{ etag: string } | null>;
  delete(keys: string[]): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

/** No 0, O, 1 or I, so a code can be read out loud. */
export const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE = /^[23456789A-HJ-NP-Z]{5}-[23456789A-HJ-NP-Z]{5}$/;
const ID = /^[0-9a-f]{10}$/;
const ART = /^[0-9a-f]{32}$/;

export const MAX_DOC_BYTES = 2 * 1024 * 1024;
export const MAX_ART_BYTES = 40 * 1024 * 1024;
export const MAX_PROJECTS = 100;
export const MAX_ARTS = 30;
/** Every project's keys start with this: the bucket is shared with other apps. */
export const PREFIX = 'studio/projects/';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

export function newCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const c = [...random(10)].map((b) => CODE_ALPHABET[b % 32]!).join(''); // 256 is a whole number of 32s: no bias
  return `${c.slice(0, 5)}-${c.slice(5)}`;
}
/** What someone typed as the canonical code (case, spaces and the dash do not matter), or null when it cannot be one. */
export function cleanCode(raw: string): string | null {
  const s = raw.replace(/[\s-]+/g, '').toUpperCase(), dashed = `${s.slice(0, 5)}-${s.slice(5)}`;
  return CODE.test(dashed) ? dashed : null;
}

interface Meta { name: string; savedAt: string }

/**
 *   GET    /api/workspace/<code>                 -> { projects: [{ id, name, savedAt }] }, newest first
 *   GET    /api/workspace/<code>/<id>            -> the project, with its version in ETag
 *   PUT    /api/workspace/<code>/<id>            If-None-Match: * (new) or If-Match: "<version>"  -> { ok }, ETag; 412 when it was saved elsewhere since
 *   DELETE /api/workspace/<code>/<id>
 *   GET, PUT /api/workspace/<code>/<id>/art/<hash>
 */
export async function handleProjects(req: Request, store: ProjectStore, now = Date.now()): Promise<Response | null> {
  const path = new URL(req.url).pathname;
  if (!path.startsWith('/api/workspace/')) return null;
  const [code = '', id, art, hash, ...extra] = path.slice('/api/workspace/'.length).replace(/\/$/, '').split('/');
  let ws: string | null = null;
  try { ws = cleanCode(decodeURIComponent(code)); } catch { /* not a code */ }
  if (!ws) return json(400, { error: 'That is not a workspace code.' });
  if (id === undefined) return req.method === 'GET' ? json(200, { projects: await listProjects(store, ws) }) : json(405, { error: 'GET only' });
  if (!ID.test(id) || extra.length || (art !== undefined && (art !== 'art' || !ART.test(hash ?? '')))) return json(400, { error: 'bad address' });
  const base = `${PREFIX}${ws}/${id}/`;

  if (art !== undefined) {
    if (req.method === 'GET') {
      const f = await store.get(`${base}art/${hash}`);
      return f ? new Response(f.body, { headers: { 'content-type': 'application/json', 'cache-control': 'private, max-age=31536000, immutable' } }) : json(404, { error: 'This artwork is missing.' });
    }
    if (req.method !== 'PUT') return json(405, { error: 'method not allowed' });
    const body = await readBody(req, MAX_ART_BYTES);
    if (body instanceof Response) return body;
    if (!(await store.get(`${base}doc.json`))) return json(404, { error: 'Save the project first.' });
    const have = await store.list(`${base}art/`);
    if (!have.includes(`${base}art/${hash}`) && have.length >= MAX_ARTS) return json(409, { error: `A project holds at most ${MAX_ARTS} imported files.` });
    await store.put(`${base}art/${hash}`, body);
    return json(200, { ok: true });
  }

  if (req.method === 'GET') {
    const f = await store.get(`${base}doc.json`);
    return f ? new Response(f.body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', etag: `"${f.etag}"` } }) : json(404, { error: 'There is no such project.' });
  }
  if (req.method === 'DELETE') {
    await store.delete(await store.list(base));
    return json(200, { ok: true });
  }
  if (req.method !== 'PUT') return json(405, { error: 'method not allowed' });

  const match = req.headers.get('if-match'), fresh = req.headers.get('if-none-match') === '*';
  if (!match && !fresh) return json(428, { error: 'Say which version this replaces.' });
  const body = await readBody(req, MAX_DOC_BYTES);
  if (body instanceof Response) return body;
  const text = new TextDecoder().decode(body);
  let name: unknown;
  try { const d = JSON.parse(text) as { format?: unknown; name?: unknown }; if (d.format !== 'studio') throw new Error(); name = d.name; } catch { return json(400, { error: 'That is not a Studio project.' }); }
  if (fresh && (await listProjects(store, ws)).length >= MAX_PROJECTS) return json(409, { error: `A workspace holds at most ${MAX_PROJECTS} projects. Delete one first.` });
  const done = await store.put(`${base}doc.json`, body, fresh ? null : match!.replace(/^(W\/)?"|"$/g, ''));
  if (!done) return json(412, { error: 'This project was changed on another device.' });
  const meta: Meta = { name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Untitled', savedAt: new Date(now).toISOString() };
  await store.put(`${base}meta.json`, JSON.stringify(meta));
  // artwork no layer uses any more goes; undoing its removal sends it again
  const used = new Set([...text.matchAll(/"artId":"([0-9a-f]{32})"/g)].map((m) => `${base}art/${m[1]}`));
  const old = (await store.list(`${base}art/`)).filter((k) => !used.has(k));
  if (old.length) await store.delete(old);
  return json(200, { ok: true }, { etag: `"${done.etag}"` });
}

async function readBody(req: Request, max: number): Promise<ArrayBuffer | Response> {
  if (!(req.headers.get('content-type') ?? '').startsWith('application/json')) return json(415, { error: 'JSON only' });
  const tooBig = () => json(413, { error: 'This is too large to save.' });
  if (Number(req.headers.get('content-length') ?? 0) > max) return tooBig();
  const body = await req.arrayBuffer();
  return body.byteLength > max ? tooBig() : body;
}

async function listProjects(store: ProjectStore, ws: string): Promise<({ id: string } & Meta)[]> {
  const prefix = `${PREFIX}${ws}/`;
  const keys = (await store.list(prefix)).filter((k) => k.endsWith('/meta.json'));
  const all = await Promise.all(keys.map(async (k) => {
    try { const m = JSON.parse(new TextDecoder().decode((await store.get(k))!.body)) as Meta; return [{ id: k.slice(prefix.length).split('/')[0]!, name: m.name, savedAt: m.savedAt }]; } catch { return []; } // a damaged entry is left out
  }));
  return all.flat().sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
}
