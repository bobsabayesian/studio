import { describe, expect, it } from 'vitest';
import worker, { r2Store } from '../worker/index';
import { cleanCode, handleProjects, MAX_DOC_BYTES, MAX_PROJECTS, newCode, type ProjectStore } from '../worker/projects';
import { listWorkspaces, myWorkspace, nameWorkspace, selectWorkspace } from '../src/project/workspaces';

const WS = 'K7M2P-9QXAR', ID = '0123456789', HASH = 'a'.repeat(32), HASH2 = 'b'.repeat(32);
function memory(): ProjectStore & { files: Map<string, { body: ArrayBuffer; etag: string }> } {
  const files = new Map<string, { body: ArrayBuffer; etag: string }>();
  let n = 0;
  return {
    files,
    get: async (k) => files.get(k) ?? null,
    put: async (k, body, ifEtag) => { if (ifEtag !== undefined && (files.get(k)?.etag ?? null) !== ifEtag) return null; const f = { body: typeof body === 'string' ? (new TextEncoder().encode(body).buffer as ArrayBuffer) : body, etag: `v${++n}` }; files.set(k, f); return f; },
    delete: async (keys) => { for (const k of keys) files.delete(k); },
    list: async (p) => [...files.keys()].filter((k) => k.startsWith(p)),
  };
}
const call = async (s: ProjectStore, method: string, path: string, body?: unknown, headers: Record<string, string> = {}, now?: number) =>
  (await handleProjects(new Request(`http://x/api/workspace/${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), s, now))!;
const doc = (name: string, ...arts: string[]) => ({ format: 'studio', name, pages: [{ layers: arts.map((artId) => ({ artId })) }] });
const NEW = { 'if-none-match': '*' };

describe('codes', () => {
  it('are random, and read the way people type them', () => {
    expect(new Set(Array.from({ length: 200 }, () => newCode())).size).toBe(200);
    for (let i = 0; i < 50; i++) { const c = newCode(); expect(cleanCode(c)).toBe(c); }
    expect(cleanCode(' k7m2p 9qxar')).toBe(WS);
    for (const bad of ['', 'K7M2P', 'K7M2P-9QXA0', 'K7M2P-9QXARR', '../../etc']) expect(cleanCode(bad)).toBeNull();
  });
  it('a browser keeps its workspaces', () => {
    const m = new Map<string, string>(), s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    const mine = myWorkspace(s); expect(myWorkspace(s)).toBe(mine);
    selectWorkspace(WS, s); nameWorkspace(WS, 'Shared', s);
    expect(listWorkspaces(s)).toEqual([{ code: mine, nick: '' }, { code: WS, nick: 'Shared' }]); expect(myWorkspace(s)).toBe(WS);
    expect([...m.keys()].every((k) => k.startsWith('studio.'))).toBe(true);
  });
});

describe('projects', () => {
  it('are saved, listed newest first, read back and deleted', async () => {
    const s = memory();
    expect((await call(s, 'PUT', `${WS}/${ID}`, doc('One'), NEW, 1000)).status).toBe(200);
    await call(s, 'PUT', `${WS}/${ID.replace('0', 'f')}`, doc('Two'), NEW, 2000);
    expect((await (await call(s, 'GET', WS)).json()).projects.map((p: { name: string }) => p.name)).toEqual(['Two', 'One']);
    expect((await (await call(s, 'GET', `${WS}/${ID}`)).json()).name).toBe('One');
    expect((await (await call(s, 'GET', 'K7M2P-9QXAS')).json()).projects).toEqual([]);
    await call(s, 'PUT', `${WS}/${ID}/art/${HASH}`, {}); await call(s, 'DELETE', `${WS}/${ID}`);
    expect([...s.files.keys()].some((k) => k.includes(ID))).toBe(false); expect((await call(s, 'GET', `${WS}/${ID}`)).status).toBe(404);
    expect([...s.files.keys()].every((k) => k.startsWith('studio/'))).toBe(true);
  });
  it('a device that is behind cannot overwrite the other', async () => {
    const s = memory(), v1 = (await call(s, 'PUT', `${WS}/${ID}`, doc('One'), NEW)).headers.get('etag')!;
    const v2 = (await call(s, 'PUT', `${WS}/${ID}`, doc('From A'), { 'if-match': v1 })).headers.get('etag')!;
    expect((await call(s, 'PUT', `${WS}/${ID}`, doc('From B'), { 'if-match': v1 })).status).toBe(412);
    expect((await call(s, 'PUT', `${WS}/${ID}`, doc('From C'), NEW)).status).toBe(412);
    expect((await call(s, 'PUT', `${WS}/${ID}`, doc('From D'))).status).toBe(428);
    const now = await call(s, 'GET', `${WS}/${ID}`); expect((await now.clone().json()).name).toBe('From A'); expect(now.headers.get('etag')).toBe(v2);
  });
  it('artwork is kept while a layer uses it', async () => {
    const s = memory();
    expect((await call(s, 'PUT', `${WS}/${ID}/art/${HASH}`, { a: 1 })).status).toBe(404); // no project yet
    const v = (await call(s, 'PUT', `${WS}/${ID}`, doc('One', HASH, HASH2), NEW)).headers.get('etag')!;
    await call(s, 'PUT', `${WS}/${ID}/art/${HASH}`, { a: 1 }); await call(s, 'PUT', `${WS}/${ID}/art/${HASH2}`, { a: 2 });
    await call(s, 'PUT', `${WS}/${ID}`, doc('One', HASH2), { 'if-match': v });
    expect((await call(s, 'GET', `${WS}/${ID}/art/${HASH}`)).status).toBe(404); expect(await (await call(s, 'GET', `${WS}/${ID}/art/${HASH2}`)).json()).toEqual({ a: 2 });
  });
  it('so are pictures that tools use', async () => {
    const s = memory(), d = { format: 'studio', name: 'P', pages: [{ layers: [{ kind: 'modifier', params: { picture: { artId: HASH } } }] }] }, v = (await call(s, 'PUT', `${WS}/${ID}`, d, NEW)).headers.get('etag')!;
    await call(s, 'PUT', `${WS}/${ID}/art/${HASH}`, { a: 1 }); await call(s, 'PUT', `${WS}/${ID}`, { ...d, name: 'Q' }, { 'if-match': v });
    expect((await call(s, 'GET', `${WS}/${ID}/art/${HASH}`)).status).toBe(200);
  });
  it('refuses bad addresses, content and sizes', async () => {
    const s = memory(), status = async (...a: Parameters<typeof call> extends [unknown, ...infer R] ? R : never) => (await call(s, ...a)).status;
    expect(await status('GET', 'nope')).toBe(400); expect(await status('GET', '%E0%A4%A')).toBe(400); expect(await status('GET', `${WS}/..%2f..`)).toBe(400); expect(await status('GET', `${WS}/${ID}/art/x`)).toBe(400);
    expect(await status('PUT', `${WS}/${ID}`, 'not json', NEW)).toBe(400); expect(await status('PUT', `${WS}/${ID}`, { format: 'other' }, NEW)).toBe(400);
    expect(await status('PUT', `${WS}/${ID}`, JSON.stringify(doc('x'.repeat(MAX_DOC_BYTES))), NEW)).toBe(413); expect(await status('PUT', `${WS}/${ID}`, doc('x'), { ...NEW, 'content-type': 'text/html' })).toBe(415);
    expect(await status('POST', WS)).toBe(405); expect(s.files.size).toBe(0);
  });
  it('a workspace has a limit', async () => {
    const s = memory();
    for (let i = 0; i < MAX_PROJECTS; i++) await call(s, 'PUT', `${WS}/${i.toString(16).padStart(10, '0')}`, doc('p'), NEW);
    expect((await call(s, 'PUT', `${WS}/ffffffffff`, doc('one too many'), NEW)).status).toBe(409);
  }, 20000);
});

it('the Worker passes pens on, and other addresses to the site', async () => {
  const to = (name: string) => ({ fetch: async (r: Request) => new Response(`${name} ${new URL(r.url).pathname}`) }), env = { ASSETS: to('site'), PEN_STORE: to('pens'), FILES: {} as never };
  const get = async (p: string, e: object = env) => worker.fetch(new Request(`http://x${p}`), e as never);
  expect(await (await get('/api/pens/x')).text()).toBe('pens /api/pens/x'); expect(await (await get('/')).text()).toBe('site /'); expect((await get('/api/other')).status).toBe(404); expect((await get('/api/pens', { ...env, PEN_STORE: undefined })).status).toBe(503);
});
it('asks R2 to check the version itself', async () => {
  const seen: unknown[] = [], b = r2Store({ put: async (_k: string, _v: unknown, o: { onlyIf?: unknown }) => { seen.push(o.onlyIf); return null; } } as never);
  await b.put('k', '', null); await b.put('k', '', 'v1'); await b.put('k', '');
  expect(seen).toEqual([{ etagDoesNotMatch: '*' }, { etagMatches: 'v1' }, undefined]);
});
