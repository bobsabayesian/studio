// @vitest-environment jsdom
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { newDoc, newId, HOME } from '../src/doc/types';
import { evaluatePage } from '../src/engine/evaluate';
import { writeSvg } from '../src/export/svg';
import { importSvg } from '../src/import/svg';
it('real', async () => {
  for (const [i, f] of process.env.FILES!.split('|').entries()) {
    const t0 = performance.now(), r = importSvg(readFileSync(f, 'utf8')), t1 = performance.now(), d = newDoc();
    d.pens = r.colors.map((c, k) => ({ id: `p${k}`, name: `P${k}`, color: c.color, widthMm: 0.3 }));
    Object.assign(d.pages[0]!, { widthMm: r.art.widthMm, heightMm: r.art.heightMm, cropToMargins: false, layers: [{ id: newId(), name: 'a', kind: 'art', artId: 'a', place: HOME, pens: Object.fromEntries(d.pens.map((p) => [p.color, p.id])), fill: 'both', hatchMm: 0.4, hatchDeg: 45 }] });
    const e = await evaluatePage(d, d.pages[0]!, { a: r.art });
    console.log(f, `${Math.round(r.art.widthMm)}x${Math.round(r.art.heightMm)}`, r.art.shapes.length, r.colors.length, e.paths.length, JSON.stringify(r.notes), JSON.stringify(e.errors), `parse ${Math.round(t1 - t0)} draw ${Math.round(performance.now() - t1)} ms`);
    writeFileSync(`${process.env.OUT}/real-${i}.svg`, writeSvg(e.paths, d, d.pages[0]!, { paper: true }));
  }
}, 120000);
