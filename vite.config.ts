import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { handleProjects, type ProjectStore } from './worker/projects.ts';

const at = (key: string) => join('.dev-store', key);
const etag = (b: Uint8Array) => createHash('md5').update(b).digest('hex');
/** Under `npm run dev`, the Worker's own handler answers /api/*, keeping files in ./.dev-store instead of R2. */
const disk: ProjectStore = {
  get: async (key) => { try { const b = await readFile(at(key)); return { body: new Uint8Array(b).buffer as ArrayBuffer, etag: etag(b) }; } catch { return null; } },
  put: async (key, body, ifEtag) => {
    const now = await disk.get(key);
    if (ifEtag !== undefined && (now?.etag ?? null) !== ifEtag) return null;
    const b = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body);
    await mkdir(dirname(at(key)), { recursive: true });
    await writeFile(at(key), b);
    return { etag: etag(b) };
  },
  delete: async (keys) => { for (const k of keys) await rm(at(k), { force: true }); },
  list: async (prefix) => {
    const walk = async (d: string): Promise<string[]> => (await Promise.all((await readdir(at(d), { withFileTypes: true }).catch(() => [])).map((e) => (e.isDirectory() ? walk(`${d}${e.name}/`) : [`${d}${e.name}`])))).flat();
    return walk(prefix);
  },
};
const devApi: Plugin = {
  name: 'dev-api',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/api/')) return next();
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = req.method === 'GET' || req.method === 'HEAD' ? {} : { body: Buffer.concat(chunks) };
      const out = (await handleProjects(new Request(`http://localhost${req.url}`, { method: req.method!, headers: req.headers as Record<string, string>, ...body }), disk)) ?? new Response('{"error":"not here"}', { status: 404 });
      res.statusCode = out.status;
      out.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await out.arrayBuffer()));
    });
  },
};

export default defineConfig({
  plugins: [react(), devApi],
  worker: { format: 'es' },
  test: { include: ['test/**/*.test.{ts,tsx}'] },
});
