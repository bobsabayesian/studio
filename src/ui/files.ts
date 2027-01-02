import { allLayers, updateLayer, withoutReferences } from '../doc/tree';
import type { Doc, ModifierLayer, Page } from '../doc/types';
import { evaluatePage } from '../engine/evaluate';
import { clipToBox, transformPaths, translate, type XY } from '../geo/paths';
import { cleanValues } from '../tools/contract';
import { toolById } from '../tools/registry';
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
  const { drawing, doc: whole } = await finished(), { arts } = useStudio.getState();
  // a photo drawn over is its owner's: a file that is passed on must not hold it
  const doc: Doc = { ...whole, pages: whole.pages.map((p) => ({ ...p, layers: withoutReferences(p.layers) })) };
  const used = Object.fromEntries(artIds(doc).flatMap((id) => (arts[id] ? [[id, arts[id]]] : [])));
  return { text: writeSvg(unpackPlot(drawing.plot), doc, pageNow(), { curves, project: { doc, arts: used } }), doc };
}
export async function exportSvg(curves: boolean) { const { text, doc } = await svgText(curves); download(new Blob([text], { type: 'image/svg+xml' }), fileName(doc, 'svg')); }
/** The top tile layer in play, whose tile can be exported by itself. */
export const tileOf = (page: Page) => allLayers(page.layers).filter((l): l is ModifierLayer => l.kind === 'modifier' && l.tool === 'seamless-tile' && !l.hidden).at(-1);
export async function exportTile(curves: boolean) {
  await engine.settled();
  const doc = docNow(), page = pageNow(), layer = tileOf(page);
  if (!layer) return;
  const { width: w, height: h, centre: [cx, cy] } = cleanValues(toolById(layer.tool)!.params, layer.params, doc.pens) as unknown as { width: number; height: number; centre: XY };
  const x0 = page.widthMm / 2 + cx - w / 2, y0 = page.heightMm / 2 + cy - h / 2, box = { x0, y0, x1: x0 + w, y1: y0 + h };
  if (x0 < -1e-6 || y0 < -1e-6 || box.x1 > page.widthMm + 1e-6 || box.y1 > page.heightMm + 1e-6) throw new Error('The tile reaches past the page. Move it or make it smaller to export it.');
  const one = { ...page, cropToMargins: false, layers: updateLayer(page.layers, layer.id, (l) => ({ ...l, params: { ...layer.params, show: 'one' } }) as typeof layer) };
  const { paths } = await evaluatePage({ ...doc, pages: [one] }, one, useStudio.getState().arts);
  const svg = writeSvg(transformPaths(clipToBox(paths, box), translate(-x0, -y0)), doc, { ...page, widthMm: w, heightMm: h }, { curves });
  download(new Blob([svg], { type: 'image/svg+xml' }), fileName(doc, 'tile.svg'));
}
export async function exportPng() { const { drawing, doc } = await finished(); download(await pagePicture(drawing.plot, doc), fileName(doc, 'png')); }
