/**
 * Edges the runtime follows from a stage's outputs (`x-ofs.when`, docs/execution.md): the first
 * condition that holds, the edge without one, and a list where none holds. No foreman turn is
 * made for such a list.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { drive, makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** An edge of the `decide` stage, with its condition. */
interface EdgeCase {
  to: string;
  when?: string;
  x?: JsonObject;
}

/**
 * `decide` (whose outputs the test sets), then the edges under test to `ship`, `fix` or `end`.
 * The foreman would be asked for any edge list the runtime cannot follow itself; the script has
 * no edge reply, so such a turn fails the test loudly.
 */
function factory(home: string, outputs: JsonObject, edges: EdgeCase[]) {
  return makeFactory({
    name: "edges-by-output",
    root: `${home}/checkouts/edges-by-output`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "decide",
      stages: {
        decide: {
          worker: "foreman",
          prompt: `Answer with ${JSON.stringify(outputs)}.`,
          to: edges,
        },
        ship: { worker: "foreman", prompt: "Ship it.", to: "end" },
        fix: { worker: "foreman", prompt: "Fix it.", to: "end" },
      },
    },
  });
}

interface Run {
  status: string;
  failureReason: string | undefined;
  /** Stages entered after `decide`. */
  visited: string[];
  events: OfsEvent[];
}

async function run(outputs: JsonObject, edges: EdgeCase[]): Promise<Run> {
  const effective = factory(ctx.home, outputs, edges);
  const store = Store.open(effective);
  const executor = new Executor({
    factory: effective,
    store,
    driver: new FakeAgent(
      scriptTable([
        { kind: "stage", stage: "decide", reply: reply.done(outputs) },
        { kind: "stage", stage: "ship", reply: reply.done({ shipped: true }) },
        { kind: "stage", stage: "fix", reply: reply.done({ fixed: true }) },
      ]),
      { sessions: store.sessions },
    ),
  });
  const task = executor.createTask("Decide and go on.");
  const { outcome } = await drive(executor, task.id, []);
  const events = store.events(task.id);
  const result: Run = {
    status: outcome.status,
    failureReason: outcome.failureReason,
    visited: events
      .filter((e) => e.type === "stage.started")
      .map((e) => e.stage ?? "?"),
    events,
  };
  store.close();
  return result;
}

/** The `edge.chosen` event that left `decide`. */
function chosen(events: readonly OfsEvent[]) {
  const event = events.find(
    (e) => e.type === "edge.chosen" && e.payload.from === "decide",
  );
  if (event?.type !== "edge.chosen") throw new Error("no edge left decide");
  return event.payload;
}

describe("an edge list decided by a stage's output", () => {
  it("takes the first edge whose equals holds, with no foreman turn", async () => {
    const result = await run({ verdict: "approved" }, [
      {
        to: "ship",
        when: "The review approved the change.",
        x: { when: { output: "verdict", equals: "approved" } },
      },
      {
        to: "fix",
        when: "The review asked for changes.",
        x: { when: { output: "verdict", equals: "changes" } },
      },
    ]);
    expect(result.failureReason).toBeUndefined();
    expect(result.visited).toEqual(["decide", "ship"]);
    const edge = chosen(result.events);
    expect(edge.how).toBe("output");
    expect(edge.choice).toBe(1);
    expect(edge.condition).toEqual({
      output: "verdict",
      of: "decide",
      value: "approved",
    });
    // No turn was asked to choose it.
    expect(
      result.events.some(
        (e) => e.type === "turn.completed" && e.payload.kind === "edge",
      ),
    ).toBe(false);
  });

  it("takes an edge whose value is in its list", async () => {
    const result = await run({ status: 404 }, [
      {
        to: "ship",
        when: "The service answered.",
        x: { when: { output: "status", in: [200, 201] } },
      },
      {
        to: "fix",
        when: "The service refused.",
        x: { when: { output: "status", in: [404, 500] } },
      },
    ]);
    expect(result.visited).toEqual(["decide", "fix"]);
    expect(chosen(result.events).choice).toBe(2);
  });

  it("compares strictly: a number is not the string of it", async () => {
    const result = await run({ status: 404 }, [
      {
        to: "ship",
        when: "The service answered 404 as text.",
        x: { when: { output: "status", equals: "404" } },
      },
      {
        to: "fix",
        when: "The service answered 404.",
        x: { when: { output: "status", equals: 404 } },
      },
    ]);
    expect(result.visited).toEqual(["decide", "fix"]);
  });

  // A factory.yaml cannot write an edge without a `when` sentence (the OFS schema requires one
  // on every edge of a list), so this graph is built in code; the rule is the runtime's.
  it("takes the edge without a condition when none held", async () => {
    const result = await run({ verdict: "unclear" }, [
      {
        to: "ship",
        when: "The review approved the change.",
        x: { when: { output: "verdict", equals: "approved" } },
      },
      { to: "fix" },
    ]);
    expect(result.visited).toEqual(["decide", "fix"]);
    const edge = chosen(result.events);
    expect(edge.how).toBe("output");
    expect(edge.condition).toBeUndefined();
    expect(edge.reason).toContain("no condition held");
  });

  it("fails the task when nothing matches, saying what each condition wanted", async () => {
    const result = await run({ verdict: "unclear" }, [
      {
        to: "ship",
        when: "The review approved the change.",
        x: { when: { output: "verdict", equals: "approved" } },
      },
      {
        to: "fix",
        when: "The review asked for changes.",
        x: { when: { output: "verdict", in: ["changes"] } },
      },
    ]);
    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain('decide.verdict equals "approved"');
    expect(result.failureReason).toContain('decide.verdict in ["changes"]');
    expect(result.failureReason).toContain('saw "unclear"');
  });

  it("follows a list of one conditional edge, and fails when it does not hold", async () => {
    const taken = await run({ verdict: "approved" }, [
      {
        to: "ship",
        when: "The review approved the change.",
        x: { when: { output: "verdict", equals: "approved" } },
      },
    ]);
    expect(taken.visited).toEqual(["decide", "ship"]);
    const missed = await run({ verdict: "unclear" }, [
      {
        to: "ship",
        when: "The review approved the change.",
        x: { when: { output: "verdict", equals: "approved" } },
      },
    ]);
    expect(missed.status).toBe("failed");
  });
});

describe("what an edge decided by output records", () => {
  it("reads another stage's outputs when the condition names one", async () => {
    const effective = makeFactory({
      name: "edges-of-another",
      root: `${ctx.home}/checkouts/edges-of-another`,
      workers: { foreman: { role: "foreman" } },
      blueprint: {
        worker: "foreman",
        start: "plan",
        stages: {
          plan: { worker: "foreman", prompt: "Plan it.", to: "decide" },
          decide: {
            worker: "foreman",
            prompt: "Decide.",
            to: [
              {
                to: "ship",
                when: "The plan asked for a release.",
                x: {
                  when: { output: "kind", of: "plan", equals: "release" },
                },
              },
              {
                to: "fix",
                when: "The plan asked for something else.",
                x: { when: { output: "kind", of: "plan", equals: "fix" } },
              },
            ],
          },
          ship: { worker: "foreman", prompt: "Ship it.", to: "end" },
          fix: { worker: "foreman", prompt: "Fix it.", to: "end" },
        },
      },
    });
    const store = Store.open(effective);
    const executor = new Executor({
      factory: effective,
      store,
      driver: new FakeAgent(
        scriptTable([
          {
            kind: "stage",
            stage: "plan",
            reply: reply.done({ kind: "release" }),
          },
          {
            kind: "stage",
            stage: "decide",
            reply: reply.done({ kind: "none" }),
          },
          { kind: "stage", stage: "ship", reply: reply.done({ ok: true }) },
          { kind: "stage", stage: "fix", reply: reply.done({ ok: true }) },
        ]),
        { sessions: store.sessions },
      ),
    });
    const task = executor.createTask("Decide from the plan.");
    const { outcome } = await drive(executor, task.id, []);
    expect(outcome.failureReason).toBeUndefined();
    const events = store.events(task.id);
    expect(
      events.filter((e) => e.type === "stage.started").map((e) => e.stage),
    ).toEqual(["plan", "decide", "ship"]);
    const edge = events.find(
      (e) => e.type === "edge.chosen" && e.payload.from === "decide",
    );
    expect(edge?.type === "edge.chosen" && edge.payload.condition?.of).toBe(
      "plan",
    );
    store.close();
  });

  it("logs a value longer than 200 characters by digest and length", async () => {
    const long = "x".repeat(400);
    const result = await run({ note: long }, [
      {
        to: "ship",
        when: "The note is the long one.",
        x: { when: { output: "note", equals: long } },
      },
      {
        to: "fix",
        when: "The note is short.",
        x: { when: { output: "note", equals: "short" } },
      },
    ]);
    const condition = chosen(result.events).condition;
    expect(condition?.value).toBeUndefined();
    expect(condition?.length).toBe(402);
    expect(condition?.digest).toMatch(/^[0-9a-f]{64}$/);
  });
});
