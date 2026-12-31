import type { Arts, Doc, Page } from '../doc/types';
import { fitCurves } from '../geo/fitcurve';
import { drawn, type Path } from '../geo/paths';

const f = (n: number) => String(+n.toFixed(3));
export const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unescapeXml = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export const PROJECT_ID = 'studio-project';

export function pathData(p: Path): string {
  return `M${p.pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}${p.closed ? 'Z' : ''}`;
}
/** The same path as curves within 0.05 mm of the points, when that is shorter. */
export function curveData(p: Path): string {
  const plain = pathData(p);
  if (p.pts.length < 4) return plain;
  const c = fitCurves(drawn(p), 0.05);
  if (!c.length) return plain;
  const d = `M${f(c[0]![0][0])} ${f(c[0]![0][1])}${c.map(([, a, b, e]) => `C${[a, b, e].map(([x, y]) => `${f(x)} ${f(y)}`).join(' ')}`).join('')}${p.closed ? 'Z' : ''}`;
  return d.length < plain.length ? d : plain;
}

export interface SvgOptions {
  /** write smooth lines as curves: a smaller file */
  curves?: boolean;
  /** put the project in the file, so it can be opened again */
  project?: { doc: Doc; arts: Arts };
  /** the paper behind the lines: for pictures, never for plotting */
  paper?: boolean;
}

/** One Inkscape layer per pen, in rack order, labelled so plotter-utils' match_pen knows the pen. Units are mm. */
export function writeSvg(paths: Path[], doc: Doc, page: Page, o: SvgOptions = {}): string {
  const w = f(page.widthMm), h = f(page.heightMm), write = o.curves ? curveData : pathData;
  const layers = doc.pens.flatMap((pen, i) => {
    const mine = paths.filter((p) => p.pen === pen.id);
    if (!mine.length) return [];
    const label = escapeXml(`Pen ${i + 1}: ${pen.name} (${f(pen.widthMm)} mm)`);
    return [`<g id="pen-${i + 1}" inkscape:groupmode="layer" inkscape:label="${label}" fill="none" stroke="${pen.color}" stroke-width="${f(pen.widthMm)}" stroke-linecap="round" stroke-linejoin="round">\n${mine.map((p) => `<path d="${write(p)}"/>`).join('\n')}\n</g>`];
  });
  const meta = o.project ? `<metadata id="${PROJECT_ID}">${escapeXml(JSON.stringify(o.project))}</metadata>\n` : '';
  const paper = o.paper ? `<rect width="${w}" height="${h}" fill="${page.paper}"/>\n` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">\n${meta}${paper}${layers.join('\n')}\n</svg>\n`;
}

/** The project inside an exported file (unchecked), or null. */
export function readProject(svg: string): unknown {
  const open = `<metadata id="${PROJECT_ID}">`, a = svg.indexOf(open), b = svg.indexOf('</metadata>', a);
  if (a < 0 || b < 0) return null;
  try { return JSON.parse(unescapeXml(svg.slice(a + open.length, b))); } catch { return null; }
}
