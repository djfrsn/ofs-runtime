/**
 * The live stream (`GET /api/live`, server-sent events). While at least one page is connected,
 * the server checks every factory's log for new events (a read of `MAX(seq)`) every `pollMs`
 * and sends one `append` message per new event: `{ factoryId, seq, taskId, type }`. The page
 * then fetches what it shows. A trigger's poll that starts no task writes no event, so the number
 * of the newest poll in each poll log is read too, and a new one is sent as `polls`:
 * `{ factoryId }`. A turn's events are written when it ends, so what its runner records meanwhile
 * is sent as `turn`: `{ factoryId, taskId }`. What plugins handed the host is kept beside the log and written a moment after
 * an event, so a change of that store's files is sent as `plugins`: `{ factoryId }`. Benchmarks have
 * a store of their own: when its files change it is looked into, and a new event of a run or of a
 * task's check is sent as `bench`: `{ factoryId }`. When a branch that a plan or its landed work is read from moves,
 * or the factory's queue changes, `plans` is sent: `{ factoryId }` (`plans/watch.ts`). A comment line every 15 s keeps the connection open.
 */
import { statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import type { EventType } from "../../exec/events.js";
import { extensionStoreFile } from "../../plugins/extension-store.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { benchFolder, withStore } from "../../runtime/bench-read.js";
import type { LiveAppend, LivePolls, LiveTurnChange } from "./api-types.js";
import type { UiContext } from "./context.js";
import { startStream } from "./http.js";
import { PlansWatch } from "./plans/watch.js";

/** What changes the page of a benchmark run or of a suite; not every event of each trial's own task. */
const BENCH_EVENTS = [
  "bench.run.queued",
  "bench.run.hurried",
  "bench.run.cancelled",
  "bench.run.trial.started",
  "bench.run.trial.ended",
  "bench.run.trial.judged",
  "bench.run.waiting",
  "bench.run.ended",
  "bench.task.checked",
  "bench.task.read",
  "bench.task.decided",
] as const satisfies readonly EventType[];

/** A factory's benchmark store at the last check: its files, and the end of its log. */
interface BenchLook {
  mark: string;
  seq: number;
}

interface BenchSeen {
  readonly look: BenchLook;
  /** Something a page shows of it is new. */
  readonly news: boolean;
}

/**
 * What changes when a store is written: two looks at the folder, no read. An empty write-ahead log is
 * as none: reading the store makes one, and that is no change.
 */
const markOf = (file: string): string =>
  [file, `${file}-wal`]
    .map((path) => {
      const found = statSync(path, { throwIfNoEntry: false });
      return found === undefined || found.size === 0
        ? ""
        : `${found.size}:${found.mtimeMs}`;
    })
    .join(" ");

/** The most events of a factory that one check tells of; the next goes on after them. */
const APPENDS = 500;

export class LiveHub {
  private readonly clients = new Set<ServerResponse>();
  private readonly seqs = new Map<string, number>();
  private readonly pollSeqs = new Map<string, number>();
  /** For each factory: when the record of each task's running turn was last written. */
  private readonly turns = new Map<string, ReadonlyMap<string, number>>();
  /** For each factory: the size and the time of its extension store's files at the last check. */
  private readonly extensions = new Map<string, string>();
  private readonly benches = new Map<string, BenchLook>();
  private readonly plans: PlansWatch;
  private timer: NodeJS.Timeout | undefined;
  private ping: NodeJS.Timeout | undefined;

  private readonly ctx: UiContext;
  private readonly pollMs: number;

  constructor(ctx: UiContext, pollMs: number) {
    this.ctx = ctx;
    this.pollMs = pollMs;
    this.plans = new PlansWatch(ctx, (factoryId) => {
      const message: LivePolls = { factoryId };
      this.send(`event: plans\ndata: ${JSON.stringify(message)}\n\n`);
    });
  }

  connect(res: ServerResponse): void {
    startStream(res);
    // Reconnect after 2 s when the connection drops.
    res.write(
      `retry: 2000\nevent: hello\ndata: ${JSON.stringify({ now: this.ctx.nowIso() })}\n\n`,
    );
    if (this.clients.size === 0) this.prime();
    this.clients.add(res);
    res.on("close", () => {
      this.clients.delete(res);
      if (this.clients.size === 0) this.stop();
    });
    this.start();
  }

  /** Ends every stream (on shutdown). */
  closeAll(): void {
    this.stop();
    for (const res of this.clients) res.end();
    this.clients.clear();
  }

  private prime(): void {
    for (const entry of this.ctx.home.factories()) {
      const store = this.ctx.home.store(entry);
      this.seqs.set(entry.id, store.maxSeq());
      this.pollSeqs.set(entry.id, store.maxPollSeq());
      this.turns.set(entry.id, store.liveTurnTimes());
      this.extensions.set(entry.id, this.extensionMark(entry.id));
    }
    // Of every factory: one that never ran a task has no log of its own, and may have benchmarks.
    for (const entry of this.ctx.home.registered())
      this.benches.set(entry.id, this.lookAtBench(entry).look);
    this.plans.look();
  }

  private extensionMark(factoryId: string): string {
    return markOf(extensionStoreFile(factoryId, this.ctx.home.env));
  }

  /** The store as it is now, and whether something a page shows of it is new since `last`. */
  private lookAtBench(entry: RegisteredFactory, last?: BenchLook): BenchSeen {
    const { env } = this.ctx.home;
    // Before the read, so that what is written during it is looked at again.
    const mark = markOf(benchFolder(entry, env).stateDb);
    if (last?.mark === mark) return { look: last, news: false };
    const afterSeq = last?.seq ?? 0;
    try {
      const read = withStore(entry, env, (store) => ({
        seq: store.maxSeq(),
        news:
          last !== undefined &&
          store.rawEvents({ afterSeq, types: BENCH_EVENTS, limit: 1 }).length >
            0,
      }));
      return {
        look: { mark, seq: read?.seq ?? afterSeq },
        news: read?.news ?? false,
      };
    } catch {
      // Busy or unreadable: without its mark the next poll tries again, and the other factories go on.
      return { look: { mark: "unread", seq: afterSeq }, news: false };
    }
  }

  /** Tells the pages when a benchmark run of the factory, or a check of a task, went on. */
  private announceBench(entry: RegisteredFactory): void {
    const last = this.benches.get(entry.id);
    const { look, news } = this.lookAtBench(entry, last);
    this.benches.set(entry.id, look);
    if (!news) return;
    const message: LivePolls = { factoryId: entry.id };
    this.send(`event: bench\ndata: ${JSON.stringify(message)}\n\n`);
  }

  /** Tells the pages when what plugins handed the host for the factory has changed. */
  private announcePlugins(factoryId: string): void {
    const mark = this.extensionMark(factoryId);
    const last = this.extensions.get(factoryId);
    this.extensions.set(factoryId, mark);
    if (last === undefined || mark === last) return;
    const message: LivePolls = { factoryId };
    this.send(`event: plugins\ndata: ${JSON.stringify(message)}\n\n`);
  }

  private start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.poll(), this.pollMs);
    this.ping = setInterval(() => this.send(": ping\n\n"), 15_000);
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.ping) clearInterval(this.ping);
    this.timer = undefined;
    this.ping = undefined;
  }

  private send(text: string): void {
    for (const res of this.clients) res.write(text);
  }

  /** Tells the pages when the factory's poll log holds a poll it did not at the last check. */
  private announcePolls(factoryId: string, newest: number): void {
    const last = this.pollSeqs.get(factoryId);
    this.pollSeqs.set(factoryId, newest);
    if (last === undefined || newest === last) return;
    const message: LivePolls = { factoryId };
    this.send(`event: polls\ndata: ${JSON.stringify(message)}\n\n`);
  }

  /**
   * Tells the pages which tasks' agents did something in the middle of a turn. The log says
   * nothing of it before the turn ends, and it is the log that says that it has.
   */
  private announceTurns(
    factoryId: string,
    times: ReadonlyMap<string, number>,
  ): void {
    const last = this.turns.get(factoryId);
    this.turns.set(factoryId, times);
    if (last === undefined) return;
    for (const [taskId, at] of times) {
      if (last.get(taskId) === at) continue;
      const message: LiveTurnChange = { factoryId, taskId };
      this.send(`event: turn\ndata: ${JSON.stringify(message)}\n\n`);
    }
  }

  /** One check of every factory's log. Exposed for tests. */
  poll(): void {
    try {
      this.plans.look();
      for (const entry of this.ctx.home.registered()) this.announceBench(entry);
      for (const entry of this.ctx.home.factories()) {
        const store = this.ctx.home.store(entry);
        this.announcePolls(entry.id, store.maxPollSeq());
        this.announceTurns(entry.id, store.liveTurnTimes());
        this.announcePlugins(entry.id);
        const max = store.maxSeq();
        const last = this.seqs.get(entry.id);
        if (last === undefined) {
          this.seqs.set(entry.id, max);
          // A factory that became readable while pages are open: tell them to reload their data.
          this.send(`event: factories\ndata: {}\n\n`);
          continue;
        }
        if (max <= last) continue;
        const rows = store.rawEvents({ afterSeq: last, limit: APPENDS });
        // What is beyond them is for the next check.
        this.seqs.set(entry.id, rows.at(-1)?.seq ?? max);
        for (const row of rows) {
          const message: LiveAppend = {
            factoryId: entry.id,
            seq: row.seq,
            taskId: row.taskId,
            type: row.type,
          };
          this.send(`event: append\ndata: ${JSON.stringify(message)}\n\n`);
        }
      }
    } catch {
      // A store busy or briefly unreadable: the next poll tries again.
    }
  }
}
