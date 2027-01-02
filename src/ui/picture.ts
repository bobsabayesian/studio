import type { Art } from '../doc/types';

/** Longest side kept, px. A pen cannot draw more detail than this across a page. */
const SIDE = 640;

/** A photo as its tones only: one byte a pixel. Clear parts count as white paper. */
export async function readPicture(file: Blob): Promise<Art> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('This picture could not be read. Try a JPEG or PNG.'); }
  const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
  c.imageSmoothingQuality = 'high';
  c.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const px = c.getImageData(0, 0, w, h).data;
  let text = '';
  for (let i = 0; i < px.length; i += 4) text += String.fromCharCode(Math.round(px[i]! * 0.2126 + px[i + 1]! * 0.7152 + px[i + 2]! * 0.0722));
  return { widthMm: w, heightMm: h, shapes: [], picture: { w, h, data: btoa(text) } };
}
/** longest side of a photo to draw over, px: enough to draw from when zoomed in, and small enough to save */
const PHOTO = 1800;
/** A photo in its colours, to draw over. Its size is in tenths of a mm a pixel, until it is fitted to the page. */
export async function readPhoto(file: Blob): Promise<Art> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('This picture could not be read. Try a JPEG or PNG.'); }
  const k = Math.min(1, PHOTO / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
  c.imageSmoothingQuality = 'high';
  c.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return { widthMm: w / 10, heightMm: h / 10, shapes: [], photo: { type: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.82).split(',')[1]! } };
}
/** Draw a kept picture on a canvas, to show which one it is. */
export function showPicture(canvas: HTMLCanvasElement, { w, h, data }: NonNullable<Art['picture']>) {
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d'), text = atob(data);
  if (!c) return;
  const px = c.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { px.data[4 * i] = px.data[4 * i + 1] = px.data[4 * i + 2] = text.charCodeAt(i); px.data[4 * i + 3] = 255; }
  c.putImageData(px, 0, 0);
}
