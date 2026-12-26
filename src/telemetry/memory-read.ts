/**
 * What the store says of the memory of the runtime's processes (docs/telemetry.md), read only. A
 * number here is always that of a whole process. Beside it stands what ran in the process then, each
 * with the size of its own work, and no share of the memory is given to any of it.
 */
import { accessSync, constants, existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { pidAlive, startedAfter } from "../runtime/presence.js";
import { type Hole, HOLE_MS, holesIn, type Jump, jumpsIn } from "./jumps.js";
import { type MemorySample, SAMPLE_MS, type SampledProcess } from "./memory.js";
import { PROCESS_KINDS, type RecordedSpan } from "./names.js";
import { reading, spanRow } from "./read.js";
import { hasMemory, telemetryFile } from "./store.js";

const samplerRow = z.object({
  process: z.string(),
  pid: z.number(),
  kind: z.enum(PROCESS_KINDS),
  build: z.string(),
  last_at: z.number(),
  ended_at: z.number().nullable(),
});
type SamplerRow = z.infer<typeof samplerRow>;

const sampleRow = z.object({
  process: z.string(),
  at: z.number(),
  rss: z.number(),
  heap: z.number(),
});

/** Which process it is; `process` is the one its operations name in the trace of a task. */
export interface ProcessName extends SampledProcess {
  process: string;
  pid: number;
}

export interface ProcessMemory extends ProcessName {
  running: boolean;
  /** The last sample: what the process holds now, while it runs. */
  last: MemorySample;
  highest: MemorySample;
  /** When samples are missing. */
  missing: Hole[];
}

/** An operation that ran, and the size of its own work. It has no memory of its own. */
export type RanThen = Omit<RecordedSpan, "process">;

export interface ProcessJump extends ProcessName, Jump {
  /** What ran in the process while its memory rose. */
  ran: RanThen[];
}

/** The memory of a process from one moment to another, and what ran in it then. */
export interface ProcessMoment extends ProcessName {
  lowest: MemorySample;
  highest: MemorySample;
  ran: RanThen[];
}

/** Whether the store itself could be used. */
interface Usable {
  /** The file is there and cannot be read. */
  unreadable?: true;
  /** The file is there and this user cannot write it, so samples are missing. */
  unwritable?: true;
}

export interface MemoryReading extends Usable {
  /** The one that was looked at last comes first. */
  processes: ProcessMemory[];
  /** The newest first. */
  jumps: ProcessJump[];
}

export interface MomentReading extends Usable {
  from: number;
  to: number;
  processes: ProcessMoment[];
}

const nameOf = ({ process, pid, kind, build }: SamplerRow): ProcessName => ({
  process,
  pid,
  kind,
  build,
});

function isRunning(row: SamplerRow, now: number): boolean {
  if (row.ended_at !== null || !pidAlive(row.pid)) return false;
  // Silent: it cannot write, or it is gone and another program has its id by now.
  return row.last_at >= now - HOLE_MS || !startedAfter(row.pid, row.last_at);
}

const samplersIn = (db: DatabaseSync): SamplerRow[] =>
  z
    .array(samplerRow)
    .parse(
      db.prepare("SELECT * FROM samplers ORDER BY last_at DESC, process").all(),
    );

/** The samples from `from` to `to`, by process, in the order of time. */
function samplesIn(
  db: DatabaseSync,
  from: number,
  to: number,
): Map<string, MemorySample[]> {
  const rows = db
    .prepare("SELECT * FROM samples WHERE at BETWEEN ? AND ? ORDER BY at")
    .iterate(from, to);
  const of = new Map<string, MemorySample[]>();
  for (const row of rows) {
    const { process, ...sample } = sampleRow.parse(row);
    const own = of.get(process);
    if (own === undefined) of.set(process, [sample]);
    else own.push(sample);
  }
  return of;
}

/** The operations that ran in the process at some time from `from` to `to`, in the order they began. */
function ranIn(
  db: DatabaseSync,
  { process, last_at: last }: SamplerRow,
  { from, to, running }: { from: number; to: number; running: boolean },
): RanThen[] {
  const spans = z.array(spanRow).parse(
    db
      .prepare(
        `SELECT * FROM spans WHERE process = ? AND started_at <= ?
           AND (duration_ms IS NULL OR started_at + duration_ms >= ?)
           ORDER BY started_at, length(id), id`,
      )
      .all(process, to, from),
  );
  return spans.map(({ process: _, ...span }) =>
    span.durationMs === undefined && !running
      ? {
          ...span,
          durationMs: Math.max(0, last - span.startedAt),
          end: "interrupted",
        }
      : span,
  );
}

function memoryOf(
  row: SamplerRow,
  samples: readonly MemorySample[],
  now: number,
): ProcessMemory[] {
  const last = samples.at(-1);
  if (last === undefined) return [];
  const highest = samples.reduce((a, b) => (b.rss > a.rss ? b : a));
  const missing = holesIn(samples);
  const running = isRunning(row, now);
  if (running && now - last.at > HOLE_MS) missing.push({ from: last.at });
  return [{ ...nameOf(row), running, last, highest, missing }];
}

/** Reads with `read`, and says when the file could not be used. */
function usable<T extends object>(
  home: string,
  none: T,
  read: (db: DatabaseSync) => T,
): T & Usable {
  let found: T & Usable;
  try {
    found = reading(home, none, (db) => (hasMemory(db) ? read(db) : none));
  } catch {
    return { ...none, unreadable: true };
  }
  const file = telemetryFile(home);
  try {
    if (existsSync(file)) accessSync(file, constants.W_OK);
    return found;
  } catch {
    return { ...found, unwritable: true };
  }
}

/** Every process there are samples of, and when its memory jumped. */
export const recordedMemory = (home: string, now: number): MemoryReading =>
  usable(home, { processes: [], jumps: [] }, (db) => {
    const samples = samplesIn(db, 0, now);
    const processes: ProcessMemory[] = [];
    const jumps: ProcessJump[] = [];
    for (const row of samplersIn(db)) {
      const own = samples.get(row.process) ?? [];
      const [memory] = memoryOf(row, own, now);
      if (memory === undefined) continue;
      processes.push(memory);
      const { running } = memory;
      for (const jump of jumpsIn(own)) {
        const { from, to } = jump;
        const ran = ranIn(db, row, { from: from.at, to: to.at, running });
        jumps.push({ ...nameOf(row), ...jump, ran });
      }
    }
    jumps.sort((a, b) => b.to.at - a.to.at);
    return { processes, jumps };
  });

/** The processes that were looked at from `from` to `to`, or next to it, and what ran in them then. */
export const recordedMoment = (
  home: string,
  { from, to }: { from: number; to: number },
  now: number,
): MomentReading =>
  usable(home, { from, to, processes: [] }, (db) => {
    // The beat may fall on neither side of a moment by up to its own length.
    const samples = samplesIn(db, from - SAMPLE_MS, to + SAMPLE_MS);
    const processes = samplersIn(db).flatMap((row): ProcessMoment[] => {
      const own = samples.get(row.process) ?? [];
      const [first] = own;
      if (first === undefined) return [];
      const lowest = own.reduce((a, b) => (b.rss < a.rss ? b : a), first);
      const highest = own.reduce((a, b) => (b.rss > a.rss ? b : a), first);
      const running = isRunning(row, now);
      const ran = ranIn(db, row, { from, to, running });
      return [{ ...nameOf(row), lowest, highest, ran }];
    });
    return { from, to, processes };
  });
