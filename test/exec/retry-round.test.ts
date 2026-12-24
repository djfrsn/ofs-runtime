/**
 * What a retry of a task that failed at a visit limit covers (docs/execution.md, "What counts
 * toward the limit"): one round of the whole loop, however many of its stages are at their limits,
 * up to the stage that ended the task, and no more.
 */
import { expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** implement -> check -> review, which sends the work back until its visit `approvedAt`. */
function task(
  limits: Record<"implement" | "check" | "review", number>,
  approvedAt: number,
) {
  const factory = makeFactory({
    name: "retried",
    root: ctx.home,
    workers: { foreman: { role: "foreman" }, builder: {}, critic: {} },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "builder",
          x: { maxVisits: limits.implement },
          to: "check",
        },
        check: {
          worker: "critic",
          x: { maxVisits: limits.check },
          to: "review",
        },
        review: {
          worker: "critic",
          outputs: "The verdict.",
          x: { maxVisits: limits.review },
          to: [
            {
              to: "implement",
              when: "It needs changes.",
              x: { when: { output: "verdict", equals: "changes" } },
            },
            { to: "end", when: "It is approved." },
          ],
        },
      },
    },
  });
  const store = Store.open(factory);
  const driver = new FakeAgent(
    ({ meta }) =>
      reply.done({
        verdict: (meta.visit ?? 1) >= approvedAt ? "approved" : "changes",
      }),
    { sessions: store.sessions },
  );
  const executor = new Executor({ factory, store, driver });
  const { id } = executor.createTask("Make it fast.");
  return {
    run: () => executor.run(id),
    retry: () => {
      retryTask(store, id, { by: "owner", channel: "cli" });
      return executor.run(id);
    },
    events: () => store.events(id),
    differences: () => verifyTaskState(store, id).differences,
  };
}

const entered = (events: readonly OfsEvent[]): string[] =>
  events.flatMap((e) =>
    e.type === "stage.started" ? [`${e.stage}#${e.payload.visit}`] : [],
  );

const FIRST = ["implement#1", "check#1", "review#1"];
const SECOND = ["implement#2", "check#2", "review#2"];

it("goes through the whole loop once, with every stage of it at its limit", async () => {
  const t = task({ implement: 1, check: 1, review: 1 }, 2);
  expect((await t.run()).status).toBe("failed");
  expect((await t.retry()).status).toBe("completed");
  expect(entered(t.events())).toEqual([...FIRST, ...SECOND]);
  expect(t.differences()).toEqual([]);
});

it("is stopped at a second round over the limit, and another retry is another round", async () => {
  const t = task({ implement: 1, check: 1, review: 1 }, 3);
  expect((await t.run()).failureReason).toBe(
    "stage implement would be entered a 2nd time (maxVisits 1)",
  );
  const second = await t.retry();
  expect(second.failureReason).toBe(
    "stage implement would be entered a 3rd time (maxVisits 1)",
  );
  expect(entered(t.events())).toEqual([...FIRST, ...SECOND]);
  expect((await t.retry()).status).toBe("completed");
});

it("ends at the stage that ended the task, also when that is in the middle of the loop", async () => {
  const t = task({ implement: 2, check: 1, review: 2 }, 9);
  expect((await t.run()).failureReason).toBe(
    "stage check would be entered a 2nd time (maxVisits 1)",
  );
  // `check` again, then `review`, then `implement` past its own limit, and no more.
  expect((await t.retry()).failureReason).toBe(
    "stage check would be entered a 3rd time (maxVisits 1)",
  );
  expect(entered(t.events())).toEqual([
    ...FIRST,
    "implement#2",
    "check#2",
    "review#2",
    "implement#3",
  ]);
});
