// @module-tag data
/** How many tasks a factory may run at once (`src/runtime/factory-slots.ts`), from its queue and the machine's config. */
import { join } from "node:path";
import { expect, it } from "vitest";
import { RUNTIME_ACTOR } from "../../src/exec/actor.js";
import { Store } from "../../src/exec/store.js";
import type { Facts } from "../../src/queue/facts.js";
import { setSlots } from "../../src/queue/slots.js";
import { changeQueue } from "../../src/queue/write.js";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import {
  limitWarnings,
  runLimits,
  slotLimit,
  slotsAsked,
} from "../../src/runtime/factory-slots.js";
import { closeBeforeRemoval, present, useTemp } from "./helpers.js";

const temp = useTemp();

/** Two factories on a machine whose config lets four tasks run, one of them at `shop`. */
async function machine() {
  const env = { OFS_HOME: temp("home") };
  await updateConfig(env, (config) => {
    config.limits.parallelRuns = 4;
    config.limits.factories = { shop: 1 };
    config.factories = ["shop", "blog"].map((name) => ({
      id: `f-${name}`,
      name,
      path: join(temp(name), name),
    }));
  });
  const config = readConfig(env);
  const stores = new Map(
    config.factories.map(({ id, name, path }) => {
      const store = Store.open({ name, root: path }, { env });
      closeBeforeRemoval(() => store.close());
      return [id, store];
    }),
  );
  const storeOf = ({ id }: { id: string }) => stores.get(id);
  const facts: Facts = {
    tickets: new Set(),
    pulls: new Set(),
    begun: new Map(),
    ended: new Map(),
    slots: 1,
    here: "here",
  };
  return {
    config,
    storeOf,
    /** What a request of the factory asks for; `counts`: whose slots count for it. */
    asked(name: string) {
      const entry = present(
        config.factories.find((one) => one.name === name),
        name,
      );
      const { counts = () => true, ...rest } = slotsAsked(
        entry,
        storeOf(entry),
        runLimits(config, storeOf),
      );
      return { ...rest, counts: ["f-shop", "f-blog"].filter(counts) };
    },
    set: (name: string, what: "total" | "repairs", count: number) =>
      changeQueue(
        {
          store: present(stores.get(`f-${name}`), name),
          actor: RUNTIME_ACTOR,
          facts,
        },
        "slots",
        (queue) => {
          setSlots(queue, what, count);
          return { summary: "set" };
        },
      ),
  };
}

it("AC7: factories without a number of their own share limits.parallelRuns, each up to its part, as before", async () => {
  const m = await machine();
  const both = ["f-shop", "f-blog"];
  const all = { limit: 4, machine: 4, counts: both };
  expect(m.asked("shop")).toEqual({ ...all, share: 1 });
  expect(m.asked("blog")).toEqual(all);
  expect(slotLimit(m.config, m.storeOf)).toBe(4);
  expect(limitWarnings(m.config, m.storeOf)).toEqual([]);
});

it("a factory with its own number shares none and leaves the others the rest, and a key of the config that holds for nothing is said", async () => {
  const m = await machine();
  m.set("shop", "total", 3);
  expect(m.asked("shop")).toEqual({
    limit: 3,
    keep: 0,
    counts: ["f-shop"],
    machine: 4,
  });
  expect(m.asked("blog")).toEqual({ limit: 1, counts: ["f-blog"], machine: 4 });
  expect(slotLimit(m.config, m.storeOf)).toBe(4);
  expect(limitWarnings(m.config, m.storeOf)).toEqual([
    "limits.factories.shop is ignored: shop has its own number of slots, 3 (ofs queue slots total); remove it",
  ]);
  m.set("shop", "total", 1);
  m.set("blog", "total", 2);
  expect(slotLimit(m.config, m.storeOf)).toBe(3);
});

it("a factory that keeps slots for repairs has its own number from then on, the one it had", async () => {
  const m = await machine();
  m.set("shop", "total", 2);
  m.set("shop", "repairs", 1);
  expect(m.asked("shop")).toMatchObject({ limit: 2, keep: 1 });
});
