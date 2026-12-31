import { Core } from './core';
import type { Request } from './protocol';

const core = new Core((r, move) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(r, move));
self.onmessage = (e: MessageEvent<Request>) => core.handle(e.data);
