/**
 * What a kickback is (docs/execution.md, "Edges"; D-real-data-faults-1): an edge after a gate's
 * answer that sends the work back to be done again. An answer that takes the next step once more,
 * after that step failed and returned the task to the gate, is no kickback, although the task has
 * been in that step: the numbers, the Inbox and `ofs answer --criteria` all read the one mark.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { isBehind, STAGE_START_EVENTS } from "../../src/exec/edge-gate.js";
import { Store } from "../../src/exec/store.js";
import { taskNumbers } from "../../src/numbers/task-numbers.js";
import {
  answerDirection,
  DIRECTION_EVENTS,
} from "../../src/ui/server/api/inbox-history.js";
import { drive, makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/**
 * `implement` -> `ship` -> `land`, as a factory that lands its change has it: the gate of `ship`
 * sends the work back to `implement` (`rework`) or on to `land` (`ship`), and a landing that
 * failed returns the task to the gate.
 */
function factory(name: string) {
  return makeFactory({
    name,
    root: `${ctx.home}/checkouts/${name}`,
    workers: { foreman: { role: "foreman" }, implementer: {} },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "implementer",
          prompt: "Make the change.",
          to: "ship",
        },
        ship: {
          worker: "foreman",
          prompt: "Report what changed.",
          outputs: "A note for the person who decides.",
          gates: {
            ship: {
              prompt: "Answer 'ship' to land the change, or 'rework'.",
              outputs: "'ship', or 'rework' with notes.",
              x: { answers: ["ship", "rework"] },
            },
          },
          to: [
            {
              to: "implement",
              when: "The ship gate was answered 'rework'.",
              x: { when: { gate: "ship", equals: "rework" } },
            },
            { to: "land", when: "The ship gate was answered 'ship'." },
          ],
        },
        land: {
          worker: "implementer",
          prompt: "Land the change.",
          outputs: "What became of it.",
          to: [
            {
              to: "ship",
              when: "The landing failed.",
              x: { when: { output: "result", equals: "failed" } },
            },
            { to: "end", when: "The change has landed." },
          ],
        },
      },
    },
  });
}

/** The first landing fails, the second lands. */
const script = () =>
  scriptTable([
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done({ summary: "Changed it." }),
    },
    { kind: "stage", stage: "ship", reply: reply.done({ note: "Ready." }) },
    {
      kind: "stage",
      stage: "land",
      visit: 1,
      reply: reply.done({ result: "failed" }),
    },
    { kind: "stage", stage: "land", reply: reply.done({ result: "merged" }) },
  ]);

describe("an answer that takes the next step once more", () => {
  it("is no kickback in the log, in the numbers or on the Inbox; the answer that sends the work back is", async () => {
    const effective = factory("landing-tried-again");
    const store = Store.open(effective);
    const agent = new FakeAgent(script(), { sessions: store.sessions });
    const executor = new Executor({ factory: effective, store, driver: agent });
    const task = executor.createTask("Add the gift message.");
    const { outcome } = await drive(executor, task.id, [
      { gate: "ship", choice: "rework", text: "Say what changed." },
      { gate: "ship", choice: "ship" },
      // The landing failed and the task is at the gate again: `ship` tries it once more.
      { gate: "ship", choice: "ship" },
    ]);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const events = store.events(task.id);
    expect(
      events.flatMap((e) => (e.type === "stage.started" ? [e.stage] : [])),
    ).toEqual([
      "implement",
      "ship",
      "implement",
      "ship",
      "land",
      "ship",
      "land",
    ]);
    expect(
      events.flatMap((e) =>
        e.type === "edge.chosen" && e.payload.from === "ship"
          ? [[e.payload.to, e.payload.kickback]]
          : [],
      ),
    ).toEqual([
      ["implement", true],
      ["land", false],
      ["land", false],
    ]);
    expect(taskNumbers(task.id, events).kickbacks).toBe(1);
    const read = store.eventsOf(task.id, DIRECTION_EVENTS);
    const gates = store
      .listGates({ taskId: task.id })
      .map((gate) => answerDirection(read, gate));
    expect(gates).toEqual(["back", "on", "on"]);
    // The rule itself: behind is entered first no later than the stage the edge leaves.
    const started = store.eventsOf(task.id, STAGE_START_EVENTS);
    expect(isBehind(started, "ship", "implement")).toBe(true);
    expect(isBehind(started, "ship", "ship")).toBe(true);
    expect(isBehind(started, "ship", "land")).toBe(false);
    expect(isBehind(started, "ship", "never-entered")).toBe(false);
    expect(isBehind(started, "ship", "end")).toBe(false);
    // From the landing, the gate's stage is behind: an edge back to it would be a send-back.
    expect(isBehind(started, "land", "ship")).toBe(true);
    store.close();
  });
});
