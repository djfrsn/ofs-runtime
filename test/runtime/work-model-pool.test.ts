/**
 * The events of the model check on the pool itself, with its database: what the model takes as
 * given about a release and about the pass limit (docs/work-pool.md, "Checked").
 */
import { describe, expect, it } from "vitest";
import type { WorkAsk, WorkHeld } from "../../src/exec/work.js";
import { WorkPool, type WorkTiming } from "../../src/runtime/work-pool.js";
import { readWorkPool } from "../../src/runtime/work-status.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();

const ask = (label: string, weight: WorkAsk["weight"]): WorkAsk => ({
  kind: "exec",
  label,
  key: label,
  weight,
});

/** Resolves with "waiting" when `held` has not been granted after a few looks. */
async function state(held: Promise<WorkHeld>): Promise<"held" | "waiting"> {
  const later = new Promise<"waiting">((r) =>
    setTimeout(() => r("waiting"), 60),
  );
  return Promise.race([held.then(() => "held" as const), later]);
}

describe("the work pool, the model's events on the database", () => {
  it("changes nothing on a second release, or a release after another took the units", async () => {
    const home = temp("pool");
    let now = 1_000_000;
    const timing: WorkTiming = { pollMs: 5, staleMs: 60_000, now: () => now };
    const fixed = { units: 4, size: "fixed", weights: "learn" } as const;
    const open = () =>
      WorkPool.open({ OFS_HOME: home }, { settings: fixed, timing });
    const read = () => readWorkPool({ OFS_HOME: home }, { now, history: true });
    const hung = open();
    const pool = open();
    const first = await hung.enter(ask("hung", "all"));
    const second = pool.enter(ask("next", 3));
    expect(await state(second)).toBe("waiting");
    // The first is silent for longer than a row may be: the second takes its units.
    now += 60_001;
    const held = await second;
    const taken = { inUse: 3, holders: [{ label: "next", units: 3 }] };
    expect(read()).toMatchObject(taken);
    first.done({ wallMs: 3000, cpuMs: 3000, exitCode: 0 });
    expect(read()).toMatchObject(taken);
    first.done({ wallMs: 3000, cpuMs: 3000, exitCode: 0 });
    expect(read()).toMatchObject(taken);
    expect(read().history).toMatchObject([{ key: "hung", runs: 1 }]);
    held.done();
    held.done();
    expect(read()).toMatchObject({ inUse: 0, holders: [], waiters: [] });
    hung.close();
    pool.close();
  });

  it("lets a light command pass a heavy waiter only until the heavy one has waited its limit", async () => {
    const home = temp("pool");
    let now = 1_000_000;
    const timing: WorkTiming = {
      pollMs: 5,
      passMs: 60_000,
      staleMs: 600_000,
      now: () => now,
    };
    const pool = WorkPool.open(
      { OFS_HOME: home },
      { settings: { units: 4, size: "fixed", weights: "learn" }, timing },
    );
    const holder = await pool.enter(ask("holder", 3));
    const heavy = pool.enter(ask("heavy", "all"));
    expect(await state(heavy)).toBe("waiting");
    const passes = await pool.enter(ask("light", 1));
    passes.done();
    now += 60_001;
    const light = pool.enter(ask("light", 1));
    expect(await state(light)).toBe("waiting");
    holder.done();
    expect((await heavy).units).toBe(4);
    expect(await state(light)).toBe("waiting");
    (await heavy).done();
    (await light).done();
    pool.close();
  });
});
