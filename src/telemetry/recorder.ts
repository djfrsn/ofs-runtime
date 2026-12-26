/**
 * Records operations for `telemetry.ts`: keeps them in a buffer of a fixed size and writes them to
 * the store of the home a few times a second, each start as well as each end, so that a reader sees
 * what runs and what was running when a process died (docs/telemetry.md).
 *
 * Nothing here throws. A store that cannot be written is said once in a process and tried again
 * every minute; meanwhile the buffer fills, and then operations are dropped and counted.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {
  allowedFacts,
  bucketOf,
  type Facts,
  isFeature,
  isOperation,
  type Operation,
  type RecordedSpan,
  ruleOf,
  type Size,
  type SpanEnd,
} from "./names.js";
import { type SampledProcess, Sampler } from "./memory.js";
import {
  type Count,
  type RecordingProcess,
  telemetryFile,
  TelemetryStore,
} from "./store.js";
import { type Begun, recordedAs, type SpanPlace } from "./telemetry.js";

/** The most spans a process holds: those that are open and those not written yet. */
export const MAX_SPANS = 4096;

/** How long after the first new thing the buffer is written. */
const WRITE_MS = 250;

/** How often the last write is tried while another process is writing. */
const LAST_TRIES = 10;

/** How often the process gives its sign, the store is tidied, and a store that failed is tried again. */
const BEAT_MS = 60_000;

const MINUTE_MS = 60_000;

/** The ids tasks and factories have: another text is none, and is not kept. */
const ID = /^[a-z0-9][a-z0-9-]{0,127}$/;

const idOf = (id: string | undefined): string | undefined =>
  id !== undefined && ID.test(id) ? id : undefined;

const amount = (n: number | undefined): number | undefined =>
  n !== undefined && Number.isSafeInteger(n) && n >= 0 ? n : undefined;

/** SQLite's codes for a file that another process is writing. */
const isBusy = (error: unknown): boolean =>
  error instanceof Error &&
  "errcode" in error &&
  [5, 6].includes(Number(error.errcode) & 0xff);

/** The recorder of each home that this process records in. */
const recorders = new Map<string, Recorder>();

/**
 * The homes of which this process has said that it cannot record there. It outlives a recorder: a
 * task that waits and goes on in one `ofs run` has a new one each time.
 */
const told = new Set<string>();

export class Recorder {
  private readonly home: string;
  private readonly tell: (line: string) => void;
  private readonly by: RecordingProcess;
  private readonly open = new Map<string, RecordedSpan>();
  private readonly unwritten = new Map<string, RecordedSpan>();
  private readonly counts = new Map<string, Count>();
  private made = 0;
  private dropped = 0;
  private store: TelemetryStore | undefined;
  /** The store failed: not tried again before the next beat. */
  private failed = false;
  private users = 0;
  private write: NodeJS.Timeout | undefined;
  private beat: NodeJS.Timeout | undefined;
  private sampler: Sampler | undefined;

  private constructor(home: string, tell: (line: string) => void) {
    this.home = home;
    this.tell = tell;
    this.by = { id: randomBytes(6).toString("hex"), pid: process.pid };
  }

  /**
   * Runs `run` with its operations recorded in the home's store as work of `place`. `tell` hears
   * once when that cannot be done. The recordings of one home share a recorder, which closes the
   * store when the last of them is over.
   */
  static async record<T>(
    { home, tell }: { home: string; tell: (line: string) => void },
    place: SpanPlace,
    run: () => Promise<T>,
  ): Promise<T> {
    const recorder = recorders.get(home) ?? new Recorder(home, tell);
    recorders.set(home, recorder);
    recorder.enter();
    try {
      return await recordedAs(recorder, place, run);
    } finally {
      recorder.leave();
    }
  }

  /**
   * Looks at the memory of this process until the function it gives is called. The operations that
   * are recorded meanwhile share the recorder, so the store has them under the same process. A
   * process has one memory: a second call for the home while the first holds adds nothing.
   */
  static sample(
    { home, tell }: { home: string; tell: (line: string) => void },
    of: SampledProcess,
  ): () => void {
    const recorder = recorders.get(home) ?? new Recorder(home, tell);
    if (recorder.sampler !== undefined) return () => undefined;
    recorders.set(home, recorder);
    recorder.enter();
    const sampler = new Sampler(of, () => recorder.writeSoon());
    recorder.sampler = sampler;
    let over = false;
    return () => {
      if (over) return;
      over = true;
      sampler.end();
      recorder.leave();
    };
  }

  private enter(): void {
    this.users += 1;
    if (this.beat !== undefined) return;
    this.beat = setInterval(() => this.onBeat(), BEAT_MS);
    this.beat.unref();
  }

  private leave(): void {
    this.users -= 1;
    if (this.users > 0) return;
    recorders.delete(this.home);
    clearInterval(this.beat);
    // The last chance: without its end an operation would read as cut.
    for (let left = LAST_TRIES; left > 0 && this.pending; left -= 1)
      this.flush();
    clearTimeout(this.write);
    this.closeStore();
  }

  private get pending(): boolean {
    if (this.failed) return false;
    const memory = this.sampler?.batch !== undefined;
    return memory || this.unwritten.size + this.counts.size > 0;
  }

  begin(name: Operation, place: SpanPlace, facts: Facts | undefined): Begun {
    const span = this.make(name, place);
    if (span === undefined)
      return {
        id: place.parent,
        span: { size: () => undefined, end: () => undefined },
      };
    span.facts = allowedFacts(name, facts);
    this.open.set(span.id, span);
    this.keep(span);
    return {
      id: span.id,
      span: {
        size: ({ rows, bytes, files }: Size) => {
          span.size = {
            rows: amount(rows),
            bytes: amount(bytes),
            files: amount(files),
          };
        },
        end: (how = "ok") => this.end(span, how),
      },
    };
  }

  waited(name: Operation, place: SpanPlace, since: number): void {
    if (!Number.isFinite(since) || since >= Date.now()) return;
    const span = this.make(name, place);
    if (span === undefined) return;
    span.startedAt = Math.round(since);
    this.end(span, "ok");
  }

  count(name: Operation, ms: number): void {
    if (this.users === 0 || !isOperation(name) || !(ms >= 0)) return;
    const { feature } = ruleOf(name);
    const minute = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
    const bucket = bucketOf(ms);
    const key = `${minute} ${name} ${bucket}`;
    const count = this.counts.get(key) ?? {
      minute,
      name,
      feature,
      bucket,
      n: 0,
      ms: 0,
    };
    count.n += 1;
    count.ms += ms;
    // Written with the next beat: a minute has a few of them.
    this.counts.set(key, count);
  }

  /** A new span; undefined when it is not on the list, or there is no room for it. */
  private make(name: Operation, place: SpanPlace): RecordedSpan | undefined {
    if (this.users === 0 || !isOperation(name)) return undefined;
    // An open span keeps its room until its end is written, so an end always has room.
    if (this.open.size + this.unwritten.size >= MAX_SPANS) {
      this.dropped += 1;
      return undefined;
    }
    this.made += 1;
    const { feature } = place;
    return {
      id: `${this.by.id}-${this.made.toString(36)}`,
      parent: place.parent,
      task: idOf(place.task),
      factory: idOf(place.factory),
      process: this.by.id,
      name,
      feature:
        feature !== undefined && isFeature(feature)
          ? feature
          : ruleOf(name).feature,
      startedAt: Date.now(),
      waitedFor: ruleOf(name).waitsFor,
    };
  }

  private end(span: RecordedSpan, how: SpanEnd): void {
    if (span.end !== undefined || this.users === 0) return;
    span.durationMs = Math.max(0, Date.now() - span.startedAt);
    span.end = how;
    if (span.waitedFor !== undefined) span.waitedMs = span.durationMs;
    this.open.delete(span.id);
    this.keep(span);
  }

  private keep(span: RecordedSpan): void {
    this.unwritten.set(span.id, span);
    this.writeSoon();
  }

  private writeSoon(): void {
    if (this.failed || this.write !== undefined) return;
    this.write = setTimeout(() => {
      this.write = undefined;
      this.flush();
    }, WRITE_MS);
    this.write.unref();
  }

  private onBeat(): void {
    this.failed = false;
    try {
      // Somebody deleted the file: what is open goes into the new one.
      if (this.store !== undefined && !existsSync(telemetryFile(this.home))) {
        this.closeStore();
        for (const span of this.open.values())
          this.unwritten.set(span.id, span);
      }
    } catch {
      // The write below finds out.
    }
    this.flush();
    if (this.failed) return;
    try {
      this.store?.tidy(Date.now());
    } catch (error) {
      this.fail(error);
    }
  }

  /** Writes what is new, and with it that this process is there. */
  private flush(): void {
    if (this.failed) return;
    try {
      if (this.store === undefined) {
        this.store = new TelemetryStore(this.home);
        this.store.tidy(Date.now());
      }
      this.store.write(this.by, Date.now(), {
        spans: this.unwritten.values(),
        counts: this.counts.values(),
        dropped: this.dropped,
        memory: this.sampler?.batch,
      });
      this.sampler?.written();
      this.unwritten.clear();
      this.counts.clear();
      this.dropped = 0;
    } catch (error) {
      this.fail(error);
    }
  }

  private fail(error: unknown): void {
    // Another process writes: the next try brings it all.
    if (isBusy(error)) {
      this.writeSoon();
      return;
    }
    this.failed = true;
    this.closeStore();
    // Without a home there is nothing yet that could be recorded.
    if (told.has(this.home) || !existsSync(this.home)) return;
    told.add(this.home);
    const why = error instanceof Error ? error.message : String(error);
    this.tell(
      `what the runtime's operations take is not recorded: ${telemetryFile(this.home)}: ${why}. Tasks run as always. If the file is damaged, delete it (docs/telemetry.md)`,
    );
  }

  private closeStore(): void {
    try {
      this.store?.close();
    } catch {
      // It is given up either way.
    }
    this.store = undefined;
  }
}
