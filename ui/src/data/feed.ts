/**
 * The event feed: server-sent events from `/api/live`. Views subscribe to new events; the header
 * shows whether the feed is live, and since when it is not. This is the state of the page's
 * feed, not of the runtime (decision 192). A dropped connection is opened again every few seconds.
 */
import type { z } from "zod";
import type { LiveAppend } from "../../../src/ui/server/api-types.ts";
import { liveAppendSchema, livePollsSchema } from "./schemas.ts";

export type FeedState =
  | { readonly live: true }
  | { readonly live: false; readonly since: Date };

/** What a connection reports. `closed` is true when it gave up and will not retry on its own. */
export interface FeedHandlers {
  onHello(): void;
  onAppend(data: string): void;
  onPolls(data: string): void;
  onFactories(): void;
  onError(closed: boolean): void;
}

/** Opens a connection and returns the function that closes it. */
export type FeedSource = (handlers: FeedHandlers) => () => void;

export const browserFeedSource: FeedSource = (handlers) => {
  const source = new EventSource("/api/live");
  source.addEventListener("hello", () => handlers.onHello());
  source.addEventListener("append", (event) => handlers.onAppend(event.data));
  source.addEventListener("polls", (event) => handlers.onPolls(event.data));
  source.addEventListener("factories", () => handlers.onFactories());
  source.addEventListener("error", () =>
    handlers.onError(source.readyState === EventSource.CLOSED),
  );
  return () => source.close();
};

/**
 * Which new events concern a view: those of one task, of one factory, of some event types. Every
 * field given must hold (a task's events in one factory); an absent field holds for any event.
 * A type ending in `.` names every type that starts with it (`gate.` is `gate.opened`,
 * `gate.answered`, ...).
 */
export interface FeedFilter {
  readonly taskId?: string | undefined;
  readonly factoryId?: string | undefined;
  readonly types?: readonly string[] | undefined;
}

function typeMatches(types: readonly string[], type: string): boolean {
  return types.some((name) =>
    name.endsWith(".") ? type.startsWith(name) : type === name,
  );
}

/**
 * Whether a batch of new events concerns the filter: one of its events does. An empty batch
 * means "something changed that is not one event" (a factory became readable), so it always
 * does.
 */
export function feedMatcher(
  filter: FeedFilter,
): (messages: readonly LiveAppend[]) => boolean {
  const { taskId, factoryId, types } = filter;
  const one = (m: LiveAppend) =>
    (taskId === undefined || m.taskId === taskId) &&
    (factoryId === undefined || m.factoryId === factoryId) &&
    (types === undefined || typeMatches(types, m.type));
  return (messages) => messages.length === 0 || messages.some(one);
}

type AppendListener = (messages: readonly LiveAppend[]) => void;
/** Told the factory whose trigger polled, or null when it may be any of them. */
type PollsListener = (factoryId: string | null) => void;
type StateListener = (state: FeedState) => void;

const BATCH_MS = 150;
const RETRY_MS = 3000;

/** A message's data as its schema has it; null when it is anything else. */
function parseMessage<T>(data: string, schema: z.ZodType<T>): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export class LiveFeed {
  private readonly source: FeedSource;
  private state: FeedState;
  private readonly stateListeners = new Set<StateListener>();
  private readonly appendListeners = new Set<AppendListener>();
  private readonly pollsListeners = new Set<PollsListener>();
  private batch: LiveAppend[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private close: (() => void) | null = null;

  constructor(source: FeedSource, now: Date) {
    this.source = source;
    this.state = { live: false, since: now };
  }

  get current(): FeedState {
    return this.state;
  }

  start(): void {
    if (this.close !== null) return;
    this.open();
  }

  stop(): void {
    this.close?.();
    this.close = null;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    if (this.flushTimer !== null) clearTimeout(this.flushTimer);
    this.retryTimer = null;
    this.flushTimer = null;
  }

  onState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /** Called with the new events, batched over 150 ms; an empty batch means "reload". */
  onAppend(listener: AppendListener): () => void {
    this.appendListeners.add(listener);
    return () => this.appendListeners.delete(listener);
  }

  /**
   * Called when a trigger's poll was recorded, and with null each time the connection opens: a
   * poll recorded while there was no connection is not announced afterwards.
   */
  onPolls(listener: PollsListener): () => void {
    this.pollsListeners.add(listener);
    return () => this.pollsListeners.delete(listener);
  }

  private emitPolls(factoryId: string | null): void {
    for (const listener of this.pollsListeners) listener(factoryId);
  }

  private set(state: FeedState): void {
    if (state.live === this.state.live) return;
    this.state = state;
    for (const listener of this.stateListeners) listener(state);
  }

  private emit(messages: readonly LiveAppend[]): void {
    for (const listener of this.appendListeners) listener(messages);
  }

  private open(): void {
    this.close = this.source({
      onHello: () => {
        this.set({ live: true });
        this.emitPolls(null);
      },
      onAppend: (data) => this.queue(data),
      onPolls: (data) => {
        const message = parseMessage(data, livePollsSchema);
        if (message !== null) this.emitPolls(message.factoryId);
      },
      onFactories: () => this.emit([]),
      onError: (closed) => this.failed(closed),
    });
  }

  private queue(data: string): void {
    const message = parseMessage(data, liveAppendSchema);
    if (message === null) return;
    this.batch.push(message);
    if (this.flushTimer !== null) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      const batch = this.batch;
      this.batch = [];
      this.emit(batch);
    }, BATCH_MS);
  }

  private failed(closed: boolean): void {
    this.set({ live: false, since: new Date() });
    // An EventSource retries by itself while the connection is merely dropped; once it gives up,
    // a new one is opened.
    if (!closed) return;
    this.close?.();
    this.close = null;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, RETRY_MS);
  }
}
