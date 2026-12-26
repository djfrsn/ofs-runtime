/**
 * The gate the runtime opens when a stage reaches its visit limit
 * (`x-ofs.atVisitLimit`, docs/execution.md): the default that still fails, the gate that opens
 * with no model turn, each of its three answers, and the limits it leaves alone.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import type { EventOf, OfsEvent } from "../../src/exec/events.js";
import {
  FakeAgent,
  reply,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import { answerGate, type GateAnswerInput } from "../../src/exec/gates.js";
import { retryTask } from "../../src/exec/interventions.js";
import { renderLogText } from "../../src/exec/log.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import type { JsonObject } from "../../src/model/types.js";
import {
  makeFactory,
  useTempHome,
  type EdgeEntry,
  type ScriptedAnswer,
} from "./helpers.js";

const ctx = useTempHome();

/**
 * How `review` leaves for `implement`: by code, by a condition on its output or on the answer at
 * its `signoff` gate, or by the foreman choosing from the list.
 */
type Route = "code" | "condition" | "gate" | "model";

const ROUTES = {
  code: "implement",
  condition: [
    {
      to: "implement",
      when: "The review asked for changes.",
      x: { when: { output: "verdict", equals: "changes" } },
    },
    { to: "ship", when: "The review approved the change." },
  ],
  gate: [
    {
      to: "implement",
      when: "The signoff gate sent the work back.",
      x: { when: { gate: "signoff", equals: "back" } },
    },
    { to: "ship", when: "The signoff gate did not open." },
  ],
  model: [
    { to: "implement", when: "The review asked for changes." },
    { to: "ship", when: "The review approved the change." },
  ],
} satisfies Record<Route, string | EdgeEntry[]>;

/** The gate `review` declares when a case asks for one: a human answer, so a kickback. */
const SIGNOFF = {
  signoff: {
    prompt: "Send the work back?",
    outputs: "'back'.",
    x: { answers: ["back"] },
  },
};

/** Every turn of these tests: the reviewer never approves, so the loop runs into the limit. */
const SCRIPT: FakeScript = (turn) => {
  if (turn.kind === "gate") return reply.gate(true);
  if (turn.kind === "edge") return reply.edge(1);
  if (turn.meta.stage === "review") return reply.done({ verdict: "changes" });
  return reply.done({ summary: `${turn.meta.stage ?? "?"} done` });
};

/**
 * root (foreman): start -> implement -> review -> (implement | ship) -> end.
 * `implement` may be entered twice, so the third edge into it reaches the limit.
 */
function limitFactory(
  atVisitLimit?: JsonObject,
  route: Route = "model",
  signoff = false,
) {
  const review = {
    worker: "critic",
    outputs: "The verdict.",
    to: ROUTES[route],
  };
  const factory = makeFactory({
    name: "limits",
    root: ctx.home,
    workers: { foreman: { role: "foreman" }, builder: {}, critic: {} },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "builder",
          outputs: "A summary of the change.",
          x: atVisitLimit ? { maxVisits: 2, atVisitLimit } : { maxVisits: 2 },
          to: "review",
        },
        review: signoff ? { ...review, gates: SIGNOFF } : review,
        ship: { worker: "foreman", outputs: "A note.", to: "end" },
      },
    },
  });
  const store = Store.open(factory);
  const agent = new FakeAgent(SCRIPT, { sessions: store.sessions });
  return {
    factory,
    store,
    agent,
    executor: new Executor({ factory, store, driver: agent }),
  };
}

const GATE = { gate: true, accept: "ship" };
const BOTH_FORMS = [GATE, { accept: "ship" }];

/**
 * Runs a task to its end, or to the first gate the script has no answer for: `drive` demands an
 * answer for every gate, and these tests also look at a gate while it is still open.
 */
async function run(
  atVisitLimit: JsonObject | undefined,
  answers: ScriptedAnswer[] = [],
  route: Route = "model",
  signoff = false,
) {
  const parts = limitFactory(atVisitLimit, route, signoff);
  const taskId = parts.executor.createTask("Add a --quiet flag.").id;
  const queue = [...answers];
  let outcome = await parts.executor.run(taskId);
  for (
    let guard = 0;
    guard < 50 && outcome.status === "waiting_gate";
    guard++
  ) {
    const next = queue.shift();
    if (next === undefined) break;
    const gate = outcome.openGates[0];
    if (!gate) throw new Error("waiting_gate without an open gate");
    expect(gate.gate).toBe(next.gate);
    const input: GateAnswerInput = { channel: "cli" };
    if (next.choice !== undefined) input.choice = next.choice;
    if (next.delegate !== undefined) {
      input.delegate = next.delegate;
      input.rule = { factory: "limits", gate: next.gate };
    }
    answerGate(
      parts.store,
      gate.id,
      input,
      next.delegate === undefined ? "human" : "delegate",
    );
    outcome = await parts.executor.run(taskId);
  }
  return { ...parts, taskId, outcome, events: parts.store.events(taskId) };
}

const opened = (events: readonly OfsEvent[]): EventOf<"gate.opened">[] =>
  events.filter((e): e is EventOf<"gate.opened"> => e.type === "gate.opened");

const edges = (events: readonly OfsEvent[]): EventOf<"edge.chosen">[] =>
  events.filter((e): e is EventOf<"edge.chosen"> => e.type === "edge.chosen");

describe("the default: the task fails at the limit", () => {
  it("fails with the message it has always failed with", async () => {
    const { outcome, events } = await run(undefined);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toBe(
      "stage implement would be entered a 3rd time (maxVisits 2)",
    );
    expect(opened(events)).toEqual([]);
    expect(events.some((e) => e.type === "visit.limit")).toBe(true);
  });

  it("fails the same way when the setting says so in as many words", async () => {
    const { outcome } = await run({ gate: false });
    expect(outcome.failureReason).toBe(
      "stage implement would be entered a 3rd time (maxVisits 2)",
    );
  });
});

describe("the gate the runtime opens", () => {
  it.each(BOTH_FORMS)("opens for %j with no model turn", async (atLimit) => {
    const { outcome, events, agent } = await run(atLimit);
    expect(outcome.status).toBe("waiting_gate");
    const gates = opened(events);
    expect(gates).toHaveLength(1);
    const payload = gates[0]?.payload;
    if (payload === undefined) throw new Error("no gate");
    expect(payload.gate).toBe("visit-limit");
    expect(payload.mode).toBe("limit");
    expect(payload.answers).toEqual(["accept", "again", "stop"]);
    expect(payload.visitLimit).toEqual({
      from: "review",
      to: "implement",
      visit: 3,
      maxVisits: 2,
      accept: "ship",
      choice: { how: "model", choice: 1, reason: "scripted" },
      options: [
        { to: "implement", when: "The review asked for changes." },
        { to: "ship", when: "The review approved the change." },
      ],
    });
    // The gate is on the stage the edge leaves, and shows that stage's outputs.
    expect(gates[0]?.stage).toBe("review");
    expect(payload.presented).toContain('"verdict": "changes"');
    // No turn was asked to open it: the last turn is the edge choice that ran into the limit.
    expect(agent.calls.at(-1)?.kind).toBe("edge");
    expect(agent.calls.filter((c) => c.kind === "gate")).toEqual([]);
  });

  it("says in its prompt which stage, which limit, which edge and what each answer does", async () => {
    const { events } = await run(GATE);
    const payload = opened(events)[0]?.payload;
    if (payload === undefined) throw new Error("no gate");
    expect(payload.prompt).toContain(
      "Stage implement has reached its visit limit: the task may enter it 2 time(s), and the edge below would be its 3rd.",
    );
    expect(payload.prompt).toContain(
      "The edge that was about to be taken: review -> implement, chosen by foreman, edge 1 of 2: scripted.",
    );
    expect(payload.prompt).toContain("review -> ship");
    expect(payload.prompt).toContain("The limit stays 2");
  });

  it("holds the task at the gate, and a restart takes the answer up where it was", async () => {
    const { store, factory, taskId, outcome } = await run(GATE);
    expect(outcome.status).toBe("waiting_gate");
    const gate = outcome.openGates[0];
    if (!gate) throw new Error("no open gate");
    // A new process: a store, an agent and an executor of their own on the same factory.
    const restarted = Store.open(factory);
    const agent = new FakeAgent(() => reply.done({ summary: "again" }), {
      sessions: restarted.sessions,
    });
    const executor = new Executor({ factory, store: restarted, driver: agent });
    const waiting = await executor.run(taskId);
    expect(waiting.status).toBe("waiting_gate");
    expect(waiting.openGates.map((g) => g.id)).toEqual([gate.id]);
    expect(agent.calls).toEqual([]);
    answerGate(restarted, gate.id, { choice: "accept" }, "human");
    const after = await executor.run(taskId);
    expect(after.status).toBe("completed");
    // One task, one log: the first store sees the answer the second one wrote.
    expect(store.events(taskId).some((e) => e.type === "task.completed")).toBe(
      true,
    );
  });
});

describe("the answers", () => {
  it("accept: the task goes on along the forward edge the stage names", async () => {
    const { outcome, events } = await run(GATE, [
      { gate: "visit-limit", choice: "accept" },
    ]);
    expect(outcome.status).toBe("completed");
    const chosen = edges(events).at(-2);
    expect(chosen?.payload).toMatchObject({
      from: "review",
      to: "ship",
      how: "limit",
      atVisitLimit: {
        answer: "accept",
        stage: "implement",
        visit: 3,
        maxVisits: 2,
      },
    });
    // `implement` was never entered a third time.
    const entries = events.filter(
      (e) => e.type === "visit.counted" && e.stage === "implement",
    );
    expect(entries).toHaveLength(2);
  });

  it("accept: a forward edge of `end` ends the task there", async () => {
    const { outcome, events } = await run({ gate: true, accept: "end" }, [
      { gate: "visit-limit", choice: "accept" },
    ]);
    expect(outcome.status).toBe("completed");
    expect(edges(events).at(-1)?.payload).toMatchObject({
      from: "review",
      to: "end",
      how: "limit",
      atVisitLimit: { answer: "accept" },
    });
    // `ship` is never entered: the forward edge the stage names goes straight to the end.
    expect(events.some((e) => e.stage === "ship")).toBe(false);
  });

  it("again: the stage is entered once more, recorded as the extra visit it is", async () => {
    const { outcome, events } = await run(GATE, [
      { gate: "visit-limit", choice: "again" },
      { gate: "visit-limit", choice: "accept" },
    ]);
    expect(outcome.status).toBe("completed");
    const extra = events.find(
      (e) =>
        e.type === "visit.counted" &&
        e.stage === "implement" &&
        e.payload.visit === 3,
    );
    expect(extra?.payload).toEqual({
      visit: 3,
      maxVisits: 2,
      atLimitGate: true,
    });
    expect(renderLogText(events)).toContain(
      "visit implement #3 of 2, allowed at the visit-limit gate",
    );
    const chosen = edges(events).filter((e) => e.payload.to === "implement");
    expect(chosen.at(-1)?.payload).toMatchObject({
      how: "model",
      atVisitLimit: { answer: "again", stage: "implement", visit: 3 },
    });
    expect(renderLogText(events)).toContain(
      "edge review -> implement (by foreman: 1 of 2, again at the visit-limit gate of implement)",
    );
  });

  it("again twice: the limit is unchanged, so the gate opens again", async () => {
    const { outcome, events } = await run(GATE, [
      { gate: "visit-limit", choice: "again" },
      { gate: "visit-limit", choice: "again" },
      { gate: "visit-limit", choice: "stop" },
    ]);
    expect(outcome.status).toBe("failed");
    expect(opened(events)).toHaveLength(3);
    const limits = opened(events).map((e) => e.payload.visitLimit);
    expect(limits.map((l) => l?.visit)).toEqual([3, 4, 5]);
    // Every opening keeps the same limit and offers the same three answers.
    expect(limits.map((l) => l?.maxVisits)).toEqual([2, 2, 2]);
    expect(opened(events).map((e) => e.payload.answers)).toEqual([
      ["accept", "again", "stop"],
      ["accept", "again", "stop"],
      ["accept", "again", "stop"],
    ]);
  });

  it("stop: the task fails with today's reason and the gate", async () => {
    const { outcome } = await run(GATE, [
      { gate: "visit-limit", choice: "stop" },
    ]);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toBe(
      "stage implement would be entered a 3rd time (maxVisits 2) after the visit-limit gate",
    );
  });

  it("stop: `ofs retry` asks again, and the gate opens again", async () => {
    const { store, executor, taskId, outcome } = await run(GATE, [
      { gate: "visit-limit", choice: "stop" },
    ]);
    expect(outcome.status).toBe("failed");
    retryTask(store, taskId, { by: "owner", channel: "cli" });
    const again = await executor.run(taskId);
    expect(again.status).toBe("waiting_gate");
    expect(again.openGates[0]?.gate).toBe("visit-limit");
    // The limit was not spent on the retry: the same visit is still the one in question.
    const payload = opened(store.events(taskId)).at(-1)?.payload;
    expect(payload?.visitLimit?.visit).toBe(3);
  });

  it("is answerable by a delegate the machine's rules cover", async () => {
    const { outcome, events } = await run(GATE, [
      { gate: "visit-limit", choice: "accept", delegate: "nightly" },
    ]);
    expect(outcome.status).toBe("completed");
    const answered = events.find((e) => e.type === "gate.answered");
    expect(answered?.payload).toMatchObject({
      gate: "visit-limit",
      choice: "accept",
      by: "delegate",
      delegate: "nightly",
    });
  });

  it("refuses an answer the gate does not declare", async () => {
    const { store, outcome } = await run(GATE);
    const gate = outcome.openGates[0];
    if (!gate) throw new Error("no open gate");
    expect(() =>
      answerGate(store, gate.id, { choice: "ship" }, "human"),
    ).toThrow(/accepts only: accept, again, stop/);
  });
});

describe("the edge that ran into the limit", () => {
  const cases: [Route, JsonObject][] = [
    ["code", { how: "code" }],
    [
      "condition",
      {
        how: "output",
        choice: 1,
        condition: { output: "verdict", of: "review", value: "changes" },
      },
    ],
    ["model", { how: "model", choice: 1, reason: "scripted" }],
  ];

  for (const [route, choice] of cases) {
    it(`is kept as it was chosen: ${route}`, async () => {
      const { events, agent } = await run(GATE, [], route);
      const payload = opened(events)[0]?.payload;
      if (payload === undefined) throw new Error("no gate");
      expect(payload.visitLimit?.choice).toEqual(choice);
      if (route !== "model")
        expect(agent.calls.filter((c) => c.kind === "edge")).toEqual([]);
    });

    it(`is taken after accept, whatever chose it: ${route}`, async () => {
      const { outcome } = await run(
        GATE,
        [{ gate: "visit-limit", choice: "accept" }],
        route,
      );
      expect(outcome.status).toBe("completed");
    });
  }

  it("is kept as it was chosen: a condition on a gate's answer", async () => {
    const back: ScriptedAnswer = { gate: "signoff", choice: "back" };
    const { events, agent } = await run(GATE, [back, back], "gate", true);
    const payload = opened(events).at(-1)?.payload;
    if (payload === undefined) throw new Error("no gate");
    expect(payload.gate).toBe("visit-limit");
    expect(payload.visitLimit?.choice).toEqual({
      how: "output",
      choice: 1,
      condition: { gate: "signoff", of: "review", value: "back" },
    });
    expect(payload.prompt).toContain(
      'by the runtime: the answer to gate review/signoff is "back"',
    );
    expect(agent.calls.filter((c) => c.kind === "edge")).toEqual([]);
  });
});

describe("the rest of the record", () => {
  it("rebuilds from the log and verifies clean", async () => {
    const { store, taskId, events } = await run(GATE, [
      { gate: "visit-limit", choice: "again" },
      { gate: "visit-limit", choice: "accept" },
    ]);
    const report = verifyTaskState(store, taskId);
    expect(report.differences).toEqual([]);
    const state = rebuildTaskState(events);
    expect(state.gates.map((g) => [g.gate, g.mode, g.choice])).toEqual([
      ["visit-limit", "limit", "again"],
      ["visit-limit", "limit", "accept"],
    ]);
  });

  it("answering it is no gate answer of the stage: no kickback, no afterGates", async () => {
    const { events } = await run(GATE, [
      { gate: "visit-limit", choice: "again" },
      { gate: "visit-limit", choice: "accept" },
    ]);
    // No gate of the factory was answered in any visit, so no edge is a kickback.
    expect(edges(events).filter((e) => e.payload.kickback)).toEqual([]);
    expect(edges(events).filter((e) => e.payload.afterGates)).toEqual([]);
    // No gate of the factory was evaluated either: the runtime opened its own.
    expect(events.some((e) => e.type === "gate.evaluated")).toBe(false);
  });

  it("counts a kickback exactly as it would without the gate", async () => {
    const { events } = await run(
      GATE,
      [
        { gate: "signoff", choice: "back" },
        { gate: "signoff", choice: "back" },
        { gate: "visit-limit", choice: "again" },
        { gate: "signoff", choice: "back" },
        { gate: "visit-limit", choice: "stop" },
      ],
      "model",
      true,
    );
    const back = edges(events).filter(
      (e) => e.payload.from === "review" && e.payload.to === "implement",
    );
    // Each edge back follows the person's answer at `signoff`, the one before the visit limit
    // and the one held at it: the kickback is that answer's, not the limit gate's.
    expect(back.map((e) => [e.payload.kickback, e.payload.afterGates])).toEqual(
      [
        [true, ["review/signoff"]],
        [true, ["review/signoff"]],
      ],
    );
  });
});
