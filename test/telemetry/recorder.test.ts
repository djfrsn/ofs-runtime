// @module-tag data
/** What the recorder writes and the store keeps: names from the lists, sizes, ends, and for how long. */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  type Facts,
  isOperation,
  type Operation,
} from "../../src/telemetry/names.js";
import { asksForDays, recordedOf } from "../../src/telemetry/read.js";
import { MAX_SPANS, Recorder } from "../../src/telemetry/recorder.js";
import {
  DAY_MS,
  keepDays,
  telemetryFile,
  TelemetryStore,
} from "../../src/telemetry/store.js";
import { telemetry } from "../../src/telemetry/telemetry.js";
import { DEAD_PID } from "../helpers/dead-pid.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const AT = { factory: "sample", task: "t-aaaa" };
const SECRET = "sk-secret /home/somebody 'do this'";

const tell = (line: string) => {
  throw new Error(line);
};

const record = (home: string, run: () => Promise<void> | void, place = AT) =>
  Recorder.record({ home, tell }, place, async () => {
    await run();
  });

const read = (home: string) => recordedOf(home, AT, Date.now());

/** Every row of the file, as text. */
function everything(home: string): string {
  const db = new DatabaseSync(telemetryFile(home), { readOnly: true });
  try {
    return ["spans", "counts", "processes", "keeps"]
      .map((table) =>
        JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all()),
      )
      .join("\n");
  } finally {
    db.close();
  }
}

/** Writes a finished span that began this many days ago. */
function put(home: string, id: string, days: number, factory = "sample") {
  const store = new TelemetryStore(home);
  const now = Date.now();
  store.write({ id: "p1", pid: process.pid }, now, {
    spans: [
      {
        ...AT,
        id,
        factory,
        process: "p1",
        name: "state.save",
        feature: "task",
        startedAt: now - days * DAY_MS,
        durationMs: 1,
        end: "ok",
      },
    ],
    counts: [],
    dropped: 0,
  });
  store.close();
}

const ids = (home: string, factory = "sample") =>
  recordedOf(home, { ...AT, factory }, Date.now()).spans.map(({ id }) => id);

async function saveOnce(): Promise<void> {
  await Promise.resolve();
  telemetry.span("state.save", {}, () => undefined);
}

describe("what is recorded", () => {
  it("knows the operation it ran inside, its size and how it ended", async () => {
    const home = temp("home");
    const stop = new AbortController();
    const boom = new Error("boom");
    await record(home, async () => {
      const got = telemetry.span("stage.leave", {}, async () => {
        await Promise.resolve();
        const step = telemetry.begin("turn.save");
        step.size({ bytes: 12 });
        return telemetry.span("git.commit", {}, () => {
          throw boom;
        });
      });
      // What the work throws and gives goes through as it is.
      await expect(got).rejects.toBe(boom);
      expect(telemetry.span("state.save", {}, () => 7)).toBe(7);
      stop.abort();
      const { signal } = stop;
      const cut = telemetry.span("workspace.prepare", { signal }, () =>
        Promise.reject(boom),
      );
      await expect(cut).rejects.toBe(boom);
    });
    const { spans } = read(home);
    const [leave, kept, commit, state, prepare] = spans;
    expect(spans).toHaveLength(5);
    expect(leave).toMatchObject({ name: "stage.leave", end: "failed" });
    expect(leave?.parent).toBeUndefined();
    // Begun and never ended: it ended with the operation it was in.
    expect(kept).toMatchObject({
      name: "turn.save",
      parent: leave?.id,
      end: "failed",
      size: { bytes: 12 },
    });
    expect(commit).toMatchObject({ name: "git.commit", parent: leave?.id });
    expect(state).toMatchObject({ name: "state.save", end: "ok" });
    expect(prepare).toMatchObject({ end: "cancelled" });
  });

  it("is in the file while it still runs", async () => {
    const home = temp("home");
    await record(home, () =>
      telemetry.span("session.start", {}, () =>
        vi.waitFor(() => {
          const [open] = read(home).spans;
          expect(open).toMatchObject({ name: "session.start" });
          expect(open?.durationMs).toBeUndefined();
        }),
      ),
    );
    expect(read(home).spans).toMatchObject([{ end: "ok" }]);
  });

  it("keeps two tasks of one process apart", async () => {
    const home = temp("home");
    const other = { ...AT, task: "t-bbbb" };
    await Promise.all([record(home, saveOnce), record(home, saveOnce, other)]);
    expect(read(home).spans).toHaveLength(1);
    expect(recordedOf(home, other, Date.now()).spans).toHaveLength(1);
  });

  it("notes nothing outside a recording", () => {
    expect(telemetry.span("state.save", {}, () => 1)).toBe(1);
    telemetry.count("scheduler.round", 1);
    telemetry.waited("slot.wait", 0);
    telemetry.begin("turn.save").end();
  });

  it("is a total only for what is counted", async () => {
    const home = temp("home");
    await record(home, () => {
      for (const ms of [0.5, 0.25, 700]) telemetry.count("scheduler.round", ms);
    });
    const db = new DatabaseSync(telemetryFile(home), { readOnly: true });
    const rows = db
      .prepare(
        "SELECT name, bucket, sum(n) AS n, sum(ms) AS ms FROM counts GROUP BY name, bucket ORDER BY bucket",
      )
      .all();
    db.close();
    expect(rows.map((row) => ({ ...row }))).toEqual([
      { name: "scheduler.round", bucket: 1, n: 2, ms: 0.75 },
      { name: "scheduler.round", bucket: 1000, n: 1, ms: 700 },
    ]);
    expect(read(home).spans).toEqual([]);
  });

  it("holds no text from outside the lists (AC6)", async () => {
    const home = temp("home");
    // A caller without the types: names, facts and places that are not on the lists.
    const facts: Facts = { phase: SECRET, prompt: SECRET, [SECRET]: true };
    const named = [SECRET, "toString"].filter(isOperation);
    expect(named).toEqual([]);
    const unknown: Operation = JSON.parse(JSON.stringify(SECRET));
    const place = { factory: SECRET, task: "t-aaaa" };
    const feature = JSON.parse(JSON.stringify(SECRET));
    await record(
      home,
      () => {
        telemetry.span("step.run", { facts, feature }, (span) => {
          const bytes = JSON.parse(JSON.stringify(SECRET));
          span.size({ bytes });
        });
        telemetry.span(unknown, {}, () => undefined);
        telemetry.count(unknown, 3);
        telemetry.waited(unknown, 5);
        telemetry.span("step.run", { facts: { phase: "turn" } }, () => 1);
      },
      place,
    );
    const all = everything(home);
    expect(all).toContain("step.run");
    expect(all).toContain("turn");
    for (const word of ["secret", "somebody", "do this", "prompt"])
      expect(all).not.toContain(word);
  });

  it("is dropped and counted when there is no room, and the work goes on", async () => {
    const home = temp("home");
    let ran = 0;
    await record(home, () => {
      for (let n = 0; n < MAX_SPANS + 25; n += 1)
        telemetry.span("state.save", {}, () => (ran += 1));
    });
    expect(ran).toBe(MAX_SPANS + 25);
    const { spans, dropped } = read(home);
    expect(spans).toHaveLength(MAX_SPANS);
    expect(dropped).toBe(25);
  });
});

describe("how long it is kept (AC7)", () => {
  it("is 14 days, or the factory's own number", () => {
    const home = temp("home");
    put(home, "old", 15);
    put(home, "new", 13);
    put(home, "other-new", 13, "short");
    put(home, "other-newer", 1, "short");
    put(home, "long-old", 29, "long");
    put(home, "long-older", 31, "long");
    keepDays(home, "long", 30);
    keepDays(home, "short", 3);
    expect(ids(home)).toEqual(["new"]);
    expect(ids(home, "short")).toEqual(["other-newer"]);
  });

  it("is asked of the factory when the store was not told, or something may go", () => {
    const home = temp("home");
    const asks = () => asksForDays(home, "sample", Date.now() - DAY_MS);
    expect(asks()).toBeUndefined();
    put(home, "new", 0);
    expect(asks()).toBe("never-told");
    keepDays(home, "sample", 5);
    expect(asks()).toBeUndefined();
    put(home, "older", 2);
    expect(asks()).toBe("older");
  });

  it("is less when the file is too large: the oldest go first", () => {
    const home = temp("home");
    const store = new TelemetryStore(home);
    const now = Date.now();
    const spans = Array.from({ length: 3000 }, (_, n) => ({
      ...AT,
      id: `s${n}`,
      process: "p1",
      name: "state.save" as const,
      feature: "task" as const,
      startedAt: now - 3000 + n,
      durationMs: 1,
      end: "ok" as const,
    }));
    store.write({ id: "p1", pid: process.pid }, now, {
      spans,
      counts: [],
      dropped: 0,
    });
    store.tidy(now, 200 * 1024);
    store.close();
    const left = ids(home);
    expect(left.length).toBeGreaterThan(0);
    expect(left.length).toBeLessThan(3000);
    expect(left).toEqual(spans.slice(-left.length).map(({ id }) => id));
  });
});

describe("what a process that is gone left open", () => {
  it("is interrupted at the last sign of the process, read before and after the store is tidied", () => {
    const home = temp("home");
    const now = Date.now();
    const store = new TelemetryStore(home);
    store.write({ id: "dead", pid: DEAD_PID }, now - 1000, {
      spans: [
        {
          ...AT,
          id: "cut",
          process: "dead",
          name: "git.fetch",
          feature: "workspace",
          startedAt: now - 5000,
        },
      ],
      counts: [],
      dropped: 0,
    });
    const cut = [{ id: "cut", end: "interrupted", durationMs: 4000 }];
    expect(read(home).spans).toMatchObject(cut);
    store.tidy(now);
    store.close();
    expect(read(home).spans).toMatchObject(cut);
  });
});
