/**
 * The memory of this process, looked at on a steady beat (docs/telemetry.md). A sample says how much
 * the whole process held at a moment, and never which operation held it: `memory-read.ts` says what
 * ran then. `recorder.ts` writes the samples, with its operations.
 */
import type { ProcessKind } from "./names.js";

/** How often a process looks at its memory. */
export const SAMPLE_MS = 15_000;

/** The most samples a process holds that are not written yet: an hour of them. */
export const MAX_SAMPLES = 240;

/** What one look says. */
export interface MemorySample {
  /** Milliseconds since the epoch. */
  at: number;
  /** The memory of the process that is resident, in bytes. */
  rss: number;
  /** The part of the JavaScript heap that is in use, in bytes. */
  heap: number;
}

/** The process whose memory it is. */
export interface SampledProcess {
  kind: ProcessKind;
  /** The version of the package. */
  build: string;
}

/** What is new of a process since the last write. */
export interface SampleBatch extends SampledProcess {
  samples: readonly MemorySample[];
  /** When the process stopped looking, because its work was over. */
  endedAt: number | undefined;
}

export class Sampler {
  private readonly of: SampledProcess;
  private readonly onNew: () => void;
  private readonly beat: NodeJS.Timeout;
  private samples: MemorySample[] = [];
  private endedAt: number | undefined;

  /** Looks now and with every beat; `onNew` hears each time that there is something to write. */
  constructor(of: SampledProcess, onNew: () => void) {
    this.of = of;
    this.onNew = onNew;
    this.beat = setInterval(() => this.look(), SAMPLE_MS);
    this.beat.unref();
    this.look();
  }

  private look(): void {
    try {
      const { rss, heapUsed } = process.memoryUsage();
      this.samples.push({ at: Date.now(), rss, heap: heapUsed });
    } catch {
      // The system does not say: a sample is missing, and a reader sees that.
      return;
    }
    // A reader is told of the hole that this leaves.
    if (this.samples.length > MAX_SAMPLES) this.samples.shift();
    this.onNew();
  }

  /** What is not written yet; undefined when that is nothing. */
  get batch(): SampleBatch | undefined {
    const { samples, endedAt } = this;
    return samples.length === 0 ? undefined : { ...this.of, samples, endedAt };
  }

  /** The batch is in the store. */
  written(): void {
    this.samples = [];
  }

  /** Looks a last time, and no more. */
  end(): void {
    clearInterval(this.beat);
    this.endedAt = Date.now();
    this.look();
  }
}
