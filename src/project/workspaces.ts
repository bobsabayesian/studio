// Copied from moire/src/workspaces.ts (kept in step by hand).
/**
 * The workspaces this browser has used, so that making or opening another one does not lose the way back. A workspace
 * is only its code (see worker/projects.ts); the list and the nicknames are kept in this browser alone.
 */
import { cleanCode, newCode } from '../../worker/projects';

/** the code in use (the only thing kept before there was a list) */
export const CURRENT_KEY = 'studio.workspace';
export const LIST_KEY = 'studio.workspaces';
export const MAX_NICKNAME = 40;

export interface Workspace { code: string; nick: string }
type Store = Pick<Storage, 'getItem' | 'setItem'>;

function browserStore(): Store | undefined {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; }
}
const read = (store: Store | undefined, key: string): string => { try { return store?.getItem(key) ?? ''; } catch { return ''; } };
const write = (store: Store | undefined, key: string, value: string): void => { try { store?.setItem(key, value); } catch { /* no storage: the code is still shown, and usable through its link */ } };

/** The kept list, in the order the workspaces were added, with anything damaged or repeated left out. */
export function listWorkspaces(store: Store | undefined = browserStore()): Workspace[] {
  let raw: unknown = [];
  try { raw = JSON.parse(read(store, LIST_KEY) || '[]'); } catch { /* start again from the current code */ }
  const out: Workspace[] = [];
  const add = (code: string | null, nick: string) => { if (code && !out.some((w) => w.code === code)) out.push({ code, nick }); };
  for (const item of Array.isArray(raw) ? raw : []) {
    const w = (item ?? {}) as { code?: unknown; nick?: unknown };
    add(typeof w.code === 'string' ? cleanCode(w.code) : null, typeof w.nick === 'string' ? w.nick.slice(0, MAX_NICKNAME) : '');
  }
  add(cleanCode(read(store, CURRENT_KEY)), ''); // a browser from before the list
  return out;
}

/** Use this workspace from now on, adding it to the list if it is new to this browser. */
export function selectWorkspace(code: string, store: Store | undefined = browserStore()): Workspace[] {
  const have = listWorkspaces(store);
  const list = have.some((w) => w.code === code) ? have : [...have, { code, nick: '' }];
  write(store, LIST_KEY, JSON.stringify(list));
  write(store, CURRENT_KEY, code);
  return list;
}

export function nameWorkspace(code: string, nick: string, store: Store | undefined = browserStore()): Workspace[] {
  const list = listWorkspaces(store).map((w) => (w.code === code ? { code, nick: nick.trim().slice(0, MAX_NICKNAME) } : w));
  write(store, LIST_KEY, JSON.stringify(list));
  return list;
}

/** This browser's workspace code: made the first time and kept (in this browser only; copy the link to use it elsewhere). */
export function myWorkspace(store: Store | undefined = browserStore()): string {
  const code = cleanCode(read(store, CURRENT_KEY)) ?? listWorkspaces(store)[0]?.code ?? newCode();
  selectWorkspace(code, store);
  return code;
}

export const workspaceLabel = (w: Workspace): string => (w.nick ? `${w.nick} (${w.code})` : w.code);
