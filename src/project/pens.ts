/** The shared pen store (../pen-store, docs/spec.md there), read only: pens are added and measured on its own page or in moire. */
import type { Pen } from '../doc/types';

export interface StorePen { id: string; name: string; color: string; tipMm: number; calibrations?: { paper: string; lineMm?: number }[] }
/** 'in': signed in; 'out': not signed in; 'off': there is no store here; 'unreachable': there is, but it did not answer. */
export type StoreAnswer = { state: 'in'; pens: StorePen[] } | { state: 'out' | 'off' | 'unreachable' };

export async function fetchStorePens(f: typeof fetch = fetch): Promise<StoreAnswer> {
  try {
    // signed out, Access answers with a redirect to its login page, which a background request cannot follow
    const r = await f('/api/pens', { redirect: 'manual', cache: 'no-store' });
    if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 403) return { state: 'out' };
    if (r.status === 404 || r.status === 503) return { state: 'off' };
    if (!r.ok) return { state: 'unreachable' };
    const body = (await r.json().catch(() => null)) as { format?: string; pens?: StorePen[] } | null;
    return body?.format === 'pen-library' && Array.isArray(body.pens) ? { state: 'in', pens: body.pens } : { state: 'off' };
  } catch { return { state: 'unreachable' }; }
}
export const LOGIN = '/api/pens/login?return=/';

/** The widths a library pen can be used at: the tip as sold, then each measured line. */
export const widthsOf = (p: StorePen): { label: string; widthMm: number }[] => [{ label: `${p.tipMm} mm tip`, widthMm: p.tipMm }, ...(p.calibrations ?? []).flatMap((c) => (c.lineMm ? [{ label: `${c.lineMm} mm on ${c.paper}`, widthMm: c.lineMm }] : []))];

/** Built-in pens to start from without a library. */
export const COMMON_PENS: Omit<Pen, 'id'>[] = [
  { name: 'Black', color: '#1c1b19', widthMm: 0.3 }, { name: 'Black fine', color: '#1c1b19', widthMm: 0.1 }, { name: 'Black bold', color: '#1c1b19', widthMm: 0.8 },
  { name: 'Grey', color: '#808080', widthMm: 0.3 }, { name: 'Red', color: '#d0342c', widthMm: 0.3 }, { name: 'Orange', color: '#e8772e', widthMm: 0.3 },
  { name: 'Green', color: '#2e7d4f', widthMm: 0.3 }, { name: 'Blue', color: '#1f4fa3', widthMm: 0.3 }, { name: 'Purple', color: '#6b3fa0', widthMm: 0.3 }, { name: 'Brown', color: '#7a4a2b', widthMm: 0.3 },
];
