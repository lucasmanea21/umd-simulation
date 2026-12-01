// Keep native connection diagnostics in a worker so relay failures stay quiet in the page.
type SocketEvent =
  | { id: number; type: 'open' | 'close' }
  | { id: number; type: 'message'; data: string }
  | { id: number; type: 'sent'; bytes: number };
let worker: Worker | undefined;
let nextId = 0;
const sockets = new Map<number, (event: SocketEvent) => void>();

function socketWorker() {
  if (worker) return worker;
  const next = new Worker(new URL('./socket-worker.ts', import.meta.url), { type: 'module' });
  next.onmessage = ({ data }: MessageEvent<SocketEvent>) => sockets.get(data.id)?.(data);
  next.onerror = event => {
    event.preventDefault();
    next.terminate();
    if (worker === next) worker = undefined;
    const pending = [...sockets.entries()];
    for (const [id, receive] of pending) receive({ id, type: 'close' });
  };
  worker = next;
  return next;
}

/** Text-only subset of the WebSocket API used by Trystero and the local relay. */
export class RelaySocket {
  readonly url: string;
  readyState = 0;
  bufferedAmount = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  private readonly id = ++nextId;
  private readonly worker: Worker;

  constructor(url: string | URL) {
    this.url = String(url);
    this.worker = socketWorker();
    sockets.set(this.id, event => {
      if (event.type === 'close') {
        this.readyState = 3;
        sockets.delete(this.id);
        this.onclose?.();
      } else if (event.type === 'open' && this.readyState === 0) {
        this.readyState = 1;
        this.onopen?.();
      } else if (event.type === 'message' && this.readyState === 1) {
        this.onmessage?.(event);
      } else if (event.type === 'sent') {
        this.bufferedAmount -= event.bytes;
      }
    });
    this.worker.postMessage({ id: this.id, type: 'open', url: this.url });
  }

  send(data: string) {
    if (this.readyState !== 1) return;
    this.bufferedAmount += data.length;
    this.worker.postMessage({ id: this.id, type: 'send', data });
  }

  close() {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    this.worker.postMessage({ id: this.id, type: 'close' });
  }
}
