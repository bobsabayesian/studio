/** Undo and redo over whole documents. Documents share what did not change, so keeping many is cheap. */
export const MAX_STEPS = 200;

export interface History<T> { past: T[]; now: T; future: T[]; /** what the last change was about: a change with the same key adds to it instead of making a new step */ key: string | null }

export const startHistory = <T>(now: T): History<T> => ({ past: [], now, future: [], key: null });
export function pushHistory<T>(h: History<T>, next: T, key: string | null = null): History<T> {
  if (next === h.now) return h;
  if (key !== null && key === h.key && h.past.length) return { ...h, now: next, future: [] };
  return { past: [...h.past, h.now].slice(-MAX_STEPS), now: next, future: [], key };
}
/** The next change starts a step of its own (a slider was let go). */
export const sealHistory = <T>(h: History<T>): History<T> => (h.key === null ? h : { ...h, key: null });
export const undo = <T>(h: History<T>): History<T> => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1]!, future: [h.now, ...h.future], key: null } : h);
export const redo = <T>(h: History<T>): History<T> => (h.future.length ? { past: [...h.past, h.now], now: h.future[0]!, future: h.future.slice(1), key: null } : h);
