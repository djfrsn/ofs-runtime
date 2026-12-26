/** What the made-up server (`seed.ts`) puts in place of the browser's own: a stream and a storage. */

/** A stream that opens and fails as it is told. */
export class SeededStream extends EventTarget {
  /** Connecting, as an `EventSource` is while it retries by itself. */
  readonly readyState = 0;
  readonly #closed: (stream: SeededStream) => void;

  constructor(closed: (stream: SeededStream) => void) {
    super();
    this.#closed = closed;
  }

  say(type: string, data?: string): void {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }

  close(): void {
    this.#closed(this);
  }
}

/** A storage that holds what it is given until the page is closed. */
export const keeping = (kept: Map<string, string>) => ({
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
});
