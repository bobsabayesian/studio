/**
 * Read an SVG file as artwork: every line and filled shape in mm, with transforms applied and colours kept so they can
 * be given to pens. The file is only ever read as data (nothing from it is put on the page), so a file from anywhere is safe.
 */
import type { Art, ArtShape } from '../doc/types';
import { parsePath, writePath, type Sub } from '../geo/pathdata';
import { IDENTITY, multiply, translate, type Matrix, type XY } from '../geo/paths';

export interface Imported { art: Art; /** how many of each colour's lines and shapes there are, most first */ colors: { color: string; count: number }[]; notes: string[] }
export class ImportError extends Error {}
/** the most a photo to draw over may take, in base64 letters */
export const MAX_PHOTO = 8_000_000;
export const MAX_SVG_BYTES = 30 * 1024 * 1024;

const MM: Record<string, number> = { '': 25.4 / 96, px: 25.4 / 96, mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, q: 0.25 };
/** A length in px (user units). Percentages are of `whole`. */
function px(v: string | null | undefined, whole = 0, def = 0): number {
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z%]*)/i.exec(v ?? '');
  if (!m) return def;
  const n = Number(m[1]), unit = m[2]!.toLowerCase();
  if (unit === '%') return (n / 100) * whole;
  return unit in MM ? (n * MM[unit]!) / MM.px! : n * (unit === 'em' || unit === 'rem' ? 16 : 1);
}

export function parseTransform(text: string | null | undefined): Matrix {
  let m = IDENTITY;
  for (const [, name, args] of (text ?? '').matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const a = (args!.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number), r = ((a[0] ?? 0) * Math.PI) / 180;
    let t: Matrix = IDENTITY;
    switch (name) {
      case 'matrix': if (a.length === 6) t = a as unknown as Matrix; break;
      case 'translate': t = translate(a[0] ?? 0, a[1] ?? 0); break;
      case 'scale': t = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]; break;
      case 'rotate': t = multiply(multiply(translate(a[1] ?? 0, a[2] ?? 0), [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), translate(-(a[1] ?? 0), -(a[2] ?? 0))); break;
      case 'skewX': t = [1, 0, Math.tan(r), 1, 0, 0]; break;
      case 'skewY': t = [1, Math.tan(r), 0, 1, 0, 0]; break;
    }
    m = multiply(m, t);
  }
  return m;
}

const NAMED: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080', brown: '#a52a2a', pink: '#ffc0cb', navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000', lime: '#00ff00', silver: '#c0c0c0', gold: '#ffd700' };
/** #rrggbb, or null for no paint. A paint that cannot be read (a gradient, an unusual name) counts as black, so nothing is lost. */
export function readColor(v: string | undefined, current = '#000000'): string | null {
  const s = (v ?? '').trim().toLowerCase();
  if (!s || s === 'none' || s === 'transparent') return null;
  if (s === 'currentcolor') return current;
  const hex = /^#([0-9a-f]{3,8})$/.exec(s)?.[1];
  if (hex) return hex.length < 6 ? `#${[...hex.slice(0, 3)].map((c) => c + c).join('')}` : `#${hex.slice(0, 6)}`;
  const f = /^rgba?\(([^)]*)\)$/.exec(s);
  if (f) {
    const n = f[1]!.split(/[\s,/]+/).filter(Boolean).map((t) => (t.endsWith('%') ? Number(t.slice(0, -1)) * 2.55 : Number(t)));
    if (n.length >= 3 && n.every(Number.isFinite)) return n[3] === 0 ? null : `#${n.slice(0, 3).map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`;
  }
  return NAMED[s] ?? '#000000';
}

interface Style { fill?: string; stroke?: string; 'fill-rule'?: string; color?: string; visibility?: string; display?: string; [k: string]: string | undefined }
const INHERITED = ['fill', 'stroke', 'fill-rule', 'color', 'visibility', 'fill-opacity', 'stroke-opacity'];
const OWN = ['display', 'opacity', 'stroke-width'];
type Rule = { test: (el: Element) => boolean; css: Record<string, string> };

const declarations = (css: string): Record<string, string> => Object.fromEntries(css.split(';').flatMap((d) => { const i = d.indexOf(':'); return i > 0 ? [[d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).replace(/!important/i, '').trim()]] : []; }));
/** The simple rules of a style sheet: a tag, a class or an id. That is what drawing programs write. */
function readRules(root: Element): Rule[] {
  const text = [...root.getElementsByTagName('style')].map((s) => s.textContent ?? '').join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, sel, body]) => sel!.split(',').flatMap((one): Rule[] => {
    const m = /^([a-z]*)(?:\.([\w-]+))?(?:#([\w-]+))?$/i.exec(one.trim());
    if (!m || !m[0]) return [];
    const [, tag, cls, id] = m;
    return [{ css: declarations(body!), test: (el) => (!tag || el.localName === tag) && (!cls || (el.getAttribute('class') ?? '').split(/\s+/).includes(cls)) && (!id || el.id === id) }];
  }));
}

const SKIP = new Set(['defs', 'clipPath', 'mask', 'pattern', 'marker', 'linearGradient', 'radialGradient', 'filter', 'metadata', 'title', 'desc', 'style', 'script', 'symbol', 'foreignObject', 'namedview']);
const MAX_ELEMENTS = 1_000_000;

export function importSvg(text: string, Parser: typeof DOMParser = DOMParser): Imported {
  const xml = new Parser().parseFromString(text, 'image/svg+xml'), root = xml.documentElement;
  if (root?.localName !== 'svg' || xml.getElementsByTagName('parsererror').length) throw new ImportError('This is not an SVG file, or it is damaged.');
  const view = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number), hasView = view.length === 4 && view.every(Number.isFinite) && view[2]! > 0 && view[3]! > 0;
  const relative = (v: string | null) => !v || v.trim().endsWith('%');
  const w = relative(root.getAttribute('width')) ? (hasView ? view[2]! : 300) : px(root.getAttribute('width')), h = relative(root.getAttribute('height')) ? (hasView ? view[3]! : 150) : px(root.getAttribute('height'));
  if (!(w > 0) || !(h > 0)) throw new ImportError('This SVG has no size.');

  const rules = readRules(root), shapes: ArtShape[] = [], missed = { text: 0, image: 0, clip: 0 };
  let seen = 0;
  const toMm: Matrix = [MM.px!, 0, 0, MM.px!, 0, 0];

  const styleOf = (el: Element, parent: Style): Style => {
    const s: Style = {};
    for (const k of INHERITED) if (parent[k] !== undefined) s[k] = parent[k];
    const put = (k: string, v: string | null | undefined) => { if (v && v !== 'inherit') s[k] = v; };
    for (const k of [...INHERITED, ...OWN]) put(k, el.getAttribute(k));
    for (const r of rules) if (r.test(el)) for (const k of [...INHERITED, ...OWN]) put(k, r.css[k]);
    const own = declarations(el.getAttribute('style') ?? '');
    for (const k of [...INHERITED, ...OWN]) put(k, own[k]);
    return s;
  };
  /** the matrix from a viewport's viewBox to its box, by the usual rule: fit inside, centred */
  const viewport = (el: Element, bw: number, bh: number): Matrix => {
    const v = (el.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
    if (v.length !== 4 || !v.every(Number.isFinite) || !(v[2]! > 0) || !(v[3]! > 0)) return IDENTITY;
    const keep = el.getAttribute('preserveAspectRatio') ?? 'xMidYMid', kx = bw / v[2]!, ky = bh / v[3]!;
    if (keep.includes('none')) return [kx, 0, 0, ky, -v[0]! * kx, -v[1]! * ky];
    const k = keep.includes('slice') ? Math.max(kx, ky) : Math.min(kx, ky), at = (min: string, max: string) => (keep.includes(min) ? 0 : keep.includes(max) ? 1 : 0.5);
    return [k, 0, 0, k, (bw - v[2]! * k) * at('xMin', 'xMax') - v[0]! * k, (bh - v[3]! * k) * at('YMin', 'YMax') - v[1]! * k];
  };

  const add = (el: Element, subs: Sub[], s: Style) => {
    if (!subs.length || s.visibility === 'hidden' || s.visibility === 'collapse') return;
    const current = readColor(s.color) ?? '#000000';
    const fill = el.localName === 'line' || Number(s['fill-opacity'] ?? 1) === 0 ? null : readColor(s.fill ?? 'black', current);
    const stroke = Number(s['stroke-opacity'] ?? 1) === 0 || (s['stroke-width'] !== undefined && px(s['stroke-width'], 100, 1) === 0) ? null : readColor(s.stroke, current);
    const d = writePath(subs);
    if (fill && subs.some((q) => q.segs.length > 1 || q.segs[0]!.length === 3)) shapes.push({ d, color: fill, fill: true, ...(s['fill-rule'] === 'evenodd' ? { evenOdd: true } : {}) });
    // the outline of a shape filled in the same colour would only be drawn twice
    if (stroke && !(fill && fill === stroke)) shapes.push({ d, color: stroke, fill: false });
  };

  const outline = (el: Element, m: Matrix): Sub[] => {
    const n = (k: string, whole = 0) => px(el.getAttribute(k), whole);
    const [vw, vh] = hasView ? [view[2]!, view[3]!] : [w, h];
    const path = (d: string) => parsePath(d, m);
    switch (el.localName) {
      case 'path': return path(el.getAttribute('d') ?? '');
      case 'line': return path(`M${n('x1', vw)} ${n('y1', vh)}L${n('x2', vw)} ${n('y2', vh)}`);
      case 'polyline': case 'polygon': {
        const p = (el.getAttribute('points') ?? '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [], pts: XY[] = [];
        for (let i = 0; i + 1 < p.length; i += 2) pts.push([Number(p[i]), Number(p[i + 1])]);
        return pts.length > 1 ? path(`M${pts.map((q) => q.join(' ')).join('L')}${el.localName === 'polygon' ? 'Z' : ''}`) : [];
      }
      case 'rect': {
        const x = n('x', vw), y = n('y', vh), rw = n('width', vw), rh = n('height', vh);
        if (!(rw > 0) || !(rh > 0)) return [];
        const hasX = el.hasAttribute('rx'), hasY = el.hasAttribute('ry');
        const rx = Math.min(rw / 2, hasX ? n('rx', vw) : hasY ? n('ry', vh) : 0), ry = Math.min(rh / 2, hasY ? n('ry', vh) : hasX ? n('rx', vw) : 0);
        if (!(rx > 0) || !(ry > 0)) return path(`M${x} ${y}h${rw}v${rh}h${-rw}Z`);
        const c = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
        return path(`M${x + rx} ${y}h${rw - 2 * rx}${c(rx, ry)}v${rh - 2 * ry}${c(-rx, ry)}h${2 * rx - rw}${c(-rx, -ry)}v${2 * ry - rh}${c(rx, -ry)}Z`);
      }
      case 'circle': case 'ellipse': {
        const round = el.localName === 'circle', cx = n('cx', vw), cy = n('cy', vh), rx = round ? n('r', Math.hypot(vw, vh) / Math.SQRT2) : n('rx', vw), ry = round ? rx : n('ry', vh);
        return rx > 0 && ry > 0 ? path(`M${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}Z`) : [];
      }
      default: return [];
    }
  };

  const walk = (el: Element, m: Matrix, parent: Style, depth: number) => {
    if (++seen > MAX_ELEMENTS) throw new ImportError('This SVG has too many parts.');
    if (depth > 60 || SKIP.has(el.localName)) return;
    const s = styleOf(el, parent);
    if (s.display === 'none' || Number(s.opacity ?? 1) === 0) return;
    if (el.hasAttribute('clip-path') || el.hasAttribute('mask')) missed.clip++;
    let t = multiply(m, parseTransform(el.getAttribute('transform')));
    switch (el.localName) {
      case 'svg': if (el !== root) t = multiply(multiply(t, translate(px(el.getAttribute('x')), px(el.getAttribute('y')))), viewport(el, px(el.getAttribute('width'), w, w), px(el.getAttribute('height'), h, h))); // falls through
      case 'g': case 'a': case 'switch': for (const c of el.children) walk(c, t, s, depth + 1); return;
      case 'use': {
        const ref = el.getAttribute('href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '';
        const target = ref.startsWith('#') ? xml.getElementById(ref.slice(1)) : null;
        if (!target || target.contains(el)) return;
        t = multiply(t, translate(px(el.getAttribute('x')), px(el.getAttribute('y'))));
        if (target.localName === 'symbol') { t = multiply(t, viewport(target, px(el.getAttribute('width'), w, w), px(el.getAttribute('height'), h, h))); const inner = styleOf(target, s); for (const c of target.children) walk(c, t, inner, depth + 1); } else walk(target, t, s, depth + 1);
        return;
      }
      case 'text': missed.text++; return;
      case 'image': missed.image++; return;
      default: add(el, outline(el, t), s);
    }
  };
  walk(root, multiply(toMm, viewport(root, w, h)), {}, 0);
  if (!shapes.length) throw new ImportError(missed.text ? 'This SVG holds only text. Turn the text into outlines first.' : missed.image ? 'This SVG holds only a picture, with no lines to draw.' : 'This SVG has no lines to draw.');

  const counts = new Map<string, number>();
  for (const q of shapes) counts.set(q.color, (counts.get(q.color) ?? 0) + 1);
  const notes = [
    missed.text && `${missed.text} piece${missed.text > 1 ? 's' : ''} of text left out. Turn text into outlines first to keep it.`,
    missed.image && `${missed.image} picture${missed.image > 1 ? 's' : ''} left out.`,
    missed.clip && 'Clipping and masks are not applied, so some hidden lines may show.',
  ].filter((v): v is string => !!v);
  return { art: { widthMm: +(w * MM.px!).toFixed(4), heightMm: +(h * MM.px!).toFixed(4), shapes }, colors: [...counts].map(([color, count]) => ({ color, count })).sort((a, b) => b.count - a.count), notes };
}

/** How different two colours look (squared distance, weighted for the eye). */
function apart(a: string, b: string): number {
  const c = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number], [x, y] = [c(a), c(b)], r = (x[0] + y[0]) / 2;
  return (2 + r / 256) * (x[0] - y[0]) ** 2 + 4 * (x[1] - y[1]) ** 2 + (2 + (255 - r) / 256) * (x[2] - y[2]) ** 2;
}
/** A first guess at which pen draws each colour: the closest one; white is left out, since it is usually paper. */
export const matchPens = (colors: string[], pens: { id: string; color: string }[]): Record<string, string> =>
  Object.fromEntries(colors.map((c) => [c, c === '#ffffff' ? '' : pens.reduce((best, p) => (apart(c, p.color) < apart(c, best.color) ? p : best)).id]));

/** The name artwork is kept under: a hash of its content. */
export async function artHash(art: Art): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(art)));
  return [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Artwork read back from a file or the server, or null when it is not artwork. */
export function cleanArt(raw: unknown): Art | null {
  const a = raw as Partial<Art> | null, size = (v: unknown): v is number => typeof v === 'number' && v > 0 && v < 1e5;
  if (!a || typeof a !== 'object' || !size(a.widthMm) || !size(a.heightMm) || !Array.isArray(a.shapes)) return null;
  const shapes = a.shapes.filter((s) => !!s && typeof s.d === 'string' && typeof s.color === 'string' && /^#[0-9a-f]{6}$/.test(s.color)).map((s): ArtShape => ({ d: s.d, color: s.color, fill: s.fill === true, ...(s.evenOdd === true ? { evenOdd: true } : {}) }));
  const p = a.picture, side = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= 2048;
  const picture = p && side(p.w) && side(p.h) && typeof p.data === 'string' && p.data.length === Math.ceil((p.w * p.h) / 3) * 4 && /^[A-Za-z0-9+/]*={0,2}$/.test(p.data) ? { w: p.w, h: p.h, data: p.data } : undefined;
  const f = a.photo, type = (['image/jpeg', 'image/png', 'image/webp'] as const).find((t) => t === f?.type), photo = f && type && typeof f.data === 'string' && f.data.length <= MAX_PHOTO && /^[A-Za-z0-9+/]+={0,2}$/.test(f.data) ? { type, data: f.data } : undefined;
  return { widthMm: a.widthMm, heightMm: a.heightMm, shapes, ...(picture ? { picture } : {}), ...(photo ? { photo } : {}) };
}
