import type { Arts, Doc } from '../doc/types';
import type { XY } from '../geo/paths';
import { Core } from './core';
import type { Drawing, Request, Response, Turned } from './protocol';

/** A drawing under way this long is asked to stop between layers when a newer one is wanted. */
const PATIENCE_MS = 500;
/** One stuck inside a single layer this long is ended, and the worker started again. */
const RESTART_MS = 3000;

export interface Port { post(q: Request): void; end(): void }
export type MakePort = (onReply: (r: Response) => void) => Port;
export const workerPort: MakePort = (onReply) => {
  if (typeof Worker === 'undefined') { const c = new Core((r) => onReply(r)); return { post: (q) => c.handle(q), end: () => {} }; }
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<Response>) => onReply(e.data);
  return { post: (q) => w.postMessage(q), end: () => { w.onmessage = null; w.terminate(); } };
};

interface Hooks { drawn(d: Drawing, doc: Doc): void; failed(message: string): void; busy(on: boolean): void }

/** The page's side of drawing. One drawing at a time; while it runs, only the newest request waits. */
export class Engine {
  private port: Port;
  private job = 0;
  private running: { job: number; doc: Doc; timers: ReturnType<typeof setTimeout>[] } | null = null;
  private next: Doc | null = null;
  private arts: Arts = {};
  private waiting: (() => void)[] = [];
  private asked = new Map<number, (id: string | null) => void>();
  private turning = new Map<number, (t: Turned) => void>();
  private asks = 0;
  restarts = 0;

  constructor(private hooks: Hooks, private make: MakePort = workerPort) { this.port = this.start(); }

  private start(): Port { return this.make((r) => this.answer(r)); }

  addArt(arts: Arts) {
    for (const [id, art] of Object.entries(arts)) if (!this.arts[id] && !art.photo) { this.arts[id] = art; this.port.post({ type: 'art', id, art }); }
  }
  draw(doc: Doc) {
    if (!this.running) { this.begin(doc); return; }
    const first = !this.next;
    this.next = doc;
    if (!first) return;
    const { job, timers } = this.running;
    timers.push(setTimeout(() => this.port.post({ type: 'stop', job }), PATIENCE_MS), setTimeout(() => this.restart(), RESTART_MS));
  }
  /** Give up on what is being drawn now (the last drawing stays on the page). */
  cancel() { if (this.running) { this.next = null; this.restart(); } }
  /** The layer whose line is nearest to a place on the page, if one is within `reach` mm. */
  pick(at: XY, reach: number): Promise<string | null> { return new Promise((r) => { this.asked.set(++this.asks, r); this.port.post({ type: 'pick', ask: this.asks, at, reach }); }); }
  /** What a layer drew last, as shapes that can be edited. */
  shapes(id: string): Promise<Turned> { return new Promise((r) => { this.turning.set(++this.asks, r); this.port.post({ type: 'shapes', ask: this.asks, id }); }); }
  /** Resolves when nothing is being drawn. */
  settled(): Promise<void> { return this.running ? new Promise((r) => this.waiting.push(r)) : Promise.resolve(); }

  private begin(doc: Doc) {
    this.running = { job: ++this.job, doc, timers: [] };
    this.next = null;
    this.hooks.busy(true);
    this.port.post({ type: 'draw', job: this.job, doc });
  }
  private restart() {
    this.port.end();
    this.restarts++;
    for (const r of this.asked.values()) r(null);
    this.asked.clear();
    for (const r of this.turning.values()) r({ error: 'The drawing was stopped. Try again.' });
    this.turning.clear();
    this.port = this.start();
    for (const [id, art] of Object.entries(this.arts)) this.port.post({ type: 'art', id, art });
    this.finish();
  }
  private finish() {
    for (const t of this.running?.timers ?? []) clearTimeout(t);
    this.running = null;
    if (this.next) { this.begin(this.next); return; }
    this.hooks.busy(false);
    for (const w of this.waiting.splice(0)) w();
  }
  private answer(r: Response) {
    if (r.type === 'picked') { this.asked.get(r.ask)?.(r.id); this.asked.delete(r.ask); return; }
    if (r.type === 'turned') { this.turning.get(r.ask)?.(r.turned); this.turning.delete(r.ask); return; }
    if (r.job !== this.running?.job) return;
    if (r.type === 'drawn') this.hooks.drawn(r.drawing, this.running.doc);
    else if (r.type === 'failed') this.hooks.failed(r.message);
    this.finish();
  }
}
