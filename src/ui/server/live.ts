/**
 * The live stream (`GET /api/live`, server-sent events). While at least one page is connected,
 * the server checks every factory's log for new events (a read of `MAX(seq)`) every `pollMs`
 * and sends one `append` message per new event: `{ factoryId, seq, taskId, type }`. The page
 * then fetches what it shows. A trigger's poll that starts no task writes no event, so the number
 * of the newest poll in each poll log is read too, and a new one is sent as `polls`:
 * `{ factoryId }`. A turn's events are written when it ends, so what its runner records meanwhile
 * is sent as `turn`: `{ factoryId, taskId }`. What plugins handed the host is kept beside the log and written a moment after
 * an event, so a change of that store's files is sent as `plugins`: `{ factoryId }`. A comment line
 * every 15 s keeps the connection open.
 */
import { statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { extensionStoreFile } from "../../plugins/extension-store.js";
import type { LiveAppend, LivePolls, LiveTurnChange } from "./api-types.js";
import type { UiContext } from "./context.js";
import { startStream } from "./http.js";

export class LiveHub {
  private readonly clients = new Set<ServerResponse>();
  private readonly seqs = new Map<string, number>();
  private readonly pollSeqs = new Map<string, number>();
  /** For each factory: when the record of each task's running turn was last written. */
  private readonly turns = new Map<string, ReadonlyMap<string, number>>();
  /** For each factory: the size and the time of its extension store's files at the last check. */
  private readonly extensions = new Map<string, string>();
  private timer: NodeJS.Timeout | undefined;
  private ping: NodeJS.Timeout | undefined;

  private readonly ctx: UiContext;
  private readonly pollMs: number;

  constructor(ctx: UiContext, pollMs: number) {
    this.ctx = ctx;
    this.pollMs = pollMs;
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
  }

  /**
   * What changes when a plugin's records or its deliveries do: two looks at the folder, no read. An
   * empty write-ahead log is as none: reading the store makes one, and that is no change.
   */
  private extensionMark(factoryId: string): string {
    const file = extensionStoreFile(factoryId, this.ctx.home.env);
    return [file, `${file}-wal`]
      .map((path) => {
        const found = statSync(path, { throwIfNoEntry: false });
        return found === undefined || found.size === 0
          ? ""
          : `${found.size}:${found.mtimeMs}`;
      })
      .join(" ");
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
      for (const entry of this.ctx.home.factories()) {
        const store = this.ctx.home.store(entry);
        this.announcePolls(entry.id, store.maxPollSeq());
        this.announceTurns(entry.id, store.liveTurnTimes());
        this.announcePlugins(entry.id);
        const max = store.maxSeq();
        const last = this.seqs.get(entry.id);
        this.seqs.set(entry.id, max);
        if (last === undefined) {
          // A factory that became readable while pages are open: tell them to reload their data.
          this.send(`event: factories\ndata: {}\n\n`);
          continue;
        }
        if (max <= last) continue;
        for (const row of store.rawEvents({ afterSeq: last, limit: 500 })) {
          if (row.seq > max) break;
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
