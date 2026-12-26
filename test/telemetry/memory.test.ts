// @module-tag data
/**
 * The memory of the runtime's processes: what is recorded on the beat, how long it is kept, and what
 * `ofs trace --memory` says of it. The clock and the memory are the test's own.
 */
import { rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Jump, jumpsIn } from "../../src/telemetry/jumps.js";
import { MAX_SAMPLES, SAMPLE_MS } from "../../src/telemetry/memory.js";
import {
  type MemoryReading,
  recordedMemory,
  recordedMoment,
} from "../../src/telemetry/memory-read.js";
import type { ProcessKind } from "../../src/telemetry/names.js";
import { recordedOf } from "../../src/telemetry/read.js";
import { Recorder } from "../../src/telemetry/recorder.js";
import {
  DAY_MS,
  telemetryFile,
  TelemetryStore,
} from "../../src/telemetry/store.js";
import { telemetry } from "../../src/telemetry/telemetry.js";
import { DEAD_PID } from "../helpers/dead-pid.js";
import { cli, present, useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const MB = 1e6;
const MINUTE = 60_000;
/** A sample is in the store by this long after it was taken. */
const WRITTEN = 1000;
const START = Date.parse("2026-12-26T12:00:00Z");
const AT = { factory: "sample", task: "t-aaaa" };

let rss = 100 * MB;

beforeEach(() => {
  rss = 100 * MB;
  vi.useFakeTimers({
    now: START,
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  vi.spyOn(process, "memoryUsage").mockImplementation(() => ({
    rss,
    heapTotal: rss,
    heapUsed: rss / 2,
    external: 0,
    arrayBuffers: 0,
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const sample = (home: string, kind: ProcessKind = "runner") => {
  const said: string[] = [];
  const hear = (line: string) => void said.push(line);
  const stop = Recorder.sample({ home, tell: hear }, { kind, build: "1.2.3" });
  return { said, stop };
};

const tell = () => undefined;

const read = (home: string): MemoryReading => recordedMemory(home, Date.now());

const textOf = async (home: string, ...more: string[]): Promise<string> => {
  const ran = await cli(["trace", "--memory", ...more], { home });
  expect(ran.code, ran.err).toBe(0);
  return ran.out;
};

describe("the memory of a process", () => {
  it("is looked at with every beat, and read with its highest and when that was (AC1)", async () => {
    const home = temp("home");
    const { stop } = sample(home);
    vi.advanceTimersByTime(MINUTE);
    rss = 130 * MB;
    vi.advanceTimersByTime(SAMPLE_MS);
    const highestAt = Date.now();
    rss = 110 * MB;
    vi.advanceTimersByTime(MINUTE);
    const lastAt = Date.now();
    vi.advanceTimersByTime(WRITTEN);
    const [running] = read(home).processes;
    expect(running).toMatchObject({
      kind: "runner",
      pid: process.pid,
      build: "1.2.3",
      running: true,
      last: { at: lastAt, rss: 110 * MB, heap: 55 * MB },
      highest: { at: highestAt, rss: 130 * MB },
      missing: [],
    });
    expect(await textOf(home)).toContain(
      `runner ${process.pid} (1.2.3): now 110.0 MB (heap 55.0 MB), highest 130.0 MB at 2026-12-26T12:01:15.000Z\n`,
    );
    stop();
    stop();
    expect(read(home).processes).toMatchObject([{ running: false }]);
    expect(await textOf(home)).toContain("ended, last at 2026-12-26T12:02:16");
    // It looks no more.
    vi.advanceTimersByTime(MINUTE);
    expect(read(home).processes[0]?.last.at).toBe(lastAt + WRITTEN);
  });

  it("is one line for each process", async () => {
    const home = temp("home");
    sample(home, "control-room").stop();
    vi.advanceTimersByTime(MINUTE);
    sample(home).stop();
    const { processes } = read(home);
    expect(processes.map(({ kind }) => kind)).toEqual([
      "runner",
      "control-room",
    ]);
    expect(await textOf(home)).toMatch(/ {2}runner .+\n {2}control room .+\n/);
  });

  it("holds numbers, a kind and a version, and nothing else", () => {
    const home = temp("home");
    sample(home).stop();
    const db = new DatabaseSync(telemetryFile(home), { readOnly: true });
    const rows = ["samplers", "samples"].map((table) =>
      Object.keys(present(db.prepare(`SELECT * FROM ${table}`).get(), table)),
    );
    db.close();
    expect(rows).toEqual([
      ["process", "pid", "kind", "build", "last_at", "ended_at"],
      ["at", "process", "rss", "heap"],
    ]);
  });
});

describe("a jump", () => {
  const minutes = (n: number) => vi.advanceTimersByTime(n * MINUTE);

  it("is listed with the operations and steps that ran in the process then (AC2, AC3)", async () => {
    const home = temp("home");
    const { stop } = sample(home);
    minutes(6);
    // Over before the rise, and not of it.
    await Recorder.record({ home, tell }, AT, async () => {
      await Promise.resolve();
      telemetry.span("state.save", {}, () => undefined);
    });
    minutes(1);
    await Recorder.record({ home, tell }, AT, () =>
      telemetry.span(
        "step.run",
        { facts: { phase: "turn" } },
        async (): Promise<void> => {
          await telemetry.span("turn.save", {}, async (span) => {
            await Promise.resolve();
            span.size({ bytes: 4096 });
            rss = 150 * MB;
            vi.advanceTimersByTime(SAMPLE_MS);
          });
        },
      ),
    );
    const roseAt = Date.now();
    minutes(7);
    const { jumps } = read(home);
    expect(jumps).toHaveLength(1);
    const [jump] = jumps;
    expect(jump).toMatchObject({
      kind: "runner",
      before: 100 * MB,
      after: 150 * MB,
      from: { at: roseAt - SAMPLE_MS },
      to: { at: roseAt },
      ran: [
        { name: "step.run", facts: { phase: "turn" }, task: "t-aaaa" },
        { name: "turn.save", size: { bytes: 4096 }, task: "t-aaaa" },
      ],
    });
    // An operation has its own size and no memory.
    for (const span of present(jump, "the jump").ran)
      expect(Object.keys(span)).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/rss|heap|memory/i)]),
      );
    const text = await textOf(home);
    expect(text).toContain(
      `jumps, of a whole process\n  2026-12-26T12:07:15.000Z runner ${process.pid} (1.2.3): from 100.0 MB to 150.0 MB\n`,
    );
    expect(text).toContain("      t-aaaa step.run turn: 15.0 s\n");
    expect(text).toContain("      t-aaaa turn.save: 15.0 s, 4096 bytes\n");
    expect(text).not.toContain("state.save");
    // The same for any moment, and nothing of the memory in the trace of the task.
    const at = await textOf(home, "--at", "2026-12-26T12:07:05Z");
    expect(at).toContain("100.0 MB to 150.0 MB, the whole process\n");
    expect(at).toContain("t-aaaa turn.save: 15.0 s, 4096 bytes\n");
    const trace = JSON.stringify(recordedOf(home, AT, Date.now()).spans);
    expect(trace).not.toMatch(/rss|heap/);
    stop();
  });

  it("is told of a time from one moment to another", async () => {
    const home = temp("home");
    const { stop } = sample(home);
    minutes(3);
    const span = { from: START + MINUTE, to: START + 2 * MINUTE };
    expect(recordedMoment(home, span, Date.now()).processes).toMatchObject([
      { lowest: { rss: 100 * MB }, highest: { rss: 100 * MB }, ran: [] },
    ]);
    const before = "2026-12-26T10:00:00Z/2026-12-26T11:00:00Z";
    expect(await textOf(home, "--at", before)).toContain("samples are missing");
    stop();
    for (const args of [
      ["--memory", "--at", "soon"],
      ["--memory", "--at", "2026-12-26T11:00Z/2026-12-26T10:00Z"],
      ["--memory", "t-aaaa"],
      ["t-aaaa", "--at", "2026-12-26"],
      [],
    ]) {
      const refused = await cli(["trace", ...args], { home });
      expect(refused.code, args.join(" ")).toBe(2);
      expect(refused.out).toBe("");
    }
  });

  /** The jumps of memory that is `at(minute)` MB, looked at from minute 0 to `end`. */
  const jumpsOf = (end: number, at: (minute: number) => number): Jump[] =>
    jumpsIn(
      Array.from({ length: (end * MINUTE) / SAMPLE_MS + 1 }, (_, n) => {
        const size = at((n * SAMPLE_MS) / MINUTE) * MB;
        return { at: START + n * SAMPLE_MS, rss: size, heap: size / 2 };
      }),
    );

  it.each<[string, (minute: number) => number, number[]]>([
    ["stays", (m) => (m < 10 ? 100 : 125), [10]],
    ["is in steps within a minute", (m) => 100 + 40 * rise(m, 0.75), [10.75]],
    ["comes twice", (m) => (m < 10 ? 100 : m < 18 ? 130 : 170), [10, 18]],
    ["is small", (m) => (m < 10 ? 100 : 119), []],
    ["comes back", (m) => (m < 10 || m > 13 ? 100 : 200), []],
    ["is a saw", (m) => 100 + 25 * (m % 3), []],
    ["is slow", (m) => 100 + 2 * m, []],
    ["is at the start", (m) => (m < 2 ? 100 : 200), []],
    ["is too new to tell", (m) => (m < 26 ? 100 : 200), []],
  ])("is told from a rise that %s", (_, at, expected) => {
    const found = jumpsOf(30, at).map(({ to }) => (to.at - START) / MINUTE);
    expect(found).toEqual(expected);
  });
});

/** From 0 to 1 in this many minutes, from minute 10 on. */
const rise = (minute: number, minutes: number): number =>
  Math.min(1, Math.max(0, (minute - 10) / minutes));

describe("samples that are missing (AC4)", () => {
  it("are said of a process that could not write, once it could again", async () => {
    const home = temp("home");
    const { said, stop } = sample(home);
    // The process is as old as the test's clock says, and so no other one with its id.
    vi.spyOn(process, "uptime").mockReturnValue(DAY_MS);
    vi.advanceTimersByTime(MINUTE + WRITTEN);
    const write = vi
      .spyOn(TelemetryStore.prototype, "write")
      .mockImplementation(() => {
        throw new Error("disk full");
      });
    const failing = MAX_SAMPLES * SAMPLE_MS + 10 * MINUTE;
    vi.advanceTimersByTime(failing);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("disk full");
    // It still runs, and has not been heard of for long.
    expect(read(home).processes).toMatchObject([
      { running: true, missing: [{ from: START + MINUTE }] },
    ]);
    expect(await textOf(home)).toMatch(/samples are missing from .+ until now/);
    write.mockRestore();
    vi.advanceTimersByTime(2 * MINUTE);
    const [found] = read(home).processes;
    // What it kept of the last hour is there; what was before that is a hole.
    expect(found?.missing).toHaveLength(1);
    const [hole] = present(found, "the process").missing;
    expect(hole?.from).toBe(START + MINUTE);
    expect(hole?.to).toBeGreaterThan(START + 5 * MINUTE);
    expect(hole?.to).toBeLessThan(START + 15 * MINUTE);
    expect(found?.last.at).toBe(Date.now() - WRITTEN);
    stop();
  });

  it("are said when there is no file, and nothing is made by reading", async () => {
    const home = temp("home");
    expect(read(home)).toEqual({ processes: [], jumps: [] });
    expect(await textOf(home)).toContain("no samples: no runner");
  });

  it("go into a new file when somebody deleted it", () => {
    const home = temp("home");
    const { stop } = sample(home);
    vi.advanceTimersByTime(MINUTE);
    for (const end of ["", "-wal", "-shm"])
      rmSync(`${telemetryFile(home)}${end}`, { force: true });
    vi.advanceTimersByTime(2 * MINUTE);
    expect(read(home).processes).toMatchObject([{ running: true }]);
    stop();
  });
});

/** Writes one sample of a process of its own, this many days ago. */
function put(home: string, id: string, days: number) {
  const store = new TelemetryStore(home);
  const at = Date.now() - days * DAY_MS;
  const samples = [{ at, rss: 1, heap: 1 }];
  store.write({ id, pid: DEAD_PID }, Date.now(), {
    spans: [],
    counts: [],
    dropped: 0,
    memory: { kind: "runner", build: "1", samples, endedAt: undefined },
  });
  return store;
}

describe("what is kept (AC5, AC6)", () => {
  const ids = (home: string) =>
    read(home).processes.map(({ process }) => process);

  it("is 14 days of samples: the older go when the store is tidied", () => {
    const home = temp("home");
    put(home, "old", 15).close();
    put(home, "newer", 13).close();
    const store = put(home, "new", 0);
    expect(ids(home)).toEqual(["new", "newer", "old"]);
    store.tidy(Date.now());
    store.close();
    expect(ids(home)).toEqual(["new", "newer"]);
  });

  it("is less when the file is too large: the oldest go first, samples as spans", () => {
    const home = temp("home");
    const store = put(home, "old", 1);
    const now = Date.now();
    const samples = Array.from({ length: 6000 }, (_, n) => ({
      at: now - 6000 + n,
      rss: 1e8,
      heap: 1e8,
    }));
    store.write({ id: "p1", pid: process.pid }, now, {
      spans: [],
      counts: [],
      dropped: 0,
      memory: { kind: "runner", build: "1", samples, endedAt: undefined },
    });
    store.tidy(now, 150 * 1024);
    store.close();
    expect(ids(home)).toEqual(["p1"]);
    const db = new DatabaseSync(telemetryFile(home), { readOnly: true });
    const left = db.prepare("SELECT at FROM samples ORDER BY at").all();
    db.close();
    expect(left.length).toBeGreaterThan(0);
    expect(left.length).toBeLessThan(6000);
    expect(left.map(({ at }) => at)).toEqual(
      samples.slice(-left.length).map(({ at }) => at),
    );
  });

  it("is added to a store from before, whose traces read the same", async () => {
    const home = temp("home");
    await Recorder.record({ home, tell }, AT, async () => {
      await Promise.resolve();
      telemetry.span("state.save", {}, () => undefined);
    });
    // The file as the build before this one made it.
    const db = new DatabaseSync(telemetryFile(home));
    db.exec("DROP TABLE samples; DROP TABLE samplers;");
    db.close();
    const before = recordedOf(home, AT, Date.now());
    expect(before.spans).toHaveLength(1);
    expect(read(home)).toEqual({ processes: [], jumps: [] });
    const { said, stop } = sample(home);
    vi.advanceTimersByTime(MINUTE);
    stop();
    expect(said).toEqual([]);
    expect(recordedOf(home, AT, Date.now())).toEqual(before);
    expect(ids(home)).toHaveLength(1);
  });
});
