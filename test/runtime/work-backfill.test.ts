/**
 * Commands that go before one past the pass limit because they are expected to have ended before it
 * could start (docs/work-pool.md, "While a heavy command cannot start anyway"): the rule by itself,
 * a run of it on a clock with estimates that are wrong, and the pool's database seen by two
 * processes. Every order of events is in `work-model-backfill.test.ts`.
 */
import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { WorkAsk, WorkHeld } from "../../src/exec/work.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import {
  grantFor,
  grantOf,
  type Entry,
  type GrantRule,
} from "../../src/runtime/work-rule.js";
import { readWorkPool } from "../../src/runtime/work-status.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { cli, closeBeforeRemoval, parseJson, useTemp } from "./helpers.js";

const temp = useTemp();
const { modules } = useBuiltCli("modules");

const S = 1000;
const NOW = 10_000 * S;
/** The bound of docs/work-pool.md. */
const BOUND = 600 * S;
const rule: GrantRule = { size: 36, now: NOW, passMs: 60 * S, turns: [] };

/** Three earlier runs of about so many seconds. */
const about = (seconds: number): number[] =>
  [seconds, seconds * 0.9, seconds * 0.8].map((s) => s * S);

let seq = 0;
function entry(id: string, weight: Entry["weight"], more: Partial<Entry> = {}) {
  seq += 1;
  const out: Entry = { id, seq, party: id, weight, enqueuedAt: NOW, ...more };
  return out;
}

/** A holder that has run for `ran` seconds. */
const holder = (id: string, units: number, ran: number, walls?: number[]) =>
  entry(id, units, { granted: units, grantedAt: NOW - ran * S, walls });

/** A 15-unit command that asked so many seconds ago. */
const heavy = (seconds = 100, id = "heavy") =>
  entry(id, 15, { enqueuedAt: NOW - seconds * S });

/** Two checks of 15 units that are expected to end in 60 s at the earliest: 6 units are free. */
const checks = () => [
  holder("check 1", 15, 40, [100 * S, 110 * S, 120 * S]),
  holder("check 2", 15, 30, [100 * S, 90 * S, 95 * S]),
];

describe("a command that fits, behind a heavy one past the pass limit", () => {
  const light = (walls?: number[]) => entry("light", 1, { walls });

  it("goes at once when its runs took less than the time the heavy one has to wait", () => {
    const waiting = heavy();
    const entries = [...checks(), waiting, light(about(10))];
    expect(grantOf("light", entries, rule)).toEqual({
      units: 1,
      passed: { id: "heavy", longestMs: 10 * S, startsInMs: 60 * S },
    });
    // The heavy one still waits for a holder, and goes as soon as one has ended.
    expect(grantFor("heavy", entries, rule)).toBeUndefined();
    expect(grantFor("heavy", entries.slice(1), rule)).toBe(15);
  });

  it("waits when one of its runs took as long as the time left, or it has too few", () => {
    const after = (walls?: number[]) =>
      grantFor("light", [...checks(), heavy(), light(walls)], rule);
    expect(after([10 * S, 59 * S, 10 * S])).toBe(1);
    expect(after([10 * S, 60 * S, 10 * S])).toBeUndefined();
    expect(after([10 * S, 10 * S])).toBeUndefined();
    expect(after(undefined)).toBeUndefined();
  });

  it("waits while the time of a holder the heavy one needs is not known", () => {
    const after = (...holders: Entry[]) =>
      grantFor("light", [...holders, heavy(), light(about(10))], rule);
    const [known] = checks();
    if (known === undefined) throw new Error("no holder");
    // Never run before; and one that has outlasted all its earlier runs.
    expect(after(known, holder("new", 15, 5))).toBeUndefined();
    expect(after(known, holder("over", 15, 101, about(100)))).toBeUndefined();
    // Two holders of 8 units, both of which the heavy one needs to end.
    const small = [holder("a", 8, 0, about(100)), holder("b", 22, 0)];
    expect(after(...small)).toBeUndefined();
    // A unit nobody knows the time of, which gives the heavy one no room by itself.
    const unit = holder("unit", 1, 5);
    const less = holder("check 2", 14, 0, about(100));
    expect(after(known, less, unit)).toBe(1);
  });

  it("reads a holder by the lower quarter of its runs that it has not outlasted", () => {
    const walls = [200, 20, 100, 30, 200, 200, 200, 200].map((s) => s * S);
    const at = (ran: number, longest: number) =>
      grantFor(
        "light",
        [holder("check", 30, ran, walls), heavy(), light(about(longest))],
        rule,
      );
    expect(at(0, 29)).toBe(1);
    expect(at(0, 31)).toBeUndefined();
    // Past 30 s it is one of the six longer runs, of which the second shortest took 200 s.
    expect(at(40, 159)).toBe(1);
    expect(at(40, 161)).toBeUndefined();
    expect(at(201, 1)).toBeUndefined();
  });

  it("goes before each heavy one that waits, or not at all, and may be heavy itself", () => {
    const first = heavy(120, "first");
    const long = holder("long", 14, 0, about(1000));
    const short = holder("short", 14, 0, [50 * S, 50 * S, 50 * S]);
    // 8 free: `first` needs 7 more, `second` 2 more, which either holder gives.
    const second = entry("second", 10, { enqueuedAt: NOW - 90 * S });
    const mid = entry("mid", 8, { walls: about(40) });
    const entries = [long, short, first, second, mid];
    expect(grantFor("mid", entries, rule)).toBe(8);
    const slow = { ...mid, walls: about(55) };
    expect(
      grantFor("mid", [long, short, first, second, slow], rule),
    ).toBeUndefined();
  });

  it("is not granted units that an earlier one that may go has not taken yet", () => {
    const one = entry("one", 4, { walls: about(10) });
    const two = entry("two", 4, { walls: about(10) });
    const unknown = entry("unknown", 4);
    const entries = [...checks(), heavy(), unknown, one, two];
    expect(grantFor("unknown", entries, rule)).toBeUndefined();
    expect(grantFor("one", entries, rule)).toBe(4);
    expect(grantFor("two", entries, rule)).toBeUndefined();
  });

  it("never goes before a command of an urgent task that is short of units", () => {
    const urgent = new Set(["heavy", "second urgent"]);
    for (const waited of [0, 100, 700]) {
      const entries = [...checks(), heavy(waited), light(about(10))];
      expect(grantFor("light", entries, { ...rule, urgent })).toBeUndefined();
    }
    // Nor does another urgent one, once it is past the pass limit.
    const other = entry("second urgent", 1, { walls: about(10) });
    const entries = [...checks(), heavy(), other];
    expect(
      grantFor("second urgent", entries, { ...rule, urgent }),
    ).toBeUndefined();
  });

  it("goes before the heavy one until 10 minutes after it asked, and must end by then", () => {
    const after = (waited: number) =>
      grantFor(
        "light",
        [holder("check", 30, 0, about(5000)), heavy(waited), light(about(10))],
        rule,
      );
    expect(after(589)).toBe(1);
    expect(after(590)).toBeUndefined();
    expect(after(600)).toBeUndefined();
    expect(after(5000)).toBeUndefined();
  });
});

/**
 * The rule on a clock of whole seconds, in a pool of 36. One command holds 30 units until `ends`;
 * one that wants the whole pool asks at 0; and from then on `lights` commands of 1 unit wait at any
 * time, whose earlier runs took 10 s and which take `takes` seconds. What they take is not added
 * to their earlier runs, as if every one of them were the first to be so slow.
 */
function overrun(ends: number, takes: number, lights = 6) {
  const at = (seconds: number) => NOW + seconds * S;
  const grants: number[] = [];
  let rows: Entry[] = [
    entry("check", 30, {
      granted: 30,
      grantedAt: at(0),
      walls: [900 * S, 900 * S, 900 * S],
    }),
    entry("whole", "all", { enqueuedAt: at(0) }),
  ];
  for (let t = 0; t < 5000; t += 1) {
    rows = rows.filter(
      (row) =>
        row.grantedAt === undefined ||
        at(t) < (row.id === "check" ? at(ends) : row.grantedAt + takes * S),
    );
    const waits = rows.filter((row) => row.granted === undefined).length - 1;
    for (let n = waits; n < lights; n += 1)
      rows.push(
        entry(`light ${seq}`, 1, { enqueuedAt: at(t), walls: about(10) }),
      );
    // Each looks once in this second, the oldest first.
    for (const row of rows) {
      if (row.granted !== undefined) continue;
      const units = grantFor(row.id, rows, { ...rule, now: at(t) });
      if (units === undefined) continue;
      if (row.id === "whole") return { startedAt: t, grants };
      row.granted = units;
      row.grantedAt = at(t);
      grants.push(t);
    }
  }
  throw new Error("the heavy command never started");
}

describe("commands that pass a heavy one and take far longer than their earlier runs", () => {
  it("cost it less than the bound, and none passes it after the bound", () => {
    // The check was expected to run for 900 s and ends early, at the worst moments for the rule.
    for (const ends of [100, 300, 595, 700, 900])
      for (const takes of [10, 60, 200, 500]) {
        const alone = overrun(ends, takes, 0);
        expect(alone.startedAt).toBe(ends);
        const { startedAt, grants } = overrun(ends, takes);
        const last = Math.max(...grants);
        const what = `check ends at ${ends} s, light ones take ${takes} s`;
        expect(startedAt - ends, what).toBeLessThan(BOUND / S);
        expect(last, what).toBeLessThan(590);
        // Those that take what they took before use the units until they would be too late.
        if (takes === 10)
          expect(last, what).toBeGreaterThan(Math.min(ends, 590) - 12);
      }
  });
});

const ask = (
  label: string,
  weight: WorkAsk["weight"],
  taskId?: string,
): WorkAsk => {
  const out: WorkAsk = { kind: "exec", label, key: label, weight };
  if (taskId !== undefined) out.taskId = taskId;
  return out;
};

/** A pool of 6 units on a clock of the test's own, where a check holds 4 and a heavy one waits. */
async function busyPool() {
  const home = temp("pool");
  const clock = { now: Date.now() };
  const pool = WorkPool.open(
    { OFS_HOME: home },
    {
      settings: { units: 6, size: "fixed", weights: "declared" },
      timing: { pollMs: 5, staleMs: 3_600_000, now: () => clock.now },
    },
  );
  closeBeforeRemoval(() => pool.close());
  const ran = async (label: string, seconds: number) => {
    for (const wallMs of about(seconds))
      (await pool.enter(ask(label, 1))).done({ wallMs, exitCode: 0 });
  };
  await ran("check", 150);
  await ran("light", 10);
  const check = await pool.enter(ask("check", 4, "t-check"));
  const stop = new AbortController();
  const waits = (one: WorkAsk) => {
    const held = pool.enter(one, stop.signal);
    held.catch(() => undefined);
    return held;
  };
  const whole = waits(ask("whole /a/path", "all", "t-heavy"));
  clock.now += 61 * S;
  closeBeforeRemoval(() => stop.abort(new Error("the test is over")));
  return { home, clock, pool, check, whole, waits };
}

/** "waiting" when `held` has not been granted after a few looks. */
const state = (held: Promise<WorkHeld>): Promise<string> =>
  Promise.race([
    held.then(() => "held"),
    new Promise<string>((r) => setTimeout(() => r("waiting"), 60)),
  ]);

const answers = z.record(z.string(), z.number().nullable());

describe("the pool's database, with a heavy command past the pass limit", () => {
  it("lets a light command through and says why, by the runs it measured", async () => {
    const { home, clock, pool, check, whole, waits } = await busyPool();
    const light = await pool.enter(ask("light", 1, "t-light"));
    expect(light).toMatchObject({ units: 1, waitedMs: 0, behind: [] });
    const fresh = waits(ask("never run", 1));
    expect(await state(fresh)).toBe("waiting");
    const { holders, waiters } = readWorkPool(
      { OFS_HOME: home },
      { now: clock.now, staleMs: 3_600_000 },
    );
    // The check's three runs took 120 s and more, and it has run for 61 s.
    const wentBefore = {
      label: "whole /a/path",
      taskId: "t-heavy",
      longestMs: 10 * S,
      startsInMs: 59 * S,
    };
    expect(holders).toMatchObject([
      { label: "check" },
      { label: "light", wentBefore },
    ]);
    expect(holders[0]).not.toHaveProperty("wentBefore");
    expect(waiters.map((one) => one.label)).toEqual([
      "whole /a/path",
      "never run",
    ]);
    const { out } = await cli(["pool"], { home });
    expect(out).toContain(
      "      went before whole /a/path of t-heavy: its earlier runs took at most 10 s, and that one was expected to wait another 59 s\n",
    );
    light.done();
    check.done();
    (await whole).done();
    (await fresh).done();
  });

  it("gives two processes that look at the same rows at the same time the same answer", async () => {
    const { home, clock, waits } = await busyPool();
    // One unit is taken by a command let through; one is left, for one of the two that may go.
    expect(await state(waits(ask("light", 1, "t-first")))).toBe("held");
    const script = `
      import { DatabaseSync } from "node:sqlite";
      const [dir, file, now] = process.argv.slice(1);
      const { readTurns, rowsToLookAt } = await import(new URL("work-db.js", dir));
      const { grantOf } = await import(new URL("work-rule.js", dir));
      const db = new DatabaseSync(file, { readOnly: true });
      const at = { now: Number(now), passMs: 60000 };
      const rows = [
        ...rowsToLookAt(db, at),
        ...["light a", "light b", "never run"].map((id, i) => ({
          id, seq: 1000 + i, party: id, weight: 1, enqueuedAt: at.now,
          walls: id === "never run" ? undefined : [10000, 9000, 8000],
        })),
      ];
      const rule = { ...at, size: 6, turns: readTurns(db) };
      const waiting = rows.filter((row) => row.granted === undefined);
      console.log(JSON.stringify(Object.fromEntries(waiting.map((row) =>
        [row.id.length > 20 ? "whole" : row.id, grantOf(row.id, rows, rule)?.units ?? null]))));
    `;
    const dir = pathToFileURL(
      join(dirname(modules()), "..", "runtime", "work-pool.js"),
    ).href;
    const args = [dir, join(home, "runtime.db"), String(clock.now)];
    const look = () =>
      promisify(execFile)(process.execPath, [
        "--input-type=module",
        "-e",
        script,
        ...args,
      ]);
    const [one, two] = await Promise.all([look(), look()]);
    expect(parseJson(answers, one.stdout)).toEqual({
      whole: null,
      "light a": 1,
      "light b": null,
      "never run": null,
    });
    expect(two.stdout).toBe(one.stdout);
  });
});
