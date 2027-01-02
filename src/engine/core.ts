import type { Arts, Doc } from '../doc/types';
import { layerAt } from '../draw/hit';
import { shapesFrom } from '../draw/fromLines';
import { ToolError, type Path } from '../geo/paths';
import { Cache, evaluatePage, Stopped, type Evaluated } from './evaluate';
import { countPlot, packPlot } from './plot';
import type { Request, Response, Turned } from './protocol';

/** The drawing side: holds artwork and what layers drew before. Runs in a Web Worker, or on the page where there is none. */
export class Core {
  private arts: Arts = {};
  private cache = new Cache();
  private parts: { id: string; paths: Path[] }[] = [];
  private made: Evaluated['made'] = new Map();
  private under: Record<string, string[]> = {};
  private stopped = new Set<number>();
  constructor(private reply: (r: Response, move: Transferable[]) => void) {}

  handle(q: Request) {
    if (q.type === 'art') this.arts[q.id] = q.art;
    else if (q.type === 'stop') this.stopped.add(q.job);
    else if (q.type === 'pick') this.reply({ type: 'picked', ask: q.ask, id: layerAt(this.parts, q.at, q.reach) }, []);
    else if (q.type === 'shapes') this.reply({ type: 'turned', ask: q.ask, turned: this.turn(q.id) }, []);
    else void this.draw(q.job, q.doc);
  }
  /** What a layer drew, as shapes. A modifier's drawing stands for the layers it changed as well. */
  private turn(id: string): Turned {
    const paths = this.made.get(id)?.paths, from = (k: string): string[] => [k, ...(this.under[k] ?? []).flatMap(from)];
    if (!paths?.length) return { error: 'This layer draws nothing now, so there is nothing to turn into a drawing.' };
    try { return { shapes: shapesFrom(paths), from: from(id) }; } catch (e) { if (!(e instanceof ToolError)) console.error(e); return { error: e instanceof ToolError ? e.message : 'This layer could not be turned into a drawing.' }; }
  }
  private async draw(job: number, doc: Doc) {
    const from = performance.now();
    let looked = from;
    try {
      const { paths, errors, bounds, parts, made, under } = await evaluatePage(doc, doc.pages[0]!, this.arts, this.cache, {
        // now and then let messages in, to hear whether this is still wanted
        stop: async () => { if (performance.now() - looked > 50) { await new Promise((r) => setTimeout(r)); looked = performance.now(); } return this.stopped.has(job); },
      });
      this.parts = parts; this.made = made; this.under = under;
      const plot = packPlot(paths, doc.pens);
      this.reply({ type: 'drawn', job, drawing: { plot, counts: countPlot(paths), errors, bounds, ms: performance.now() - from } }, plot.flatMap((p) => [p.xy.buffer, p.starts.buffer, p.closed.buffer]));
    } catch (e) {
      this.reply(e instanceof Stopped ? { type: 'stopped', job } : { type: 'failed', job, message: 'The drawing could not be made.' }, []);
      if (!(e instanceof Stopped)) console.error(e);
    }
    this.stopped.delete(job);
  }
}
