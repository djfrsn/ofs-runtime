// @module-tag protection
/**
 * Edges the runtime follows from the answer a person gave at a gate (`x-ofs.when: { gate }`,
 * docs/execution.md): the answer decides the edge in code, with no turn of the scope worker, and
 * the value comes from the task's log and from nothing else (decision 254).
 */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { SimulatedCrash } from "../../src/exec/errors.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { answerGate } from "../../src/exec/gates.js";
import { Store } from "../../src/exec/store.js";
import type { EffectiveFactory, JsonObject } from "../../src/model/types.js";
import {
  drive,
  makeFactory,
  useTempHome,
  type EdgeEntry,
  type ScriptedAnswer,
} from "./helpers.js";

const ctx = useTempHome();

interface Options {
  /** The gate's `x-ofs.openIf` command; without it the gate always opens. */
  openIf?: string;
  /** The gate's `x-ofs.cancel`. */
  cancel?: string[];
  /** Give the second edge a condition on the answer `ship` instead of leaving it without one. */
  bothConditional?: boolean;
  /** Give the second edge a condition on the stage's output instead: one list, both forms. */
  mixed?: boolean;
  /** `x-ofs.maxVisits` of the `implement` stage. */
  maxVisits?: number;
}

/** The last edge of `ship`, to `end`, as the options ask for it. */
function lastEdge(options: Options): EdgeEntry {
  if (options.bothConditional) {
    return {
      to: "end",
      when: "The ship gate was answered 'ship'.",
      x: { when: { gate: "ship", equals: "ship" } },
    };
  }
  if (options.mixed) {
    return {
      to: "end",
      when: "The stage reported that it is ready.",
      x: { when: { output: "note", equals: "Ready." } },
    };
  }
  return {
    to: "end",
    when: "The ship gate was answered 'ship', or it did not open.",
  };
}

/**
 * `implement` -> `ship`, whose gate `ship` is answered `ship` or `rework`, and whose edges are
 * decided by that answer: `rework` sends the work back, the other edge is taken otherwise.
 */
function factory(name: string, options: Options = {}): EffectiveFactory {
  const gateX: JsonObject = { answers: ["ship", "rework"] };
  if (options.openIf !== undefined) gateX["openIf"] = { run: options.openIf };
  if (options.cancel !== undefined) gateX["cancel"] = options.cancel;
  const last = lastEdge(options);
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
          x:
            options.maxVisits === undefined
              ? {}
              : { maxVisits: options.maxVisits },
        },
        ship: {
          worker: "foreman",
          prompt: "Report what changed.",
          outputs: "A note for the person who decides.",
          gates: {
            ship: {
              prompt: "Answer 'ship' to accept the change, or 'rework'.",
              outputs: "'ship', or 'rework' with notes.",
              x: gateX,
            },
          },
          to: [
            {
              to: "implement",
              when: "The ship gate was answered 'rework'.",
              x: { when: { gate: "ship", equals: "rework" } },
            },
            last,
          ],
        },
      },
    },
  });
}

/**
 * The scripted agent. The `edge` rule would pick the second edge whatever the answer was: if the
 * runtime ever asked for an edge turn, the task would end instead of going back to `implement`,
 * and the tests that count the turns would see it.
 */
function script() {
  return scriptTable([
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done({ summary: "Changed it." }),
    },
    { kind: "stage", stage: "ship", reply: reply.done({ note: "Ready." }) },
    { kind: "edge", reply: reply.edge(2, "the review verdict was approved") },
  ]);
}

interface Run {
  status: string;
  failureReason: string | undefined;
  /** Stages entered, in order. */
  visited: string[];
  /** Turn kinds the agent was asked for, in order. */
  kinds: string[];
  events: OfsEvent[];
  /** `edge.chosen` payloads that left `ship`, in order. */
  edges: Array<Extract<OfsEvent, { type: "edge.chosen" }>["payload"]>;
}

function report(
  events: OfsEvent[],
  kinds: string[],
  outcome: {
    status: string;
    failureReason?: string;
  },
): Run {
  return {
    status: outcome.status,
    failureReason: outcome.failureReason,
    visited: events
      .filter((e) => e.type === "stage.started")
      .map((e) => e.stage ?? "?"),
    kinds,
    events,
    edges: events
      .filter((e) => e.type === "edge.chosen" && e.payload.from === "ship")
      .map((e) => (e.type === "edge.chosen" ? e.payload : undefined))
      .filter((p) => p !== undefined),
  };
}

/** Runs a task of `effective` to its end, answering each gate that opens in turn. */
async function run(
  effective: EffectiveFactory,
  answers: ScriptedAnswer[],
): Promise<Run> {
  const store = Store.open(effective);
  const agent = new FakeAgent(script(), { sessions: store.sessions });
  const executor = new Executor({ factory: effective, store, driver: agent });
  const task = executor.createTask("Add the gift message.");
  const { outcome } = await drive(executor, task.id, answers);
  const result = report(
    store.events(task.id),
    agent.calls.map((c) => c.kind),
    outcome,
  );
  store.close();
  return result;
}

describe("an edge decided by a gate's answer", () => {
  it("follows the answer, with no turn of the scope worker", async () => {
    const result = await run(factory("gate-edge-follows"), [
      { gate: "ship", choice: "rework", text: "Say what changed." },
      { gate: "ship", choice: "ship" },
    ]);
    expect(result.failureReason).toBeUndefined();
    expect(result.status).toBe("completed");
    expect(result.visited).toEqual(["implement", "ship", "implement", "ship"]);
    // The scope worker was never asked for an edge, although its script would have answered.
    expect(result.kinds).toEqual(["stage", "stage", "stage", "stage"]);
    const first = result.edges[0];
    expect(first?.how).toBe("output");
    expect(first?.to).toBe("implement");
    expect(first?.choice).toBe(1);
    expect(first?.condition).toEqual({
      gate: "ship",
      of: "ship",
      value: "rework",
    });
  });

  it("takes the last answer when the stage is visited twice", async () => {
    const result = await run(
      factory("gate-edge-twice", { bothConditional: true }),
      [
        { gate: "ship", choice: "rework" },
        { gate: "ship", choice: "ship" },
      ],
    );
    expect(result.status).toBe("completed");
    expect(result.edges.map((e) => e.to)).toEqual(["implement", "end"]);
    expect(result.edges.map((e) => e.condition?.value)).toEqual([
      "rework",
      "ship",
    ]);
    expect(result.kinds).toEqual(["stage", "stage", "stage", "stage"]);
  });

  it("follows one list of a gate condition and an output condition, first that holds", async () => {
    const result = await run(factory("gate-edge-mixed", { mixed: true }), [
      { gate: "ship", choice: "rework" },
      { gate: "ship", choice: "ship" },
    ]);
    expect(result.status).toBe("completed");
    expect(result.edges.map((e) => e.to)).toEqual(["implement", "end"]);
    // The gate condition held first in the first visit; in the second the output's did.
    expect(result.edges[0]?.condition).toEqual({
      gate: "ship",
      of: "ship",
      value: "rework",
    });
    expect(result.edges[1]?.condition).toEqual({
      output: "note",
      of: "ship",
      value: "Ready.",
    });
    expect(result.kinds.includes("edge")).toBe(false);
  });

  it("marks the edge a kickback, as it does when the scope worker chooses", async () => {
    const result = await run(factory("gate-edge-kickback"), [
      { gate: "ship", choice: "rework" },
      { gate: "ship", choice: "ship" },
    ]);
    expect(result.edges[0]?.kickback).toBe(true);
    expect(result.edges[0]?.afterGates).toEqual(["ship/ship"]);
    // The edge that ends the task leaves the same gate but goes nowhere already visited.
    expect(result.edges[1]?.kickback).toBe(false);
  });

  it("reads a delegate's answer like a person's, kickback included (334)", async () => {
    const result = await run(factory("gate-edge-delegate"), [
      { gate: "ship", choice: "rework", delegate: "foreman-bot" },
      { gate: "ship", choice: "ship", delegate: "foreman-bot" },
    ]);
    expect(result.status, result.failureReason).toBe("completed");
    // The condition held on the delegate's choice, with no turn of the scope worker.
    expect(result.edges[0]?.to).toBe("implement");
    expect(result.edges[0]?.condition).toEqual({
      gate: "ship",
      of: "ship",
      value: "rework",
    });
    expect(result.kinds.includes("edge")).toBe(false);
    // The same decision a person makes: the edge back to a visited stage is a kickback.
    expect(result.edges[0]?.kickback).toBe(true);
    expect(result.edges[0]?.afterGates).toEqual(["ship/ship"]);
    expect(result.edges[1]?.kickback).toBe(false);
    // The record says who answered, and the stage was told the same.
    const answered = result.events.filter((e) => e.type === "gate.answered");
    expect(
      answered.map((e) =>
        e.type === "gate.answered"
          ? { by: e.payload.by, delegate: e.payload.delegate }
          : undefined,
      ),
    ).toEqual([
      { by: "delegate", delegate: "foreman-bot" },
      { by: "delegate", delegate: "foreman-bot" },
    ]);
  });

  it("fails the task at the visit limit, as it does when the scope worker chooses", async () => {
    const result = await run(factory("gate-edge-visits", { maxVisits: 2 }), [
      { gate: "ship", choice: "rework" },
      { gate: "ship", choice: "rework" },
    ]);
    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain("implement");
    expect(result.visited).toEqual(["implement", "ship", "implement", "ship"]);
  });

  it("takes the edge without a condition when the gate did not open", async () => {
    const result = await run(
      factory("gate-edge-closed", { openIf: "exit 1" }),
      [],
    );
    expect(result.status).toBe("completed");
    expect(result.visited).toEqual(["implement", "ship"]);
    expect(result.events.some((e) => e.type === "gate.answered")).toBe(false);
    expect(result.edges[0]?.to).toBe("end");
    expect(result.edges[0]?.condition).toBeUndefined();
    expect(result.edges[0]?.reason).toContain("no condition held");
  });

  it("follows no edge after an answer in x-ofs.cancel, and cancels the task", async () => {
    const result = await run(
      factory("gate-edge-cancel", { cancel: ["rework"] }),
      [{ gate: "ship", choice: "rework", text: "Drop it." }],
    );
    expect(result.status).toBe("cancelled");
    expect(result.visited).toEqual(["implement", "ship"]);
    expect(result.edges).toEqual([]);
  });

  it("fails the task when no condition held and no edge carries none", async () => {
    const result = await run(
      factory("gate-edge-nothing", {
        openIf: "exit 1",
        bothConditional: true,
      }),
      [],
    );
    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain("gate ship of ship");
    expect(result.failureReason).toContain("saw none");
  });
});

/** What a run that was killed right after the gate was resumed found when it came back. */
interface Resumed {
  run: Run;
  /** The answer the gate's row held when the run came back. */
  rowChoice: string;
}

/** Rewrites the choice of every gate row of the task, the way a tamperer with the file would. */
function rewriteRows(file: string, taskId: string, choice: string): string {
  const db = new DatabaseSync(file);
  try {
    db.prepare("UPDATE gates SET answer_choice = ? WHERE task_id = ?").run(
      choice,
      taskId,
    );
    const row = db
      .prepare("SELECT answer_choice FROM gates WHERE task_id = ?")
      .get(taskId);
    return String(row?.["answer_choice"] ?? "");
  } finally {
    db.close();
  }
}

/**
 * Runs the task, kills the run at the step that picks the gate's answer up (so the answer is in
 * the log and the edge is not), optionally rewrites the gate's row the way a tamperer would, and
 * lets a fresh executor finish the task.
 */
async function restartAtTheEdge(
  name: string,
  rowChoice?: string,
): Promise<Resumed> {
  const effective = factory(name);
  let offset = 0;
  const open = () => Store.open(effective, { now: () => Date.now() + offset });
  let store = open();
  const file = store.paths.stateDb;
  const kinds: string[] = [];
  const make = (crashing: boolean) => {
    const agent = new FakeAgent(script(), { sessions: store.sessions });
    return new Executor({
      factory: effective,
      store,
      driver: {
        runTurn: async (r) => {
          kinds.push(r.kind);
          return agent.runTurn(r);
        },
        close: () => agent.close(),
      },
      onStep: (info) => {
        if (crashing && info.step === "gate.resumed")
          throw new SimulatedCrash("killed after the gate was resumed");
      },
    });
  };
  const first = make(true);
  const task = first.createTask("Add the gift message.");
  const answers: ScriptedAnswer[] = [
    { gate: "ship", choice: "rework" },
    { gate: "ship", choice: "ship" },
  ];
  let seen = "";
  const { outcome } = await drive(first, task.id, answers, () => {
    store.close(); // the dead process's connection is gone
    offset += 10 * 60_000; // later than the dead runner's lease
    if (rowChoice !== undefined) seen = rewriteRows(file, task.id, rowChoice);
    store = open();
    return make(false);
  });
  const result = {
    run: report(store.events(task.id), kinds, outcome),
    rowChoice: seen,
  };
  store.close();
  return result;
}

describe("the answer the edge reads comes from the log", () => {
  it("picks the edge up after a restart between the answer and the edge", async () => {
    const { run: result } = await restartAtTheEdge("gate-edge-restart");
    expect(result.status).toBe("completed");
    expect(result.visited).toEqual(["implement", "ship", "implement", "ship"]);
    expect(result.edges[0]?.to).toBe("implement");
    expect(result.edges[0]?.condition?.value).toBe("rework");
    expect(result.kinds.includes("edge")).toBe(false);
  });

  it("takes the last answer when a tampered row made the gate open again", async () => {
    const effective = factory("gate-edge-reopened");
    const store = Store.open(effective);
    const agent = new FakeAgent(script(), { sessions: store.sessions });
    const executor = new Executor({ factory: effective, store, driver: agent });
    const task = executor.createTask("Add the gift message.");
    const first = await executor.run(task.id);
    const gate = first.openGates[0];
    expect(gate?.gate).toBe("ship");
    answerGate(
      store,
      gate?.id ?? "",
      { channel: "cli", choice: "rework" },
      "owner",
    );
    // The row now says `ship` and the log says `rework`: the gate opens again (decision 254).
    expect(rewriteRows(store.paths.stateDb, task.id, "ship")).toBe("ship");
    const second = await executor.run(task.id);
    expect(second.status).toBe("waiting_gate");
    expect(store.events(task.id).some((e) => e.type === "gate.reopened")).toBe(
      true,
    );
    answerGate(
      store,
      second.openGates[0]?.id ?? "",
      { channel: "cli", choice: "ship" },
      "owner",
    );
    const outcome = await executor.run(task.id);
    const result = report(
      store.events(task.id),
      agent.calls.map((c) => c.kind),
      outcome,
    );
    store.close();
    // Two answers to the one gate; the last one decided, and no edge turn was asked.
    expect(result.status).toBe("completed");
    expect(result.edges[0]?.to).toBe("end");
    expect(result.edges[0]?.condition).toBeUndefined();
    expect(result.kinds.includes("edge")).toBe(false);
  });

  it("does not follow a gate row changed by hand (decision 254)", async () => {
    const { run: result, rowChoice } = await restartAtTheEdge(
      "gate-edge-tampered",
      "ship",
    );
    // The row said `ship` when the run came back; the log said `rework`, and the log decided.
    expect(rowChoice).toBe("ship");
    expect(result.edges[0]?.to).toBe("implement");
    expect(result.edges[0]?.condition?.value).toBe("rework");
    expect(result.status).toBe("completed");
  });
});
