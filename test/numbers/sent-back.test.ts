/**
 * How often a task was sent back (`src/numbers/sent-back.ts`): first over event lists written by
 * hand, then over logs the executor wrote with the scripted agent, which show what a retry, a
 * rejected output, a failed check and a waiting command really leave there. The delivery that
 * meets a conflict is also read from a real log, in `test/runtime/deliver-sync.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import {
  reworkCount,
  taskFacts,
  type NumbersEvent,
} from "../../src/numbers/index.js";
import { drive, makeFactory, useTempHome } from "../exec/helpers.js";
import { sampleFactory, sampleScript } from "../exec/sample.js";

const ctx = useTempHome();

const event = (
  type: string,
  stage?: string,
  payload: unknown = {},
): NumbersEvent => ({
  type,
  time: "2026-03-01T10:00:00Z",
  payload,
  ...(stage !== undefined && { stage }),
});

/** A log that enters the stages in this order; `/name` ends a stage that holds stages. */
function entering(way: string): NumbersEvent[] {
  const visits = new Map<string, number>();
  return way.split(" ").map((step) => {
    if (step.startsWith("/")) return event("stage.ended", step.slice(1));
    const visit = (visits.get(step) ?? 0) + 1;
    visits.set(step, visit);
    return event("visit.counted", step, { visit, maxVisits: 9 });
  });
}

const count = (events: readonly NumbersEvent[]) =>
  reworkCount(taskFacts("t-1", events));

/** The change a scripted turn leaves in the workspace. */
const files = (text: string) => ({ files: { "change.txt": text } });

describe("how often a task was sent back", () => {
  it.each([
    ["never", "implement checks review deliver", 0],
    [
      "one trip back through a loop of three",
      "implement checks review implement checks review deliver",
      1,
    ],
    [
      "one trip back through a loop of five",
      "implement early started review result implement early started review result deliver",
      1,
    ],
    ["back from two places", "plan build review build review plan build", 2],
    ["two loops, one after the other", "a b a b c d c d", 2],
    ["a loop inside a loop", "a b c b c a b c b c", 3],
    ["the same stage again, left for no other", "implement implement ship", 1],
  ])("%s: %s is %i", (_, way, times) => {
    expect(count(entering(way))).toBe(times);
  });

  it("judges the way out of a stage that holds stages from that stage, not from its last one", () => {
    // `wait` was first entered after `build` and before `review`, which is inside `build`: going on
    // from `build` to `wait` is forward, and only the return from `wait` to `build` is a way back.
    const way =
      "build implement /build wait build implement review /build wait";
    expect(count(entering(way))).toBe(1);
    // A stage that holds stages, done again right after it ended.
    expect(count(entering("build implement /build build implement"))).toBe(1);
  });

  it("counts a delivery that sent the work back without an edge", () => {
    const events = entering(
      "implement review deliver implement review deliver",
    );
    events.splice(
      3,
      0,
      event("deliver.synced", "deliver", { outcome: "conflict" }),
      event("output.rejected", "deliver", { visit: 1, attempt: 1 }),
    );
    expect(events.some(({ type }) => type === "edge.chosen")).toBe(false);
    expect(count(events)).toBe(1);
  });
});

describe("how often a task was sent back, over logs the executor wrote", () => {
  it("a retry, a rejected output, a failed check and a command run again are none", async () => {
    const clock = { now: 1_700_000_000_000 };
    const factory = makeFactory({
      name: "none-back",
      root: `${ctx.home}/checkouts/none-back`,
      workers: { foreman: { role: "foreman" } },
      blueprint: {
        worker: "foreman",
        start: "implement",
        stages: {
          implement: {
            worker: "foreman",
            prompt: "Make the change.",
            x: {
              maxAttempts: 1,
              checks: [{ name: "ready", run: "grep -q ready change.txt" }],
            },
            to: "wait",
          },
          wait: {
            worker: "foreman",
            prompt: "The command says whether the build is done.",
            x: {
              run: {
                shell: "sh",
                command: "test -f asked || { touch asked; exit 75; }",
                exitCodes: { 0: "success", default: "retry" },
                retry: { intervalSeconds: 30, maxRuns: 5 },
              },
            },
            to: "end",
          },
        },
      },
    });
    const store = Store.open(factory, { now: () => clock.now });
    const replies = [
      { raw: "No result block." },
      reply.done({}, files("draft\n")),
      reply.done({}, files("ready\n")),
    ];
    const driver = new FakeAgent(
      scriptTable([
        {
          kind: "stage",
          stage: "implement",
          reply: () => replies.shift() ?? { raw: "" },
        },
      ]),
      { sessions: store.sessions },
    );
    const executor = new Executor({ factory, store, driver });
    const { id } = executor.createTask("Add the gift message.");
    expect((await executor.run(id)).status).toBe("failed");
    retryTask(store, id, { by: "owner" });
    expect((await executor.run(id)).status).toBe("waiting_retry");
    clock.now += 30_000;
    const outcome = await executor.run(id);
    expect(outcome.status, outcome.failureReason).toBe("completed");

    const events = store.events(id);
    const seen = (type: string) => events.filter((e) => e.type === type).length;
    expect(seen("task.retried")).toBe(1);
    expect(seen("output.rejected")).toBe(2);
    expect(
      events.some((e) => e.type === "check.ran" && !e.payload.passed),
    ).toBe(true);
    expect(seen("command.started")).toBe(2);
    expect(count(events)).toBe(0);
    store.close();
  });

  it("a loop inside a nested scope and one around it count once each", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    const driver = new FakeAgent(
      sampleScript([
        // The first review asks for changes; every later one approves.
        {
          kind: "edge",
          stage: "review",
          reply: () => reply.edge(store.visitCount(id, "review") === 1 ? 1 : 2),
        },
      ]),
      { sessions: store.sessions },
    );
    const executor = new Executor({ factory, store, driver });
    const { id } = executor.createTask("Add a --quiet flag.");
    const { outcome } = await drive(executor, id, [
      { gate: "go_live", choice: "rework", text: "Say why." },
      { gate: "go_live", choice: "ship" },
    ]);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const facts = taskFacts(id, store.events(id));
    expect(facts.visits).toEqual({
      assess: 2,
      build: 2,
      implement: 3,
      review: 3,
      ship: 2,
    });
    expect(reworkCount(facts)).toBe(2);
    store.close();
  });
});
