import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { answerGate } from "../../src/exec/gates.js";
import { Store } from "../../src/exec/store.js";
import { drive, useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();

async function runSample() {
  const factory = sampleFactory(ctx.home);
  const store = Store.open(factory);
  const agent = new FakeAgent(
    sampleScript([
      {
        kind: "stage",
        stage: "review",
        visit: 1,
        reply: reply.done({ verdict: "changes requested: rename it" }),
      },
      {
        kind: "edge",
        stage: "review",
        reply: (t) => reply.edge(t.prompt.includes('"approved"') ? 2 : 1),
      },
      { kind: "stage", stage: "ship", reply: reply.done({ notes: "n" }) },
    ]),
    { sessions: store.sessions },
  );
  const executor = new Executor({ factory, store, driver: agent });
  const task = executor.createTask("Add a --quiet flag to the build command.");
  await drive(executor, task.id, [{ gate: "go_live", choice: "ship" }]);
  return { factory, store, agent, task };
}

describe("turn context", () => {
  it("gives a stage turn the request, inputs, earlier outputs, prompt, outputs and protocol", async () => {
    const { store, agent, task } = await runSample();
    const implement = agent.calls.find(
      (c) =>
        c.kind === "stage" &&
        c.meta.stage === "implement" &&
        c.meta.visit === 1,
    );
    const prompt = implement?.prompt ?? "";
    expect(prompt).toContain("Add a --quiet flag to the build command.");
    expect(prompt).toContain("The plan from assess."); // inputs
    expect(prompt).toContain('"plan": "Add the --quiet flag."'); // output of an earlier stage of an enclosing scope
    expect(prompt).toContain("Make the change described in the plan."); // stage prompt
    expect(prompt).toContain("A summary of the change."); // outputs description
    expect(prompt).toContain("```ofs-result");
    expect(prompt).toContain("`clarify`"); // a gate it may ask for
    expect(prompt).not.toContain("SYSTEM PROMPT OF"); // the driver adds the worker prompt, not the executor
    const assess = agent.calls.find(
      (c) => c.kind === "stage" && c.meta.stage === "assess",
    );
    expect(assess?.prompt).toContain('"risk"'); // the output schema
    expect(assess?.prompt).toContain("must match this JSON Schema");
    store.close();
    void task;
  });

  it("shows the latest visit of each stage and gate answers", async () => {
    const { store, agent } = await runSample();
    const ship = agent.calls.find(
      (c) => c.kind === "edge" && c.meta.stage === "ship",
    );
    expect(ship?.prompt).toContain(
      'Answer to gate `go_live` of stage `ship`: choice "ship" (answered by reviewer)',
    );
    const secondReview = agent.calls.find(
      (c) =>
        c.kind === "stage" && c.meta.stage === "review" && c.meta.visit === 2,
    );
    expect(secondReview?.prompt).toContain(
      "Outputs of stage `implement` (visit 2)",
    );
    expect(secondReview?.prompt).toContain(
      "Outputs of stage `review` (visit 1)",
    );
    store.close();
  });

  it("uses one conversation per task and worker, and a fresh one per visit when asked", async () => {
    const { store, agent, task } = await runSample();
    const keys = (stage: string) =>
      agent.calls
        .filter((c) => c.kind === "stage" && c.meta.stage === stage)
        .map((c) => c.sessionKey);
    expect(new Set(keys("implement"))).toEqual(new Set([`${task.id}:builder`]));
    expect(keys("review")).toEqual([
      `${task.id}:critic:review@1`,
      `${task.id}:critic:review@2`,
    ]);
    expect(new Set([...keys("assess"), ...keys("ship")])).toEqual(
      new Set([`${task.id}:foreman`]),
    );
    // Edge turns of the nested scope run in its worker's conversation.
    const buildEdges = agent.calls.filter(
      (c) => c.kind === "edge" && c.meta.scope === "build",
    );
    expect(new Set(buildEdges.map((c) => c.sessionKey))).toEqual(
      new Set([`${task.id}:builder`]),
    );
    store.close();
  });

  it("gives a child run only its context, and replay context only for a known conversation", async () => {
    const { store, agent, task } = await runSample();
    const firstReview = agent.calls.find(
      (c) =>
        c.kind === "stage" && c.meta.stage === "review" && c.meta.visit === 1,
    );
    expect(firstReview?.replayContext).toBeUndefined(); // a new conversation has nothing to replay
    expect(firstReview?.prompt).not.toContain(
      "Make the change described in the plan.",
    ); // not the parent conversation
    const firstCall = agent.calls[0];
    expect(firstCall?.replayContext).toBeUndefined();
    const secondImplement = agent.calls.find(
      (c) =>
        c.kind === "stage" &&
        c.meta.stage === "implement" &&
        c.meta.visit === 2,
    );
    const replay = secondImplement?.replayContext ?? "";
    const earlier = store.turns(task.id, `${task.id}:builder`);
    expect(earlier.length).toBeGreaterThan(0);
    expect(replay).toContain(earlier[0]?.prompt.slice(0, 60) ?? "missing");
    store.close();
  });

  it("continues the same stage conversation with a mid-work gate answer", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    const agent = new FakeAgent(
      sampleScript([
        {
          kind: "stage",
          stage: "implement",
          attempt: 1,
          reply: (t) =>
            t.meta.gate === "clarify"
              ? reply.done(
                  { summary: "s" },
                  { files: { "change.txt": "ready\n" } },
                )
              : reply.needsGate("clarify", "Which name?"),
        },
      ]),
    );
    const executor = new Executor({ factory, store, driver: agent });
    const task = executor.createTask("Add a flag.");
    const first = await executor.run(task.id);
    const gate = first.openGates[0];
    expect(gate).toMatchObject({
      gate: "clarify",
      prompt: "Which name?",
      presented: "",
      mode: "requested",
      status: "open",
    });
    answerGate(store, gate?.id ?? "", { text: "Call it --hush." }, "owner");
    await executor.run(task.id);
    const continued = agent.calls.find(
      (c) => c.meta.gate === "clarify" && c.kind === "stage",
    );
    expect(continued?.sessionKey).toBe(`${task.id}:builder`);
    expect(continued?.prompt).toContain('text "Call it --hush."');
    store.close();
  });
});
