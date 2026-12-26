/**
 * Whether anybody attends a task whose log is from before the actor was recorded
 * (`src/exec/attended.ts`): only an automation's own start says that nobody does, and any answer at
 * a gate but the policy's own and a delegate's ends it. Most logs with an actor are tested through
 * the runtime (`test/runtime/attended.test.ts`).
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import type { Actor } from "../../src/exec/actor.js";
import { isUnattended } from "../../src/exec/attended.js";
import type { TaskTrigger } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { answerGate } from "../../src/exec/gates.js";
import { Store } from "../../src/exec/store.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const ALEX: Actor = { kind: "person", name: "alex", via: "cli" };
const NIGHTLY = { automation: "nightly", key: "2026-01-01T00:00:00.000Z" };

it.each<[string, TaskTrigger | undefined, boolean]>([
  ["nothing", undefined, false],
  ["a poll", NIGHTLY, true],
  ["a schedule", { ...NIGHTLY, by: "schedule" }, true],
  ["a person's own request", { ...NIGHTLY, by: "asked" }, false],
])("reads an old log that names %s as the start", (_, trigger, unattended) => {
  const factory = makeFactory({
    name: "old-log",
    root: join(ctx.home, "checkouts", "old-log"),
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "work",
      stages: { work: { worker: "foreman", outputs: "A line.", to: "end" } },
    },
  });
  const store = Store.open(factory);
  const driver = new FakeAgent(() => ({ text: "" }));
  const executor = new Executor({ factory, store, driver });
  const { id } = executor.createTask(
    "Tidy up.",
    trigger === undefined ? {} : { trigger },
  );
  expect(isUnattended(store, id)).toBe(unattended);
});

it.each<[string, string, Actor | undefined, boolean]>([
  ["no actor, as a person's", "human", undefined, false],
  ["no actor and a delegate", "delegate", undefined, true],
  ["a person", "human", ALEX, false],
  ["a command of a task", "human", { ...ALEX, ofTask: true }, true],
])(
  "reads an answer at a gate that names %s",
  async (_, by, actor, unattended) => {
    const factory = makeFactory({
      name: "old-answer",
      root: join(ctx.home, "checkouts", "old-answer"),
      workers: { foreman: { role: "foreman" } },
      blueprint: {
        worker: "foreman",
        start: "work",
        stages: {
          work: {
            worker: "foreman",
            outputs: "A line.",
            gates: { ship: { prompt: "Accept it?", outputs: "A word." } },
            to: "end",
          },
        },
      },
    });
    const store = Store.open(factory);
    const driver = new FakeAgent(() => reply.done({ line: "Done." }));
    const executor = new Executor({ factory, store, driver });
    const { id } = executor.createTask("Tidy up.", { trigger: NIGHTLY });
    const { openGates } = await executor.run(id);
    expect(isUnattended(store, id)).toBe(true);
    const answer = { text: "Yes.", ...(actor !== undefined && { actor }) };
    answerGate(store, openGates[0]?.id ?? "", answer, by);
    expect(isUnattended(store, id)).toBe(unattended);
  },
);
