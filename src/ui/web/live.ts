/**
 * The live connection (server-sent events from `/api/live`). Views subscribe to `append`
 * messages; the shell shows whether the page is live, and since when it is not. A dropped
 * connection is retried every few seconds.
 */
import type { LiveAppend } from "../server/api-types.js";

export type LiveState = { live: true } | { live: false; since: Date };

type AppendListener = (messages: LiveAppend[]) => void;

export class Live {
  private source: EventSource | undefined;
  private state: LiveState = { live: false, since: new Date() };
  private readonly stateListeners = new Set<(s: LiveState) => void>();
  private readonly appendListeners = new Set<AppendListener>();
  private batch: LiveAppend[] = [];
  private flushTimer: number | undefined;
  private retryTimer: number | undefined;

  start(): void {
    this.open();
  }

  get current(): LiveState {
    return this.state;
  }

  onState(fn: (s: LiveState) => void): () => void {
    this.stateListeners.add(fn);
    fn(this.state);
    return () => this.stateListeners.delete(fn);
  }

  /** Called with the new events (batched over 150 ms). Returns the unsubscribe function. */
  onAppend(fn: AppendListener): () => void {
    this.appendListeners.add(fn);
    return () => this.appendListeners.delete(fn);
  }

  /** Something changed that is not one event (a factory became readable): views reload. */
  private reloadAll(): void {
    for (const fn of this.appendListeners) fn([]);
  }

  private set(state: LiveState): void {
    if (state.live === this.state.live) return;
    this.state = state;
    for (const fn of this.stateListeners) fn(state);
  }

  private open(): void {
    window.clearTimeout(this.retryTimer);
    const source = new EventSource("/api/live");
    this.source = source;
    source.addEventListener("hello", () => this.set({ live: true }));
    source.addEventListener("append", (e) => {
      try {
        this.batch.push(
          JSON.parse((e as MessageEvent<string>).data) as LiveAppend,
        );
      } catch {
        return;
      }
      if (this.flushTimer === undefined)
        this.flushTimer = window.setTimeout(() => this.flush(), 150);
    });
    source.addEventListener("factories", () => this.reloadAll());
    source.onerror = () => {
      this.set({ live: false, since: new Date() });
      // EventSource retries by itself while the connection is merely dropped; once it gives
      // up (closed), open a new one.
      if (source.readyState === EventSource.CLOSED) {
        source.close();
        this.retryTimer = window.setTimeout(() => this.open(), 3000);
      }
    };
  }

  private flush(): void {
    this.flushTimer = undefined;
    const batch = this.batch;
    this.batch = [];
    for (const fn of this.appendListeners) fn(batch);
  }

  stop(): void {
    this.source?.close();
  }
}

export const live = new Live();
