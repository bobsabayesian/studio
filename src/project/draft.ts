/** The open project, kept in this browser so that closing the page loses nothing, saved to a workspace or not. IndexedDB, since artwork can be large. */
import type { Arts, Doc } from '../doc/types';

export interface Draft { doc: Doc; arts: Arts; /** where it is saved, if it is */ saved: { ws: string; id: string; version: string; /** changes here that the server lacks */ dirty: boolean } | null }

const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('studio', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kept');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function use<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((ok, no) => { const r = f(db.transaction('kept', mode).objectStore('kept')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }).finally(() => db.close());
  } catch { return undefined; } // private windows may have no storage: the page still works
}
export const readDraft = () => use<Draft | undefined>('readonly', (s) => s.get('draft') as IDBRequest<Draft | undefined>);
export const keepDraft = (d: Draft) => use('readwrite', (s) => s.put(d, 'draft'));
