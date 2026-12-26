/**
 * A person's messages into a turn that is running (docs/execution.md, "A person's message to a
 * running task"). `ofs say` only writes to the log, usually from another process, so while a turn
 * runs its runner looks there, and hands what waits for the worker to the agent. A message sent to
 * be held until the turn ends (`after-turn`) is left there for the worker's next prompt.
 *
 * Nothing is written here: the turn's step commits `message.delivered` for what the agent took and
 * read. A message it did not take, or took too late to read, waits on in the log, and a runner that dies before the commit leaves it
 * there, so in both cases the earlier rule delivers it.
 */
import type { Steer } from "../model/steer.js";
import type { TurnResult } from "../model/types.js";
import { DEFAULT_CANCEL_POLL_MS } from "./cancel-watch.js";
import type { EventOf } from "./events.js";
import { pendingMessages } from "./message-log.js";
import { messagesDuringTurn } from "./prompts.js";
import type { Store } from "./store.js";

interface TurnMessagesAsk {
  store: Store;
  taskId: string;
  worker: string;
  /** The messages the turn's prompt holds. */
  carried: readonly EventOf<"message.sent">[];
  /** The run's: nothing is handed over once it was stopped. */
  signal: AbortSignal;
  /** How often the log is read. Default 500 ms. */
  pollMs: number | undefined;
  /** Told as the agent takes some: the log says so only when the turn is committed. */
  onTaken: (ids: readonly string[]) => void;
}

/** Messages the agent took into the turn together. */
interface Taken {
  /** The ids of their `message.sent`, oldest first. */
  ids: string[];
  /** When it took them, by the store's clock as the other times of a message are. */
  at: string;
  /** What it was sent. */
  text: string;
}

export class TurnMessages {
  private readonly ask: TurnMessagesAsk;
  /** The ids of those the agent has, from the prompt or since. */
  private readonly has: Set<string>;
  private readonly heard: Taken[] = [];
  private timer: NodeJS.Timeout | undefined;
  /** The hand-over under way: one at a time, so that messages arrive in their order. */
  private handing: Promise<void> | undefined;

  constructor(ask: TurnMessagesAsk) {
    this.ask = ask;
    this.has = new Set(ask.carried.map(({ id }) => id));
  }

  /** The turn's agent takes messages (`TurnRequest.onSteerable`): looks for them until `stop`. */
  readonly begin = (steer: Steer): void => {
    const every = Math.max(10, this.ask.pollMs ?? DEFAULT_CANCEL_POLL_MS);
    this.timer = setInterval(() => this.look(steer), every);
    this.timer.unref();
  };

  private look(steer: Steer): void {
    if (this.handing !== undefined || this.ask.signal.aborted) return;
    const waiting = this.waiting();
    if (waiting.length === 0) return;
    this.handing = this.hand(steer, waiting).finally(() => {
      this.handing = undefined;
    });
  }

  private waiting(): EventOf<"message.sent">[] {
    const { store, taskId, worker } = this.ask;
    try {
      return pendingMessages(store, taskId, worker).filter(
        ({ id, payload }) => payload.way !== "after-turn" && !this.has.has(id),
      );
    } catch {
      // The store may be busy: the next look reads it again.
      return [];
    }
  }

  /** One that the agent did not take is found by the next look, or waits for the turn's end. */
  private async hand(
    steer: Steer,
    waiting: readonly EventOf<"message.sent">[],
  ): Promise<void> {
    const text = messagesDuringTurn(waiting.map(({ payload }) => payload));
    if (!(await steer(text))) return;
    const ids = waiting.map(({ id }) => id);
    for (const id of ids) this.has.add(id);
    const at = new Date(this.ask.store.now()).toISOString();
    this.heard.push({ ids, at, text });
    this.ask.onTaken(ids);
  }

  /** The turn has returned, however it ended: nothing more is handed over. */
  stop(): void {
    clearInterval(this.timer);
  }

  /**
   * What the agent took into the turn that gave `result` and went on to read. None of it when the
   * agent says the turn was cancelled: it may have stopped before that.
   */
  async read(result: TurnResult): Promise<readonly Taken[]> {
    await this.handing;
    if (result.stopReason === "cancelled") return [];
    const { length } = this.heard;
    return this.heard.slice(
      0,
      Math.max(0, length - (result.unreadMessages ?? 0)),
    );
  }
}
