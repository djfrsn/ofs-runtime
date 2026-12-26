/**
 * Keeps the record of the turn a runner is running (`LiveTurnRecord`) up to date while the turn
 * runs, so that `ofs show <task> --times` made in another process can say what the agent is doing
 * with its time (docs/cli.md, 394).
 *
 * The record is written by the runner's own process, and `node:sqlite` writes synchronously: a
 * write inside a turn holds the event loop while it waits for the database's writer. So the calls
 * the collector reports are kept **in memory** and written at most once every `everyMs`: once as
 * soon as they change (so a command that has just started is in the report at once) and once more
 * at the end of that interval when they changed again meanwhile (so the last state is never left
 * unwritten). A write that did not happen — another process held the writer, and this one never
 * waits for it — is tried again, by the next update and by a flush of its own, because what it
 * failed to write is what a reader needs: the start of a command that runs for forty minutes, or
 * the end of one that has stopped. A run that was stopped writes nothing more.
 */
import type { ToolCallRecord } from "../model/types.js";
import type { NewestOfTurn } from "../model/conversation.js";
import type { LiveTurnRecord } from "./store.js";

const NOTHING = (): NewestOfTurn => ({ output: new Map(), thoughts: [] });

/** How long the writer leaves between two writes of one turn's record. */
const LIVE_TURN_WRITE_MS = 2000;

/** How soon a write that did not happen is tried again, when nothing else happens first. */
const RETRY_MS = 50;

/** What the writer needs of the store. */
export interface LiveTurnSink {
  putLiveTurn(turn: LiveTurnRecord): boolean;
  clearLiveTurn(taskId: string, sessionKey: string, runner: string): void;
}

/** The turn being recorded: which task, conversation, start event and runner it belongs to. */
export interface LiveTurnId {
  taskId: string;
  sessionKey: string;
  startedEvent: string;
  runner: string;
}

/** How a later flush is arranged; it returns the way to call it off. */
export type LiveTurnSchedule = (run: () => void, afterMs: number) => () => void;

/** A timer that never keeps a process alive on its own. */
const timerSchedule: LiveTurnSchedule = (run, afterMs) => {
  const timer = setTimeout(run, afterMs);
  timer.unref?.();
  return () => clearTimeout(timer);
};

export interface LiveTurnOptions {
  /** The clock the record's times are read from, in milliseconds. Default `Date.now`. */
  now?: () => number;
  /** At most one write per this many milliseconds. Default `LIVE_TURN_WRITE_MS`. */
  everyMs?: number;
  /** True when the run was stopped (cancelled, or the lease lost): nothing more is written. */
  stopped?: () => boolean;
  /** How a flush that is due later is arranged. Default a timer; tests give their own. */
  schedule?: LiveTurnSchedule;
}

export class LiveTurnWriter {
  private readonly sink: LiveTurnSink;
  private readonly id: LiveTurnId;
  private readonly now: () => number;
  private readonly everyMs: number;
  private readonly stopped: () => boolean;
  private readonly schedule: LiveTurnSchedule;
  private readonly startedAt: number;
  private calls: readonly ToolCallRecord[] = [];
  private newest: () => NewestOfTurn = NOTHING;
  /** The ids of the messages the agent has in this turn. */
  private readonly messages: string[] = [];
  private writtenAt = 0;
  /** True when the last write did not happen: the record in the store is behind what is known. */
  private unwritten = false;
  private cancel: (() => void) | undefined;
  private done = false;

  constructor(
    sink: LiveTurnSink,
    id: LiveTurnId,
    options: LiveTurnOptions = {},
  ) {
    this.sink = sink;
    this.id = id;
    this.now = options.now ?? Date.now;
    this.everyMs = options.everyMs ?? LIVE_TURN_WRITE_MS;
    this.stopped = options.stopped ?? (() => false);
    this.schedule = options.schedule ?? timerSchedule;
    this.startedAt = this.now();
  }

  /**
   * Records the turn with no tool call yet: a report made at once says it is running. `carried`
   * are the messages its prompt holds.
   */
  start(carried: readonly string[] = []): void {
    this.took(carried);
  }

  /** The agent has these messages now. Written at once: they are few, and a person waits for it. */
  took(ids: readonly string[]): void {
    this.messages.push(...ids);
    this.write();
  }

  /**
   * The calls the collector has so far. Written now when the interval has passed or when the
   * store still holds nothing of what is known, else at the end of the interval. `newest` gives what
   * those that run wrote last and what the agent thinks; it is asked at each write.
   */
  update(
    calls: readonly ToolCallRecord[],
    newest: () => NewestOfTurn = NOTHING,
  ): void {
    if (this.done) return;
    this.calls = calls;
    this.newest = newest;
    if (this.unwritten || this.now() - this.writtenAt >= this.everyMs) {
      this.write();
      return;
    }
    this.arm(Math.max(0, this.everyMs - (this.now() - this.writtenAt)));
  }

  /**
   * Stops writing and leaves the record where it is: the runner is going down in the middle of
   * the turn (a crash), which is the case the record exists for. The report tells such a record
   * from a running turn by the task's lease, which a dead runner stops renewing.
   */
  detach(): void {
    this.done = true;
    this.cancelPending();
  }

  /** Forgets the record: the turn has returned, however it ended. */
  finish(): void {
    this.detach();
    try {
      this.sink.clearLiveTurn(
        this.id.taskId,
        this.id.sessionKey,
        this.id.runner,
      );
    } catch {
      // Nothing: the record is ignored once this runner's lease is gone.
    }
  }

  private cancelPending(): void {
    this.cancel?.();
    this.cancel = undefined;
  }

  /** The next flush, `wait` milliseconds from now; one that is already arranged stands. */
  private arm(wait: number): void {
    if (this.done || this.cancel !== undefined) return;
    this.cancel = this.schedule(() => {
      this.cancel = undefined;
      this.write();
    }, wait);
  }

  /**
   * One write. A flush that was due is cancelled by it, so two writes never follow each other
   * inside the interval. Recording where the time goes never fails a turn: a store that refuses
   * the write (a read-only area, a closed database, another runner holding the task, or another
   * process writing at that moment) costs the report its split and nothing else — and a write
   * that did not happen arms the next flush, so the record catches up by itself.
   */
  private write(): void {
    if (this.done || this.stopped()) return;
    this.cancelPending();
    this.writtenAt = this.now();
    let written = false;
    try {
      const { output: wrote, thoughts } = this.newest();
      written = this.sink.putLiveTurn({
        ...this.id,
        startedAt: this.startedAt,
        updatedAt: this.writtenAt,
        toolCalls: this.calls.map((call, at) => {
          const output = wrote.get(at + 1);
          return output === undefined ? call : { ...call, output };
        }),
        ...(thoughts.length > 0 && { thoughts: [...thoughts] }),
        ...(this.messages.length > 0 && { messages: [...this.messages] }),
      });
    } catch {
      // Nothing: the report falls back to what the log says.
    }
    this.unwritten = !written;
    if (!written) this.arm(Math.max(this.everyMs, RETRY_MS));
  }
}
