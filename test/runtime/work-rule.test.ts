import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  configPath,
  defaultConfig,
  readConfig,
  writeConfig,
} from "../../src/registry/config.js";
import { useTemp } from "./helpers.js";
import { RESERVED_ENV_NAMES } from "../../src/exec/command-stage.js";
import { parseTimes } from "../../src/exec/commands.js";
import { UNITS_ENV } from "../../src/exec/work.js";
import { turnsBehind, type SeenRow } from "../../src/runtime/work-core.js";
import { execKey, learnedWidth } from "../../src/runtime/work-history.js";
import {
  grantFor,
  turnTaken,
  type Entry,
} from "../../src/runtime/work-rule.js";
import {
  nextSize,
  REST_RUNS,
  sizeBounds,
  sizeReason,
  startSize,
  TRIAL_SAMPLES,
  type SizeState,
} from "../../src/runtime/work-size.js";

let seq = 0;
function waiter(
  id: string,
  weight: Entry["weight"],
  extra: Partial<Entry> = {},
): Entry {
  seq += 1;
  return { id, seq, party: id, weight, enqueuedAt: 1000, ...extra };
}
const holder = (id: string, granted: number, party = id): Entry =>
  waiter(id, granted, { granted, party });
const rule = { size: 10, now: 2000, passMs: 60_000, turns: [] };

const temp = useTemp();

describe("who goes next in the work pool", () => {
  it("grants a command its weight when that many units are free", () => {
    expect(grantFor("a", [holder("h", 6), waiter("a", 4)], rule)).toBe(4);
    expect(grantFor("a", [holder("h", 7), waiter("a", 4)], rule)).toBe(
      undefined,
    );
  });

  it("grants the whole pool for `all` and for a weight over its size", () => {
    expect(grantFor("a", [waiter("a", "all")], rule)).toBe(10);
    expect(grantFor("a", [waiter("a", 64)], rule)).toBe(10);
    expect(grantFor("a", [holder("h", 1), waiter("a", "all")], rule)).toBe(
      undefined,
    );
  });

  it("grants nothing beside a holder of `all` when the pool grew under it", () => {
    // Found by the model check: all of a pool of 1, the size becomes 2, a second command asks.
    const whole: Entry = { ...holder("a", 1), weight: "all" };
    expect(grantFor("b", [whole, waiter("b", 1)], rule)).toBeUndefined();
    const over: Entry = { ...holder("a", 1), weight: 5 };
    expect(grantFor("b", [over, waiter("b", 1)], rule)).toBe(1);
  });

  it("lets a small command pass a large one that does not fit yet", () => {
    const entries = [holder("h", 6), waiter("big", "all"), waiter("small", 1)];
    expect(grantFor("small", entries, rule)).toBe(1);
    expect(grantFor("big", entries, rule)).toBe(undefined);
  });

  it("lets nothing pass a command that has waited the bound", () => {
    const entries = [
      holder("h", 6),
      waiter("big", "all", { enqueuedAt: 2000 - 60_000 }),
      waiter("small", 1),
    ];
    expect(grantFor("small", entries, rule)).toBe(undefined);
    // Once the holder is gone the large one goes, and only then the small one.
    expect(grantFor("big", entries.slice(1), rule)).toBe(10);
  });

  it("does not give the same free units to two waiters", () => {
    const entries = [holder("h", 7), waiter("a", 2), waiter("b", 2)];
    expect(grantFor("a", entries, rule)).toBe(2);
    expect(grantFor("b", entries, rule)).toBe(undefined);
  });

  it("serves a command that waited the bound before a fairer, newer one", () => {
    const entries = [
      holder("h", 9, "task-1"),
      waiter("old", 1, { party: "task-1", enqueuedAt: 2000 - 60_000 }),
      waiter("new", 1, { party: "task-2" }),
    ];
    const turns = ["task-1"];
    expect(grantFor("old", entries, { ...rule, turns })).toBe(1);
    expect(grantFor("new", entries, { ...rule, turns })).toBe(undefined);
  });
});

/** A waiter that has waited so many minutes. */
const minutes = (n: number) => ({ enqueuedAt: 2000 - n * 60_000 });

describe("a task that goes first in the work pool", () => {
  const urgent = new Set(["first", "second"]);
  /** The waiters that may go now, by id. */
  const next = (entries: Entry[], turns: string[] = []) =>
    entries
      .filter((e) => grantFor(e.id, entries, { ...rule, turns, urgent }))
      .map((e) => e.id);

  it("goes before every other, and its units are kept while it is short of them", () => {
    const old = waiter("old", 1, minutes(29));
    const all = waiter("first", "all");
    expect(next([holder("h", 9), old, waiter("first", 1)])).toEqual(["first"]);
    // Nothing is stopped: it waits for the holder, and nobody takes the unit that is free.
    expect(next([holder("h", 9), old, all])).toEqual([]);
    expect(next([old, all])).toEqual(["first"]);
    expect(next([holder("h", 9), old])).toEqual(["old"]);
  });

  it("goes behind one that has waited 30 minutes", () => {
    const entries = [waiter("old", "all", minutes(30)), waiter("first", 1)];
    expect(next(entries)).toEqual(["old"]);
  });

  it("takes turns with another such task, and its narrow command may pass a wide one", () => {
    const one = waiter("first", "all");
    const two = waiter("second", "all");
    expect(next([one, two])).toEqual(["first"]);
    expect(next([one, two], ["first"])).toEqual(["second"]);
    const narrow = waiter("second", 1);
    expect(next([holder("h", 9), one, narrow])).toEqual(["second"]);
  });

  it("is named as what the others' turn is after, however wide it is", () => {
    const mine = waiter("mine", 1);
    const wide = waiter("first", 5);
    const behind = turnsBehind([mine, wide], { ...rule, urgent });
    expect(behind.get("mine")?.id).toBe("first");
    expect(behind.has("first")).toBe(false);
  });
});

describe("the turns of the tasks in the work pool", () => {
  it("serves the task whose last grant is longest ago first, then by arrival", () => {
    const entries = [
      holder("h", 8, "task-2"),
      waiter("a-of-1", 2, { party: "task-1" }),
      waiter("b-of-1", 2, { party: "task-1" }),
      waiter("a-of-2", 2, { party: "task-2" }),
    ];
    const next = (turns: string[], of = entries) =>
      of.filter((e) => grantFor(e.id, of, { ...rule, turns }) !== undefined);
    // It counts who was granted last, not who holds units now: task 2 still holds its own.
    expect(next(["task-2", "task-1"])).toMatchObject([{ id: "a-of-2" }]);
    expect(next(["task-1", "task-2"])).toMatchObject([{ id: "a-of-1" }]);
    // One that was never granted goes before all that were.
    expect(next(["task-1"])).toMatchObject([{ id: "a-of-2" }]);
    const fresh = [...entries, waiter("new", 2)];
    expect(next(["task-2", "task-1"], fresh)).toMatchObject([{ id: "new" }]);
  });

  it("orders by when a command was granted, not by when it ended", () => {
    // Task a's long command ran while task b was granted a short one: both ask again.
    const turns = turnTaken(turnTaken([], "task-a"), "task-b");
    const entries = [
      holder("h", 9),
      waiter("b", 1, { party: "task-b" }),
      waiter("a", 1, { party: "task-a" }),
    ];
    expect(grantFor("a", entries, { ...rule, turns })).toBe(1);
    expect(grantFor("b", entries, { ...rule, turns })).toBe(undefined);
  });

  it("names the command a waiter's turn is after, and none when only room is short", () => {
    const behind = (light: Entry, others: SeenRow[], turns: string[]) =>
      turnsBehind([light, ...others], { ...rule, turns }).get(light.id)?.id;
    const mine = waiter("mine", 2, { party: "task-a" });
    // A later waiter that goes first and fits whenever this one does; a wider one it can pass.
    expect(behind(mine, [waiter("same", 2)], ["task-a"])).toBe("same");
    expect(behind(mine, [waiter("wide", 5)], ["task-a"])).toBe(undefined);
    // A later one that holds units: 10 in all, and what the others held at its grant.
    const held = (others: number) => [{ ...holder("h", 2), size: 10, others }];
    expect(behind(mine, held(8), [])).toBe("h");
    expect(behind(mine, held(9), [])).toBe(undefined);
    expect(behind(mine, held(6), [])).toBe(undefined);
  });

  it("moves a task to the end of the turns at its grant, and remembers 200", () => {
    expect(turnTaken([], "a")).toEqual(["a"]);
    expect(turnTaken(["a", "b", "c"], "a")).toEqual(["b", "c", "a"]);
    const many = Array.from({ length: 200 }, (_, i) => `t-${i}`);
    expect(turnTaken(many, "new")).toEqual([...many.slice(1), "new"]);
    expect(turnTaken(many, "t-0")).toHaveLength(200);
  });

  it("grants a task that is alone on the machine exactly as by arrival alone", () => {
    /** The rule as it was for one task: every waiter holds the same, so arrival decides. */
    const byArrival = (entries: Entry[]): (number | undefined)[] => {
      let free = 10 - entries.reduce((sum, e) => sum + (e.granted ?? 0), 0);
      let shut = false;
      return entries.map((e) => {
        const units = e.weight === "all" ? 10 : e.weight;
        if (e.granted !== undefined || shut) return undefined;
        if (units > free) {
          shut = rule.now - e.enqueuedAt >= rule.passMs;
          return undefined;
        }
        free -= units;
        return units;
      });
    };
    const weights = [1, 4, 7, "all"] as const;
    const party = "task-1";
    /** What is held, and how many of the three waiters have waited past the limit. */
    const before = [1, 4, 9].flatMap((held) =>
      [0, 1, 2].map((aged) => ({ held, aged })),
    );
    const asked = weights.flatMap((a) =>
      weights.flatMap((b) => weights.map((c) => [a, b, c])),
    );
    let granted = 0;
    for (const { held, aged } of before)
      for (const three of asked) {
        const waiting = three.map((weight, at) =>
          waiter(`${at}`, weight, {
            party,
            enqueuedAt: at < aged ? 2000 - 60_000 : 1000,
          }),
        );
        const entries = [holder("h", held, party), ...waiting];
        const expected = byArrival(entries).slice(1);
        granted += expected.filter((units) => units !== undefined).length;
        const grants = (turns: string[]) =>
          waiting.map((e) => grantFor(e.id, entries, { ...rule, turns }));
        expect(grants([])).toEqual(expected);
        expect(grants([party])).toEqual(expected);
      }
    expect(granted).toBeGreaterThan(100);
  });
});

describe("the key of an `ofs exec` command", () => {
  it("writes paths as <path> and a run of them as one", () => {
    expect(
      execKey(["npx", "vitest", "run", "test/a.test.ts", "test/b.test.ts"]),
    ).toBe("npx vitest run <path>");
    expect(execKey(["npx", "vitest", "run"])).toBe("npx vitest run");
    expect(execKey(["make", "-j8", "check"], (w) => w === "check")).toBe(
      "make -j8 <path>",
    );
  });

  it("keeps the program and options, and at most eight words", () => {
    expect(execKey(["./bin/tool", "--out=dist/x"])).toBe(
      "./bin/tool --out=dist/x",
    );
    expect(execKey("a b c d e f g h i j".split(" ")).split(" ")).toHaveLength(
      8,
    );
  });
});

const run = (cpuMs: number | undefined, wallMs = 10_000) => ({
  cpuMs,
  wallMs,
});

describe("the learned width of a command", () => {
  it("is unknown before three measured runs of two seconds", () => {
    expect(learnedWidth([run(40_000), run(40_000)])).toBe(undefined);
    expect(
      learnedWidth([run(4000, 1000), run(4000, 1000), run(4000, 1000)]),
    ).toBe(undefined);
    expect(learnedWidth([run(undefined), run(undefined), run(undefined)])).toBe(
      undefined,
    );
  });

  it("is the high percentile of processor time over wall time, rounded up, at least 1", () => {
    expect(learnedWidth([run(98_000), run(60_000), run(101_000)])).toBe(11);
    expect(learnedWidth([run(3000), run(2000), run(1000)])).toBe(1);
    expect(learnedWidth([run(30_300), run(30_000), run(30_100)])).toBe(3);
  });

  it("follows a command that changed within its last ten runs", () => {
    const grown = [
      ...Array.from({ length: 10 }, () => run(80_000)),
      run(20_000),
      run(20_000),
    ];
    expect(learnedWidth(grown)).toBe(8);
  });
});

describe("the variable a pooled command is given", () => {
  it("is one a command stage may not set", () => {
    expect(RESERVED_ENV_NAMES).toContain(UNITS_ENV);
  });
});

describe("what the shell's times say", () => {
  it("reads the children's user and system time", () => {
    expect(parseTimes("0m0.002s 0m0.005s\n0m1.230s 0m0.450s\n")).toBe(1680);
    expect(parseTimes("0m0.00s 0m0.00s\n1m2,5s 0m0,5s\n")).toBe(63_000);
  });
  it("is unknown for anything else", () => {
    expect(parseTimes("")).toBe(undefined);
    expect(parseTimes("real 1.0\n")).toBe(undefined);
  });
});

/** 12 real cores: past 12 the units share the same 12, and each one more costs 3% in switching. */
const twelve = (size: number): number =>
  Math.min(1, 12 / size) * (1 - 0.03 * Math.max(0, size - 12));

describe("the learned size of the pool", () => {
  const bounds = sizeBounds(16);

  /** Runs the learner on a machine where a run makes `progress(size)` of its best time. */
  function climb(
    from: number,
    progress: (size: number) => number,
    rounds = 40,
  ): SizeState {
    let state = startSize(from, 0);
    let lastRun = 0;
    for (let round = 0; round < rounds; round += 1) {
      const count = state.phase === "rest" ? REST_RUNS : TRIAL_SAMPLES;
      lastRun += count;
      const samples = Array.from({ length: count }, () => progress(state.size));
      state = nextSize(state, { samples, runs: count, lastRun }, bounds);
    }
    return state;
  }

  it("waits for a trial's worth of runs at a full pool", () => {
    const state = startSize(16, 0);
    const few = { samples: [1, 1, 1], runs: 3, lastRun: 3 };
    expect(nextSize(state, few, bounds)).toBe(state);
  });

  it("ends a rest by the runs' numbers when only the last few runs are kept", () => {
    const resting: SizeState = { ...startSize(16, 100), phase: "rest" };
    const kept = { samples: [], runs: 20 };
    expect(nextSize(resting, { ...kept, lastRun: 130 }, bounds)).toBe(resting);
    expect(
      nextSize(resting, { ...kept, lastRun: 100 + REST_RUNS }, bounds),
    ).toMatchObject({ phase: "base", sinceRun: 100 + REST_RUNS });
  });

  it("moves toward the size where more units stop being more work done", () => {
    const score = (size: number): number => size * twelve(size);
    const found = climb(16, twelve);
    expect(found.best).toBeLessThan(16);
    expect(found.best).toBeGreaterThanOrEqual(12);
    // It stops near the best there is, not always at it: a move needs more than 3%.
    expect(score(found.best)).toBeGreaterThan(score(12) * 0.95);
    // From below it climbs to the same place.
    expect(score(climb(6, twelve).best)).toBeGreaterThan(score(12) * 0.95);
  });

  it("grows while units are free progress, up to its bound", () => {
    expect(climb(16, () => 1).best).toBe(bounds.max);
  });

  it("stays where a step either way is within the noise", () => {
    expect(climb(16, (size) => 16 / size).best).toBe(16);
  });

  it("says why the size is what it is", () => {
    const found = climb(
      16,
      (size) => Math.min(1, 12 / size) * (size > 12 ? 0.9 : 1),
    );
    expect(sizeReason(found)).toMatch(/^size \d+: at \d+ the same commands /);
    expect(sizeReason(startSize(16, 0))).toBe(
      "size 16: not compared with another size yet",
    );
  });
});

describe("limits.work in the machine config", () => {
  it("is one unit a core, a fixed size and learned weights when nothing is written", () => {
    expect(defaultConfig().limits.work).toEqual({
      size: "fixed",
      weights: "learn",
    });
  });

  it("is kept as written, and a size that is no whole number from 1 is refused", () => {
    const env = { OFS_HOME: temp("home") };
    const config = defaultConfig();
    config.limits.work = { units: 12, size: "learn", weights: "declared" };
    writeConfig(config, env);
    expect(readConfig(env).limits.work).toEqual(config.limits.work);
    writeFileSync(configPath(env), "limits: { work: { units: 0 } }\n");
    expect(() => readConfig(env)).toThrow(/limits\.work\.units/);
  });
});
