// @module-tag ordinary
/**
 * Work a person has accepted goes first for a run slot (docs/work-pool.md, "Work that was
 * accepted"): the step an answered gate released, and a command stage that is run again after it
 * waited. The runner is the real one, the agent is scripted and the clock is the test's own. The
 * line itself, asked through two processes, is in `urgent.test.ts`.
 */
import { EventEmitter, once } from "node:events";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { Store } from "../../src/exec/store.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { findFactory } from "../../src/registry/registry.js";
import { MachineState } from "../../src/runtime/machine.js";
import type { DriverFactory } from "../../src/runtime/runtime.js";
import { slotRequestOf } from "../../src/runtime/slot-request.js";
import {
  cli,
  closeBeforeRemoval,
  fakeDrivers,
  gateIdFrom,
  present,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

/** The `report` stage as a command that asks once to be run again, 30 s later, and then succeeds. */
const REPORT_WAITS = `      x-ofs:
        run:
          shell: sh
          command: if test -f again; then echo '{}' > "$OFS_OUTPUTS_FILE"; else touch again; exit 75; fi
          exitCodes: { 0: success, 75: retry }
          retry: { intervalSeconds: 30, maxRuns: 5 }
`;

/** A home with one run slot and the factories `one` and `two`. */
async function setup(reportXOfs = "") {
  const home = temp("home");
  const env = { ...process.env, OFS_HOME: home };
  const clock = { now: Date.parse("2026-03-04T10:00:00Z") };
  const now = () => clock.now;
  const ofs = async (args: string[], driverFactory?: DriverFactory) => {
    const run = await cli(args, {
      home,
      driverFactory: driverFactory ?? fakeDrivers().factory,
      runtime: { now, timing: { now }, pollMs: 2 },
    });
    expect(run.code, run.out + run.err).toBe(0);
    return run.out;
  };
  for (const name of ["one", "two"])
    await ofs([
      "register",
      writeFactory(temp(name), { name, repositories: [], reportXOfs }),
    ]);
  const limits = (parallelRuns: number, share?: number) =>
    updateConfig(env, (c) => {
      c.limits.parallelRuns = parallelRuns;
      if (share !== undefined) c.limits.factories = { one: share };
    });
  limits(1);

  const machine = MachineState.open(env, { now });
  closeBeforeRemoval(() => machine.close());
  const db = new DatabaseSync(join(home, "runtime.db"), { readOnly: true });
  closeBeforeRemoval(() => db.close());
  const entry = findFactory(readConfig(env).factories, "one");
  return {
    clock,
    ofs,
    limits,
    /** A task that waits to start. */
    queued: async (name = "one") =>
      taskIdFrom(await ofs(["run", "Wait.", "--factory", name, "--detach"])),
    /** A task at its gate, and the answer a person gives there. */
    atGate: async (name = "one") => {
      const out = await ofs(["run", "Ship it.", "--factory", name]);
      const gate = gateIdFrom(out);
      return {
        id: taskIdFrom(out),
        answer: () => ofs(["answer", gate, "approve", "--no-run"]),
      };
    },
    /** Takes a slot as a task of another process, of factory `one`. */
    holdSlot: (limit = 1) =>
      present(
        machine.tryAcquireSlot({
          factoryId: entry.id,
          taskId: "t-holder",
          limit,
        }),
        "a free slot",
      ),
    /** Resolves once the task waits for a slot, in that line. */
    waits: (line: "urgent_waiters" | "waiters", id: string) =>
      vi.waitFor(
        () => {
          const rows = db.prepare(`SELECT task_id FROM ${line}`).all();
          expect(rows.map((row) => row["task_id"])).toContain(id);
        },
        { timeout: 10_000, interval: 5 },
      ),
    /** What the runtime would ask for the task now. */
    request: (id: string) => {
      const files = { name: entry.name, root: entry.path };
      const store = Store.open(files, { env, now });
      try {
        return slotRequestOf(entry, store, id, readConfig(env).limits);
      } finally {
        store.close();
      }
    },
  };
}

/** Something a test waits for, or holds back until it says so. */
function latch() {
  const gate = new EventEmitter();
  const opened = once(gate, "open");
  return { opened, open: () => void gate.emit("open") };
}

/** The tasks a runner ran, in order. */
const ran = (out: string): (string | undefined)[] =>
  [...out.matchAll(/^running \S+ (t-\w+) /gm)].map((m) => m[1]);

describe("a run slot, for work a person has accepted", () => {
  it("goes to the task whose gate was answered, before one that asked sooner and has not begun", async () => {
    const t = await setup();
    const waiting = await t.queued();
    const accepted = await t.atGate();
    const slot = t.holdSlot();
    const runner = t.ofs(["start", "--drain"]);
    await t.waits("waiters", waiting);
    await accepted.answer();
    await t.waits("urgent_waiters", accepted.id);
    slot.release();
    expect(ran(await runner)).toEqual([accepted.id, waiting]);
  });

  it("goes to a command stage that is run again, before a task that waits to start", async () => {
    const t = await setup(REPORT_WAITS);
    const accepted = await t.atGate("two");
    await accepted.answer();
    // Its command runs once and asks to be run again.
    const first = await t.ofs(["start", "--drain"]);
    expect(first).toContain(`${accepted.id} waiting_retry`);
    // Of the factory that is read first, so the order of the list alone would give it the slot.
    const waiting = await t.queued();
    const slot = t.holdSlot();
    const runner = t.ofs(["start", "--drain"]);
    await t.waits("waiters", waiting);
    t.clock.now += 30_000;
    await t.waits("urgent_waiters", accepted.id);
    slot.release();
    const out = await runner;
    expect(ran(out)).toEqual([accepted.id, waiting]);
    expect(out).toContain(`${accepted.id} completed`);
  });

  it("interrupts no step that runs", async () => {
    const t = await setup();
    const accepted = await t.atGate();
    const running = await t.queued();
    const begun = latch();
    const end = latch();
    const cut: boolean[] = [];
    const { factory } = fakeDrivers();
    const runner = t.ofs(["start", "--drain"], (ctx) => {
      const inner = factory(ctx);
      return {
        runTurn: async (request) => {
          if (request.taskId === running && request.kind === "stage") {
            begun.open();
            await end.opened;
            cut.push(request.signal?.aborted === true);
          }
          return await inner.runTurn(request);
        },
        close: () => inner.close(),
      };
    });
    await begun.opened;
    await accepted.answer();
    await t.waits("urgent_waiters", accepted.id);
    end.open();
    const out = await runner;
    expect(cut).toEqual([false]);
    expect(ran(out)).toEqual([running, accepted.id]);
    expect(out).toContain(`${running} waiting_gate`);
  });

  it("is still one of its factory's share", async () => {
    const t = await setup();
    const accepted = await t.atGate();
    t.limits(2, 1);
    const slot = t.holdSlot(2);
    await accepted.answer();
    const runner = t.ofs(["start", "--drain"]);
    await t.waits("urgent_waiters", accepted.id);
    // The machine has a free slot, and a task of the other factory gets it.
    const other = await t.queued("two");
    await vi.waitFor(
      async () =>
        expect(await t.ofs(["show", other])).toContain("waiting_gate"),
      { timeout: 10_000 },
    );
    await t.waits("urgent_waiters", accepted.id);
    slot.release();
    expect(ran(await runner)).toEqual([other, accepted.id]);
  });

  it("is asked for as by any task once the released step ran", async () => {
    const t = await setup(REPORT_WAITS);
    const accepted = await t.atGate();
    expect(t.request(accepted.id).urgent).toBe(false);
    await accepted.answer();
    // For the slot alone: its commands take their turn in the work pool.
    const first = { urgent: true, slotOnly: true };
    expect(t.request(accepted.id)).toMatchObject(first);
    await t.ofs(["start", "--drain"]);
    expect(t.request(accepted.id)).toMatchObject(first);
    t.clock.now += 30_000;
    await t.ofs(["start", "--drain"]);
    expect(t.request(accepted.id).urgent).toBe(false);
  });
});
