// @module-tag protection
/**
 * `limits.parallelRuns` holds for the machine, whatever numbers of slots its factories are given
 * (docs/queue.md, "Pauses and slots"), and an agent cannot give a factory a number by the way. The
 * numbers are set by `ofs queue`, and the slots asked for as a runner asks.
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import type { QueueView } from "../../src/queue/view.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  limitWarnings,
  runLimits,
  slotLimit,
  slotsAsked,
} from "../../src/runtime/factory-slots.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  cli,
  closeBeforeRemoval,
  personEnv,
  present,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();
const AGENT = { CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: "s1" };

/** A machine that runs `parallelRuns` tasks at once, with these factories. */
async function machine(parallelRuns: number, ...names: string[]) {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  for (const name of names)
    await registerFactory(
      writeFactory(join(temp(name), name), { name, repositories: [] }),
      { env },
    );
  const allow = (count: number) =>
    updateConfig(env, (config) => {
      config.limits.parallelRuns = count;
    });
  await allow(parallelRuns);
  const runtime = openRuntime({ env });
  closeBeforeRemoval(() => runtime.close());
  const storeOf = runtime.store.bind(runtime);
  const queue = (name: string, args: string[], by: NodeJS.ProcessEnv = {}) =>
    cli(["queue", ...args, "--factory", name], {
      home,
      cwd: home,
      env: { OFS_ACTOR: "sam", ...by },
    });
  const list = async (name: string): Promise<QueueView> =>
    JSON.parse((await queue(name, ["list", "--json"])).out);
  let tasks = 0;
  return {
    allow,
    list,
    slots: (name: string, what: string, count: number) =>
      queue(name, ["slots", what, String(count)]),
    byAgent: async (name: string, what: string, count: number) => {
      const { version } = await list(name);
      const args = ["slots", what, String(count), "--from", String(version)];
      return queue(name, args, AGENT);
    },
    limit: () => slotLimit(readConfig(env), storeOf),
    warnings: () => limitWarnings(readConfig(env), storeOf),
    /** Starts as many tasks of the factory as get a slot. */
    fill(name: string) {
      const config = readConfig(env);
      const entry = present(
        config.factories.find((one) => one.name === name),
        name,
      );
      const held = [];
      for (;;) {
        const slot = runtime.machine.tryAcquireSlot({
          factoryId: entry.id,
          taskId: `t-${(tasks += 1)}`,
          ...slotsAsked(entry, storeOf(entry), runLimits(config, storeOf)),
        });
        if (slot === undefined) return held;
        held.push(slot);
      }
    },
  };
}

it("AC1: with a number of its own for one of two factories, both together run no more than the machine's number", async () => {
  const m = await machine(3, "shop", "blog");
  const { code, out, err } = await m.slots("shop", "total", 1);
  expect(code, err).toBe(0);
  expect(out).toContain(
    "the factory has a number of slots of its own from now on, 1; 2 of the 3 of limits.parallelRuns are left for blog",
  );
  expect((await m.list("blog")).slots).toMatchObject({ total: 2, own: false });
  expect(m.limit()).toBe(3);
  // Whichever is first.
  const blog = m.fill("blog");
  const shop = m.fill("shop");
  expect([blog.length, shop.length]).toEqual([2, 1]);
  for (const slot of [...blog, ...shop]) slot.release();
  expect(m.fill("shop")).toHaveLength(1);
  expect(m.fill("blog")).toHaveLength(2);
});

it("AC1: a number is refused when it would be more than the others leave", async () => {
  const m = await machine(3, "shop", "blog");
  await m.slots("shop", "total", 2);
  const refused = await m.slots("blog", "total", 2);
  expect(refused.code).toBe(2);
  expect(refused.err).toContain("can have a number of 1 at most, not 2");
  expect((await m.list("blog")).slots.own).toBe(false);
  expect((await m.slots("blog", "total", 1)).code).toBe(0);
  expect((await m.slots("shop", "total", 3)).code).toBe(2);
});

it("AC1: tasks that run when a number is set, and a machine's number lowered below the factories' own, still hold", async () => {
  const m = await machine(2, "shop", "blog");
  const before = m.fill("blog");
  expect(before).toHaveLength(2);
  await m.slots("shop", "total", 1);
  // Nothing is stopped, and nothing starts beyond the machine's number.
  expect(m.fill("shop")).toHaveLength(0);
  before[0]?.release();
  expect(m.fill("shop")).toHaveLength(1);
  before[1]?.release();

  await m.allow(4);
  await m.slots("shop", "total", 4);
  expect(m.warnings()).toEqual([
    expect.stringContaining("no slot is left for blog"),
  ]);
  expect(m.fill("blog")).toHaveLength(0);
  await m.allow(2);
  expect(m.warnings()[0]).toContain("are 4 together, and no more than 2");
  expect(m.limit()).toBe(2);
  // One of its slots is in use already.
  expect(m.fill("shop")).toHaveLength(1);
  // Lowered step by step, though it is still more than the machine has.
  expect((await m.slots("shop", "total", 3)).code).toBe(0);
});

it("AC2: an agent's first reserved number is refused with the reason and changes nothing; a person's is accepted", async () => {
  const m = await machine(2, "shop", "blog");
  for (const what of ["repairs", "benchmarks", "automations"]) {
    const { code, err } = await m.byAgent("shop", what, 1);
    expect(code).toBe(2);
    expect(err).toContain("how many tasks run at once is for a person to set");
  }
  expect((await m.list("shop")).slots).toMatchObject({
    own: false,
    repairs: 0,
  });
  expect(m.limit()).toBe(2);

  const { code, out, err } = await m.slots("shop", "repairs", 1);
  expect(code, err).toBe(0);
  expect(out).toContain(
    "none of the 2 of limits.parallelRuns is left for blog, where nothing starts",
  );
  expect((await m.list("shop")).slots).toMatchObject({ total: 2, repairs: 1 });
  expect(m.limit()).toBe(2);
  // Now that a person gave it a number, how it is divided is open to an agent.
  expect((await m.byAgent("shop", "benchmarks", 0)).code).toBe(0);
  expect((await m.byAgent("shop", "repairs", 0)).code).toBe(0);
  expect((await m.list("shop")).slots.total).toBe(2);
});
