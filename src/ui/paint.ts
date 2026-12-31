import type { Doc } from '../doc/types';
import type { PenPlot } from '../engine/plot';

/** The drawing as canvas paths, one a pen, in mm. */
export function toPaths(plot: PenPlot[]): { pen: string; path: Path2D }[] {
  return plot.map(({ pen, xy, starts, closed }) => {
    const path = new Path2D();
    for (let i = 0; i < closed.length; i++) {
      let k = starts[i]! * 2;
      const end = starts[i + 1]! * 2;
      path.moveTo(xy[k]!, xy[k + 1]!);
      for (k += 2; k < end; k += 2) path.lineTo(xy[k]!, xy[k + 1]!);
      if (closed[i]) path.closePath();
    }
    return { pen, path };
  });
}
/** Draw on a canvas whose units are already mm. Lines are at least `thinnest` wide, so they show when zoomed out. */
export function paint(c: CanvasRenderingContext2D, paths: { pen: string; path: Path2D }[], doc: Doc, thinnest = 0) {
  c.lineCap = c.lineJoin = 'round';
  for (const { pen, path } of paths) {
    const p = doc.pens.find((q) => q.id === pen);
    if (!p) continue;
    c.strokeStyle = p.color;
    c.lineWidth = Math.max(p.widthMm, thinnest);
    c.stroke(path);
  }
}
/** A picture of the page at 300 dpi, or less where that would be more than a browser can hold. */
export async function pagePicture(plot: PenPlot[], doc: Doc): Promise<Blob> {
  const page = doc.pages[0]!, scale = Math.min(300 / 25.4, 8000 / Math.max(page.widthMm, page.heightMm));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.widthMm * scale); canvas.height = Math.round(page.heightMm * scale);
  const c = canvas.getContext('2d')!;
  c.fillStyle = page.paper; c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(canvas.width / page.widthMm, canvas.height / page.heightMm);
  paint(c, toPaths(plot), doc);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made.'))), 'image/png'));
}
