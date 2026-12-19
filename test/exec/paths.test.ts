import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { FakeAgent, reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { answerGate, GateAnswerError } from "../../src/exec/gates.js";
import { renderTrace } from "../../src/exec/log.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store, type TaskStatus } from "../../src/exec/store.js";
import { drive, useTempHome, type ScriptedAnswer } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();

function setup(overrides: FakeRule[] = []) {
  const factory = sampleFactory(ctx.home);
  const store = Store.open(factory);
  const agent = new FakeAgent(sampleScript(overrides), {
    sessions: store.sessions,
  });
  const executor = new Executor({ factory, store, driver: agent });
  return { factory, store, agent, executor };
}

/** The payload fields `sequence` shows, by event type. */
const SEQUENCE_KEYS = new Map<string, readonly string[]>([
  ["edge.chosen", ["from", "to", "how", "choice", "kickback"]],
  ["edge.rejected", ["from", "attempt"]],
  ["stage.started", ["visit", "mode"]],
  ["visit.counted", ["visit"]],
  ["turn.started", ["kind", "attempt"]],
  ["turn.completed", ["kind", "attempt", "gate", "afterGate"]],
  ["output.rejected", ["attempt"]],
  ["output.accepted", ["attempt"]],
  ["check.ran", ["name", "passed", "exitCode"]],
  ["gate.evaluated", ["gate", "how", "open"]],
  ["gate.opened", ["gate", "mode"]],
  ["gate.answered", ["gate", "choice", "text", "by", "channel"]],
  ["gate.resumed", ["gate", "mode"]],
  ["step.committed", ["step", "status"]],
  ["scope.entered", ["scope"]],
  ["scope.left", ["scope", "endedAt"]],
  ["task.failed", ["reason"]],
]);

/** The event sequence with the key fields of each payload; no ids, times or sequence numbers. */
function sequence(events: OfsEvent[]): string[] {
  return events.map((e) => {
    const p = new Map<string, unknown>(Object.entries(e.payload));
    const fields = (SEQUENCE_KEYS.get(e.type) ?? [])
      .filter((k) => p.get(k) !== undefined)
      .map(
        (k) =>
          `${k}=${typeof p.get(k) === "string" ? p.get(k) : JSON.stringify(p.get(k))}`,
      );
    return [e.type, e.stage ? `[${e.stage}]` : "", ...fields]
      .filter(Boolean)
      .join(" ");
  });
}

interface PathCase {
  name: string;
  request: string;
  overrides?: FakeRule[];
  answers?: ScriptedAnswer[];
  entryStage?: string;
  status: TaskStatus;
  failure?: RegExp;
  /** How many turns one stage got in its only visit: `maxAttempts` counts re-asks (decision 16). */
  attempts?: { stage: string; turns: number };
}

const draft = reply.done(
  { summary: "Draft." },
  { files: { "change.txt": "draft\n" } },
);
const changes = reply.done({
  verdict: "changes requested: name the flag --silent",
});

/** Every path through the sample blueprint that the eval asks for, and a few more. */
const PATHS: PathCase[] = [
  {
    name: "question: conditional start picks answer",
    request: "Does the tool support a quiet mode?",
    overrides: [{ kind: "edge", start: true, reply: reply.edge(2) }],
    status: "completed",
  },
  {
    name: "happy path: change, review approved, shipped",
    request: "Add a --quiet flag.",
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "conditional gate opens on a risky plan",
    request: "Rewrite the config loader.",
    overrides: [
      {
        kind: "stage",
        stage: "assess",
        reply: reply.done({ plan: "Replace the loader.", risk: "high" }),
      },
      { kind: "gate", gate: "risky", reply: reply.gate(true, "risk is high") },
    ],
    answers: [
      {
        gate: "risky",
        text: "Go ahead, but keep the old loader behind a flag.",
      },
      { gate: "go_live", choice: "ship" },
    ],
    status: "completed",
  },
  {
    name: "gate decision answered badly, then validly",
    request: "Add a --quiet flag.",
    overrides: [
      {
        kind: "gate",
        gate: "risky",
        attempt: 1,
        reply: reply.raw("I think it is fine."),
      },
    ],
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "check fails, then passes",
    request: "Add a --quiet flag.",
    overrides: [
      { kind: "stage", stage: "implement", attempt: 1, reply: draft },
    ],
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "invalid output, then valid",
    request: "Add a --quiet flag.",
    overrides: [
      {
        kind: "stage",
        stage: "assess",
        attempt: 1,
        reply: reply.done({ plan: "Add it.", risk: "medium" }),
      },
    ],
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "schema checked before checks: invalid implement output runs no check",
    request: "Add a --quiet flag.",
    overrides: [
      {
        kind: "stage",
        stage: "implement",
        attempt: 1,
        reply: reply.done(
          { summary: "" },
          { files: { "change.txt": "ready\n" } },
        ),
      },
    ],
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "missing result block, then valid",
    request: "Add a --quiet flag.",
    overrides: [
      {
        kind: "stage",
        stage: "assess",
        attempt: 1,
        reply: reply.raw("The plan is done and the tests pass."),
      },
    ],
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "attempts exhausted: checks keep failing",
    request: "Add a --quiet flag.",
    overrides: [
      {
        kind: "stage",
        stage: "implement",
        reply: { ...draft, text: "All tests pass." },
      },
    ],
    status: "failed",
    failure:
      /stage implement gave up after 3 attempts \(x-ofs\.maxAttempts 2 counts re-asks, so 3 attempts at most\): check content failed/,
    // The limit is on re-asks: the stage ran 3 turns, which is exactly what maxAttempts 2 allows.
    attempts: { stage: "implement", turns: 3 },
  },
  {
    name: "review loop: changes requested once, then approved",
    request: "Add a --quiet flag.",
    overrides: [
      { kind: "stage", stage: "review", visit: 1, reply: changes },
      {
        kind: "edge",
        stage: "review",
        reply: (t) => reply.edge(t.prompt.includes('"approved"') ? 2 : 1),
      },
    ],
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "visit limit: review never approves",
    request: "Add a --quiet flag.",
    overrides: [
      { kind: "stage", stage: "review", reply: changes },
      { kind: "edge", stage: "review", reply: reply.edge(1) },
    ],
    status: "failed",
    failure: /stage review would be entered a 4th time \(maxVisits 3\)/,
  },
  {
    name: "edge answer outside the list: re-asked, then accepted",
    request: "Add a --quiet flag.",
    overrides: [
      { kind: "edge", stage: "review", attempt: 1, reply: reply.edge(3) },
    ],
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "edge answer outside the list every time: failed",
    request: "Add a --quiet flag.",
    overrides: [{ kind: "edge", stage: "review", reply: reply.edge(7) }],
    status: "failed",
    failure:
      /no valid transition chosen after review in scope build \(asked 4 times\)/,
  },
  {
    name: "stage asks for a gate mid-work and continues with the answer",
    request: "Add a quiet flag.",
    overrides: [
      {
        kind: "stage",
        stage: "implement",
        attempt: 1,
        reply: (t) =>
          t.meta.gate === "clarify"
            ? reply.done(
                { summary: "Added --silent." },
                { files: { "change.txt": "ready\n" } },
              )
            : reply.needsGate(
                "clarify",
                "Should the flag be --quiet or --silent?",
              ),
      },
    ],
    answers: [
      { gate: "clarify", text: "Use --silent, keep -q as a short alias." },
      { gate: "go_live", choice: "ship" },
    ],
    status: "completed",
  },
  {
    name: "stage asks for an undeclared gate: rejected, then done",
    request: "Add a --quiet flag.",
    overrides: [
      {
        kind: "stage",
        stage: "implement",
        attempt: 1,
        reply: reply.needsGate("budget", "May I spend more?"),
      },
    ],
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
  {
    name: "openIf gate opens when the hold flag exists",
    request: "Add a --quiet flag.",
    overrides: [
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done(
          { summary: "Added, but hold it." },
          {
            files: { "change.txt": "ready\n", "hold.flag": "wait for docs\n" },
          },
        ),
      },
    ],
    answers: [
      { gate: "hold", text: "Docs are merged, go on." },
      { gate: "go_live", choice: "ship" },
    ],
    status: "completed",
  },
  {
    name: "kickback: go_live answered rework sends the work back to assess",
    request: "Add a --quiet flag.",
    answers: [
      {
        gate: "go_live",
        choice: "rework",
        text: "Also cover the config file option.",
      },
      { gate: "go_live", choice: "ship" },
    ],
    status: "completed",
  },
  {
    name: "entry stage inside the nested scope",
    request: "Review the pending change.",
    entryStage: "review",
    answers: [{ gate: "go_live", choice: "ship" }],
    status: "completed",
  },
];

describe("every path through the sample blueprint", () => {
  for (const path of PATHS) {
    it(path.name, async () => {
      const { store, executor } = setup(path.overrides);
      const options = path.entryStage ? { entryStage: path.entryStage } : {};
      const task = executor.createTask(path.request, options);
      const { outcome } = await drive(executor, task.id, path.answers ?? []);
      expect(outcome.status).toBe(path.status);
      if (path.failure) expect(outcome.failureReason).toMatch(path.failure);
      const events = store.events(task.id);
      if (path.attempts) {
        const turns = events.filter(
          (e) =>
            e.type === "turn.completed" &&
            e.stage === path.attempts?.stage &&
            e.payload.kind === "stage",
        );
        expect(turns.length, `turns of stage ${path.attempts.stage}`).toBe(
          path.attempts.turns,
        );
      }
      expect(sequence(events)).toMatchSnapshot("events");
      expect(renderTrace(events)).toMatchSnapshot("trace");
      expect(rebuildTaskState(events)).toEqual(store.taskState(task.id));
      // Outputs are validated before any check runs: no check for an attempt whose output was rejected
      // by the protocol or the schema.
      for (const rejected of events.filter(
        (e) =>
          e.type === "output.rejected" &&
          !String(e.payload.reason).startsWith("check"),
      )) {
        if (rejected.type !== "output.rejected") continue;
        const checks = events.filter(
          (e) =>
            e.type === "check.ran" &&
            e.stage === rejected.stage &&
            e.payload.visit === rejected.payload.visit &&
            e.payload.attempt === rejected.payload.attempt,
        );
        expect(checks).toEqual([]);
      }
      store.close();
    });
  }
});

describe("human answers", () => {
  it("rejects a gate answer outside x-ofs.answers, then accepts a valid one", async () => {
    const { store, executor } = setup();
    const task = executor.createTask("Add a --quiet flag.");
    const first = await executor.run(task.id);
    expect(first.status).toBe("waiting_gate");
    const gate = first.openGates[0];
    expect(gate?.gate).toBe("go_live");
    const id = gate?.id ?? "";
    expect(() =>
      answerGate(store, id, { choice: "maybe" }, "reviewer"),
    ).toThrow(GateAnswerError);
    expect(() =>
      answerGate(store, id, { text: "looks fine" }, "reviewer"),
    ).toThrow(/accepts only: ship, rework/);
    expect(store.getGate(id)?.status).toBe("open");
    const refused = store
      .events(task.id)
      .filter((e) => e.type === "gate.answer_rejected");
    expect(refused.map((e) => e.payload)).toEqual([
      {
        gateId: id,
        gate: "go_live",
        choice: "maybe",
        by: "reviewer",
        channel: "api",
        reason: "invalid-choice",
      },
      {
        gateId: id,
        gate: "go_live",
        text: "looks fine",
        by: "reviewer",
        channel: "api",
        reason: "invalid-choice",
      },
    ]);
    answerGate(store, id, { choice: "ship", channel: "cli" }, "reviewer");
    expect((await executor.run(task.id)).status).toBe("completed");
    expect(renderTrace(store.events(task.id))).toMatchSnapshot();
    store.close();
  });

  it("rejects answering a gate twice", async () => {
    const { store, executor } = setup();
    const task = executor.createTask("Add a --quiet flag.");
    const { openGates } = await executor.run(task.id);
    const id = openGates[0]?.id ?? "";
    answerGate(store, id, { choice: "ship" }, "first");
    let error: unknown;
    try {
      answerGate(store, id, { choice: "rework" }, "second");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(GateAnswerError);
    if (!(error instanceof GateAnswerError)) throw error;
    expect(error.code).toBe("already-answered");
    expect(store.getGate(id)).toMatchObject({
      choice: "ship",
      answeredBy: "first",
    });
    expect(
      store.events(task.id).filter((e) => e.type === "gate.answered"),
    ).toHaveLength(1);
    expect(store.events(task.id).at(-1)).toMatchObject({
      type: "gate.answer_rejected",
      payload: { choice: "rework", by: "second", reason: "already-answered" },
    });
    store.close();
  });

  it("does nothing while a gate is open", async () => {
    const { store, agent, executor } = setup();
    const task = executor.createTask("Add a --quiet flag.");
    await executor.run(task.id);
    const calls = agent.calls.length;
    const events = store.events(task.id).length;
    const again = await executor.run(task.id);
    expect(again.status).toBe("waiting_gate");
    expect(agent.calls.length).toBe(calls);
    expect(store.events(task.id).length).toBe(events);
    store.close();
  });

  it("records the exact words, the person and the channel of an answer", async () => {
    const { store, executor } = setup();
    const task = executor.createTask("Add a --quiet flag.");
    const { openGates } = await executor.run(task.id);
    const words = "  Ship it.\nBut tell support first.  ";
    answerGate(
      store,
      openGates[0]?.id ?? "",
      { choice: "ship", text: words, channel: "cli" },
      "release-manager",
    );
    const answered = store
      .events(task.id)
      .find((e) => e.type === "gate.answered");
    expect(answered?.payload).toMatchObject({
      choice: "ship",
      text: words,
      by: "release-manager",
      channel: "cli",
    });
    store.close();
  });
});
