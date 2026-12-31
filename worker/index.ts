import { handleProjects, type ProjectStore } from './projects';

/** The slice of an R2 bucket that is used here. */
interface Bucket {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; etag: string } | null>;
  put(key: string, value: ArrayBuffer | string, options?: { onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string }; httpMetadata?: { contentType: string } }): Promise<{ etag: string } | null>;
  delete(keys: string[]): Promise<unknown>;
  list(options: { prefix: string; cursor?: string }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }>;
}
interface Fetcher { fetch(req: Request): Promise<Response> }
interface Env { FILES: Bucket; ASSETS: Fetcher; /** the shared pen store, which checks for itself who is asking */ PEN_STORE?: Fetcher }

export function r2Store(bucket: Bucket): ProjectStore {
  return {
    get: async (key) => { const o = await bucket.get(key); return o && { body: await o.arrayBuffer(), etag: o.etag }; },
    put: (key, body, ifEtag) => bucket.put(key, body, { httpMetadata: { contentType: 'application/json' }, ...(ifEtag === undefined ? {} : { onlyIf: ifEtag === null ? { etagDoesNotMatch: '*' } : { etagMatches: ifEtag } }) }),
    delete: async (keys) => { for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000)); },
    list: async (prefix) => {
      const keys: string[] = [];
      let cursor: string | undefined;
      do { const r = await bucket.list({ prefix, ...(cursor ? { cursor } : {}) }); keys.push(...r.objects.map((o) => o.key)); cursor = r.truncated ? r.cursor : undefined; } while (cursor);
      return keys;
    },
  };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    // passed on unchanged: the Access token and the Origin go with it
    if (path === '/api/pens' || path.startsWith('/api/pens/')) return env.PEN_STORE ? env.PEN_STORE.fetch(req) : Response.json({ error: 'No pen store.' }, { status: 503 });
    if (path.startsWith('/api/')) return (await handleProjects(req, r2Store(env.FILES))) ?? Response.json({ error: 'not found' }, { status: 404 });
    return env.ASSETS.fetch(req);
  },
};
