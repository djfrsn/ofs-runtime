/**
 * Keeps the record of the turn a runner is running (`LiveTurnRecord`) up to date while the turn
 * runs, so that `ofs show <task> --times` made in another process can say what the agent is doing
 * with its time (docs/cli.md, D-live-turn-1).
 *
 * The record is written by the runner's own process, and `node:sqlite` writes synchronously: a
 * write inside a turn holds the event loop while it waits for the database's writer. So the calls
 * the collector reports are kept **in memory** and written at most once every `everyMs`: once as
 * soon as they change (so a command that has just started is in the report at once) and once more
 * at the end of that interval when they changed again meanwhile (so the last state is never left
 * unwritten). A run that was stopped writes nothing more.
 */
import type { ToolCallRecord } from "../model/types.js";
import type { LiveTurnRecord } from "./store.js";

/** How long the writer leaves between two writes of one turn's record. */
const LIVE_TURN_WRITE_MS = 2000;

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

export interface LiveTurnOptions {
  /** The clock the record's times are read from, in milliseconds. Default `Date.now`. */
  now?: () => number;
  /** At most one write per this many milliseconds. Default `LIVE_TURN_WRITE_MS`. */
  everyMs?: number;
  /** True when the run was stopped (cancelled, or the lease lost): nothing more is written. */
  stopped?: () => boolean;
}

export class LiveTurnWriter {
  private readonly sink: LiveTurnSink;
  private readonly id: LiveTurnId;
  private readonly now: () => number;
  private readonly everyMs: number;
  private readonly stopped: () => boolean;
  private readonly startedAt: number;
  private calls: readonly ToolCallRecord[] = [];
  private writtenAt = 0;
  private pending: ReturnType<typeof setTimeout> | undefined;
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
    this.startedAt = this.now();
  }

  /** Records the turn with no tool call yet: a report made at once says it is running. */
  start(): void {
    this.write();
  }

  /** The calls the collector has so far. Written now, or at the end of the interval. */
  update(calls: readonly ToolCallRecord[]): void {
    if (this.done) return;
    this.calls = calls;
    if (this.now() - this.writtenAt >= this.everyMs) {
      this.write();
      return;
    }
    if (this.pending !== undefined) return;
    const wait = Math.max(0, this.everyMs - (this.now() - this.writtenAt));
    this.pending = setTimeout(() => {
      this.pending = undefined;
      this.write();
    }, wait);
    // A record of a turn never keeps a process alive on its own.
    this.pending.unref?.();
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
    if (this.pending !== undefined) clearTimeout(this.pending);
    this.pending = undefined;
  }

  /**
   * One write. A flush that was due is cancelled by it, so two writes never follow each other
   * inside the interval. Recording where the time goes never fails a turn: a store that refuses
   * the write (a read-only area, a closed database, another runner holding the task, or another
   * process writing at that moment) costs the report its split and nothing else.
   */
  private write(): void {
    if (this.done || this.stopped()) return;
    this.cancelPending();
    this.writtenAt = this.now();
    try {
      this.sink.putLiveTurn({
        ...this.id,
        startedAt: this.startedAt,
        updatedAt: this.writtenAt,
        toolCalls: [...this.calls],
      });
    } catch {
      // Nothing: the report falls back to what the log says.
    }
  }
}
