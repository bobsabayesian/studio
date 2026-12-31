import type { Doc } from '../doc/types';
import { unpackPlot } from '../engine/plot';
import { writeSvg } from '../export/svg';
import { artIds } from '../project/api';
import { pagePicture } from './paint';
import { docNow, engine, pageNow, useStudio } from './store';

const fileName = (doc: Doc, ext: string) => `${doc.name.replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().replace(/\s+/g, '-') || 'drawing'}.${ext}`;
function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
/** The drawing of the document as it is now, waiting for it if needed. */
async function finished() {
  await engine.settled();
  const { drawing, drawnDoc } = useStudio.getState(), doc = docNow();
  if (!drawing || !drawnDoc || drawnDoc.pages[0] !== doc.pages[0] || drawnDoc.pens !== doc.pens) throw new Error('The drawing was stopped before it was finished. Change a setting to draw it again, then export.');
  return { drawing, doc };
}
export async function svgText(curves: boolean): Promise<{ text: string; doc: Doc }> {
  const { drawing, doc } = await finished(), { arts } = useStudio.getState();
  const used = Object.fromEntries(artIds(doc).flatMap((id) => (arts[id] ? [[id, arts[id]]] : [])));
  return { text: writeSvg(unpackPlot(drawing.plot), doc, pageNow(), { curves, project: { doc, arts: used } }), doc };
}
export async function exportSvg(curves: boolean) { const { text, doc } = await svgText(curves); download(new Blob([text], { type: 'image/svg+xml' }), fileName(doc, 'svg')); }
export async function exportPng() { const { drawing, doc } = await finished(); download(await pagePicture(drawing.plot, doc), fileName(doc, 'png')); }
