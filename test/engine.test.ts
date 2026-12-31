import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newDoc, toolLayer } from '../src/doc/types';
import { Engine, type MakePort } from '../src/engine/client';
import { Core } from '../src/engine/core';
import type { Drawing, Request, Response } from '../src/engine/protocol';

const drawing: Drawing = { plot: [], counts: { paths: 0, points: 0, lifts: 0, lengthMm: 0 }, errors: {}, bounds: {}, ms: 1 };
function setup() {
  const ports: { sent: Request[]; reply: (r: Response) => void; ended: boolean }[] = [];
  const make: MakePort = (reply) => { const p = { sent: [] as Request[], reply, ended: false }; ports.push(p); return { post: (q) => p.sent.push(q), end: () => { p.ended = true; } }; };
  const shown: string[] = [], busy: boolean[] = [];
  const engine = new Engine({ drawn: (_, d) => shown.push(d.name), failed: () => shown.push('failed'), busy: (b) => busy.push(b) }, make);
  return { ports, shown, busy, engine };
}
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('draws one at a time and skips to the newest', () => {
  const { ports: [p], shown, engine } = setup();
  for (const n of ['a', 'b', 'c']) engine.draw(newDoc(n));
  expect(p!.sent.map((q) => q.type)).toEqual(['draw']);
  p!.reply({ type: 'drawn', job: 1, drawing });
  p!.reply({ type: 'drawn', job: 2, drawing });
  expect(shown).toEqual(['a', 'c']);
});
it('asks slow work to stop, then replaces a worker that does not answer', () => {
  const { ports, engine } = setup();
  engine.addArt({ x: { widthMm: 1, heightMm: 1, shapes: [] } });
  engine.draw(newDoc('slow')); engine.draw(newDoc('new'));
  vi.advanceTimersByTime(600);
  expect(ports[0]!.sent.at(-1)).toEqual({ type: 'stop', job: 1 });
  vi.advanceTimersByTime(3000);
  expect(ports[0]!.ended).toBe(true);
  // the new worker is given the artwork again, and only the newest document
  expect(ports[1]!.sent.map((q) => (q.type === 'draw' ? q.doc.name : q.type))).toEqual(['art', 'new']);
});
it('can be cancelled, and works afterwards', async () => {
  const { ports, busy, shown, engine } = setup();
  engine.draw(newDoc('endless'));
  const settled = engine.settled();
  engine.cancel();
  await settled;
  expect(busy.at(-1)).toBe(false);
  ports[0]!.reply({ type: 'drawn', job: 1, drawing });
  expect(shown).toEqual([]);
  engine.draw(newDoc('next'));
  ports[1]!.reply({ type: 'drawn', job: 2, drawing });
  expect(shown).toEqual(['next']);
});
it('a real drawing stops between layers when asked', async () => {
  vi.useRealTimers();
  const doc = newDoc(), pens = doc.pens;
  for (let i = 0; i < 30; i++) { const l = toolLayer('circle-packing', pens, i); if ('params' in l) l.params.min = 0.5; doc.pages[0]!.layers.push(l); }
  const reply = await new Promise<Response>((ok) => { const c = new Core((r) => ok(r)); c.handle({ type: 'draw', job: 1, doc }); c.handle({ type: 'stop', job: 1 }); });
  expect(reply.type).toBe('stopped');
}, 20_000);
