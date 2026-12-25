/**
 * What an answer at a gate gives the stage it sends the task to (docs/execution.md): the text of
 * the answer in the next prompt of that stage's worker, at the gate at a visit limit and at a
 * factory's own, and what one `again` at that limit covers: one more round of the loop.
 */
import { describe, expect, it } from "vitest";
import type { Actor } from "../../src/exec/actor.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { answerGate, type GateAnswerInput } from "../../src/exec/gates.js";
import { BlueprintIndex } from "../../src/exec/graph.js";
import { retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import { inLoopOf } from "../../src/exec/visit-limit.js";
import {
  makeFactory,
  useTempHome,
  type EdgeEntry,
  type StageSpec,
} from "./helpers.js";

const ctx = useTempHome();

const ALEX: Actor = { kind: "person", name: "alex", via: "cli" };
const MEASURED = "The slow part is the parser: 420 ms of 500.";

/** The verdict of each review in order; the last one stands for every later review. */
type Verdict = "changes" | "polish" | "approved";

const onVerdict = (to: string, equals: Verdict): EdgeEntry => ({
  to,
  when: `The verdict is ${equals}.`,
  x: { when: { output: "verdict", equals } },
});

interface Variant {
  verdicts: Verdict[];
  /** `review` opens a gate at its own limit too. */
  reviewGate?: boolean;
}

const loopStages = (variant: Variant) =>
  ({
    implement: {
      worker: "builder",
      outputs: "A summary.",
      // The target alone opens the gate: every test of this loop, `accept` and `stop` too, is one
      // of the short form. `visit-limit.test.ts` has the same answers with `gate: true`.
      x: { maxVisits: 2, atVisitLimit: { accept: "ship" } },
      to: "review",
    },
    review: {
      worker: "critic",
      outputs: "The verdict.",
      x: {
        maxVisits: 2,
        atVisitLimit: variant.reviewGate
          ? { gate: true, accept: "ship" }
          : null,
      },
      to: [
        onVerdict("implement", "changes"),
        onVerdict("polish", "polish"),
        { to: "ship", when: "It is approved." },
      ],
    },
    polish: { worker: "builder", outputs: "A summary.", to: "review" },
    ship: {
      worker: "foreman",
      outputs: "A note.",
      gates: {
        ship: {
          prompt: "Ship it?",
          outputs: "'ship' or 'rework'.",
          x: { answers: ["ship", "rework"] },
        },
      },
      to: [
        {
          to: "implement",
          when: "Answered rework.",
          x: { when: { gate: "ship", equals: "rework" } },
        },
        { to: "end", when: "Answered ship." },
      ],
    },
  }) satisfies Record<string, StageSpec>;

/**
 * Runs a task of `stages`, giving `answers` to the gates in the order they open, until it ends or
 * a gate opens that no answer is left for.
 */
async function run(
  stages: Record<string, StageSpec>,
  verdicts: Verdict[],
  answers: ({ gate: string } & GateAnswerInput)[],
) {
  const factory = makeFactory({
    name: "rounds",
    root: ctx.home,
    workers: { foreman: { role: "foreman" }, builder: {}, critic: {} },
    blueprint: {
      worker: "foreman",
      start: Object.keys(stages)[0] ?? "",
      stages,
    },
  });
  const store = Store.open(factory);
  const agent = new FakeAgent(
    ({ meta }) =>
      meta.stage === "review"
        ? reply.done({
            verdict: verdicts[(meta.visit ?? 1) - 1] ?? verdicts.at(-1) ?? "",
          })
        : reply.done({ summary: `${meta.stage ?? "?"} done` }),
    { sessions: store.sessions },
  );
  const executor = new Executor({ factory, store, driver: agent });
  const taskId = executor.createTask("Make it fast.").id;
  let outcome = await executor.run(taskId);
  for (const { gate, ...input } of answers) {
    const open = outcome.openGates[0];
    expect(open?.gate).toBe(gate);
    answerGate(store, open?.id ?? "", { channel: "cli", ...input }, "human");
    outcome = await executor.run(taskId);
  }
  const prompt = (stage: string, visit: number): string =>
    agent.calls.find((c) => c.meta.stage === stage && c.meta.visit === visit)
      ?.prompt ?? "";
  return { store, executor, taskId, outcome, prompt };
}

const loop = (
  variant: Variant,
  answers: ({ gate: string } & GateAnswerInput)[],
) => run(loopStages(variant), variant.verdicts, answers);

/** The stages entered, in order, each with its visit. */
const entered = (events: readonly OfsEvent[]): string[] =>
  events.flatMap((e) =>
    e.type === "stage.started" ? [`${e.stage}#${e.payload.visit}`] : [],
  );

const AGAIN = { gate: "visit-limit", choice: "again" };
const TWO_ROUNDS = ["implement#1", "review#1", "implement#2", "review#2"];

describe("the text of an answer", () => {
  it("at the limit gate is in the next prompt of the stage, with who gave it, and in no later one", async () => {
    const verdicts: Verdict[] = ["changes", "changes", "approved"];
    const told = await loop({ verdicts }, [
      { ...AGAIN, text: MEASURED, actor: ALEX },
    ]);
    const line = `Answer to gate \`visit-limit\` of stage \`review\`: choice "again", text ${JSON.stringify(MEASURED)} (answered by alex (person) via cli)`;
    expect(told.prompt("implement", 3)).toContain(line);
    expect(told.prompt("implement", 2)).not.toContain(MEASURED);
    expect(told.prompt("review", 3)).not.toContain(MEASURED);
    expect(told.prompt("ship", 1)).not.toContain(MEASURED);

    // Without a text the prompt says nothing of the gate: it is the same but for that line.
    const plain = await loop({ verdicts }, [{ ...AGAIN, actor: ALEX }]);
    expect(plain.prompt("implement", 3)).not.toContain("visit-limit");
    expect(plain.prompt("implement", 3)).toBe(
      told.prompt("implement", 3).replace(`${line}\n\n`, ""),
    );
  });

  it("goes with `accept` to the stage the task goes on to", async () => {
    const { prompt } = await loop({ verdicts: ["changes"] }, [
      { gate: "visit-limit", choice: "accept", text: "Good enough." },
    ]);
    expect(prompt("ship", 1)).toContain(
      'choice "accept", text "Good enough." (answered by human)',
    );
  });

  it("of a `stop` goes nowhere: only the answer that sent the task on is told", async () => {
    const task = await loop({ verdicts: ["changes"] }, [
      { gate: "visit-limit", choice: "stop", text: "Not like this." },
    ]);
    expect(task.outcome.status).toBe("failed");
    retryTask(task.store, task.taskId, { by: "owner", channel: "cli" });
    const { openGates } = await task.executor.run(task.taskId);
    answerGate(
      task.store,
      openGates[0]?.id ?? "",
      { choice: "again", text: MEASURED },
      "human",
    );
    await task.executor.run(task.taskId);
    expect(task.prompt("implement", 3)).toContain(MEASURED);
    expect(task.prompt("implement", 3)).not.toContain("Not like this.");
  });

  it("at a factory's own gate is in the next prompt, with who gave it", async () => {
    const { prompt } = await loop({ verdicts: ["approved"] }, [
      { gate: "ship", choice: "rework", text: MEASURED, actor: ALEX },
    ]);
    const said = `Answer to gate \`ship\` of stage \`ship\`: choice "rework", text ${JSON.stringify(MEASURED)} (answered by alex (person) via cli)`;
    expect(prompt("implement", 2).split(said)).toHaveLength(2);
  });

  it("at a gate of a nested scope reaches the stage after that scope", async () => {
    const { prompt } = await run(
      {
        design: {
          worker: "foreman",
          scope: {
            start: "sketch",
            stages: {
              sketch: {
                worker: "builder",
                gates: {
                  look: { prompt: "Is it right?", outputs: "Free text." },
                },
                to: "end",
              },
            },
          },
          to: "build",
        },
        build: { worker: "builder", to: "end" },
      },
      [],
      [{ gate: "look", text: MEASURED, actor: ALEX }],
    );
    expect(prompt("build", 1)).toContain(
      `Answer to gate \`look\` of stage \`sketch\`: text ${JSON.stringify(MEASURED)} (answered by alex (person) via cli)`,
    );
  });
});

describe("one `again` is one more round", () => {
  it.each([{ reviewGate: false }, { reviewGate: true }])(
    "review, at its own limit too, follows implement without a gate or a failure: %o",
    async ({ reviewGate }) => {
      const { store, taskId, outcome } = await loop(
        { verdicts: ["changes", "changes", "approved"], reviewGate },
        [AGAIN],
      );
      const events = store.events(taskId);
      expect(entered(events)).toEqual([
        ...TWO_ROUNDS,
        "implement#3",
        "review#3",
        "ship#1",
      ]);
      // The next gate is the factory's own, after the round.
      expect(outcome.openGates.map((g) => g.gate)).toEqual(["ship"]);
      expect(
        events.flatMap((e) =>
          e.type === "visit.counted" && e.payload.atLimitGate
            ? [`${e.stage}#${e.payload.visit} of ${e.payload.maxVisits}`]
            : [],
        ),
      ).toEqual(["implement#3 of 2", "review#3 of 2"]);
      expect(verifyTaskState(store, taskId).differences).toEqual([]);
    },
  );

  it("back at implement the limit holds again, and a new `again` is a new round", async () => {
    const first = await loop({ verdicts: ["changes"] }, [AGAIN]);
    expect(first.outcome.openGates.map((g) => g.gate)).toEqual(["visit-limit"]);
    expect(entered(first.store.events(first.taskId))).toEqual([
      ...TWO_ROUNDS,
      "implement#3",
      "review#3",
    ]);
    const second = await loop({ verdicts: ["changes"] }, [AGAIN, AGAIN]);
    expect(entered(second.store.events(second.taskId)).slice(-2)).toEqual([
      "implement#4",
      "review#4",
    ]);
    expect(second.outcome.openGates.map((g) => g.gate)).toEqual([
      "visit-limit",
    ]);
  });

  it("a stage is let through once in the round: the second time its own limit holds", async () => {
    const verdicts: Verdict[] = ["changes", "changes", "polish"];
    const fails = await loop({ verdicts }, [AGAIN]);
    expect(fails.outcome.status).toBe("failed");
    expect(fails.outcome.failureReason).toBe(
      "stage review would be entered a 4th time (maxVisits 2)",
    );
    const asks = await loop({ verdicts, reviewGate: true }, [AGAIN]);
    const [gate] = asks.outcome.openGates;
    expect([gate?.gate, gate?.stage]).toEqual(["visit-limit", "polish"]);
  });

  it("covers a nested scope of the loop and the stages in it", async () => {
    const { store, taskId, outcome } = await run(
      {
        implement: {
          worker: "builder",
          x: { maxVisits: 1, atVisitLimit: { gate: true, accept: "end" } },
          to: "judge",
        },
        judge: {
          worker: "foreman",
          x: { maxVisits: 1 },
          scope: {
            start: "review",
            stages: {
              review: { worker: "critic", x: { maxVisits: 1 }, to: "end" },
            },
          },
          to: "implement",
        },
      },
      ["changes"],
      [AGAIN],
    );
    expect(entered(store.events(taskId)).slice(3)).toEqual([
      "implement#2",
      "judge#2",
      "review#2",
    ]);
    expect(outcome.openGates.map((g) => g.gate)).toEqual(["visit-limit"]);
  });

  it("is over when `accept` leaves the loop at the limit it came back to", async () => {
    const { store, taskId, outcome } = await loop({ verdicts: ["changes"] }, [
      AGAIN,
      { gate: "visit-limit", choice: "accept" },
      { gate: "ship", choice: "rework" },
    ]);
    // Sent back by the ship gate, implement is past its limit: a person is asked again.
    expect(entered(store.events(taskId)).at(-1)).toBe("ship#1");
    expect(outcome.openGates.map((g) => g.gate)).toEqual(["visit-limit"]);
  });
});

/**
 * implement -> review -> land -> ship, as a factory that lands its own change has them: `ship`
 * sends the work back or lands it again, by a gate that need not open. `land` has a limit of its
 * own, and `landGate` says whether it asks a person there.
 */
const landingStages = (landGate: boolean) =>
  ({
    implement: {
      worker: "builder",
      x: { maxVisits: 1, atVisitLimit: { gate: true, accept: "land" } },
      to: "review",
    },
    review: {
      worker: "critic",
      x: { maxVisits: 1 },
      to: [
        onVerdict("implement", "changes"),
        { to: "land", when: "It is approved." },
      ],
    },
    land: {
      worker: "builder",
      x: {
        maxVisits: 1,
        atVisitLimit: landGate ? { gate: true, accept: "end" } : null,
      },
      to: "ship",
    },
    ship: {
      worker: "foreman",
      gates: {
        ship: {
          prompt: "Ship it?",
          outputs: "'ship' or 'rework'.",
          x: { answers: ["ship", "rework"], openIf: { run: "exit 0" } },
        },
      },
      to: [
        {
          to: "implement",
          when: "Answered rework.",
          x: { when: { gate: "ship", equals: "rework" } },
        },
        { to: "land", when: "Answered ship, or the gate did not open." },
      ],
    },
  }) satisfies Record<string, StageSpec>;

describe("the round is over when the task leaves the loop", () => {
  const rounds = [{ gate: "ship", choice: "rework" }, AGAIN];
  const before = [
    "implement#1",
    "review#1",
    "land#1",
    "ship#1",
    // The round: the review is past its limit too, and is in the loop.
    "implement#2",
    "review#2",
  ];

  it("a later stage at its limit asks a person, as if no `again` had been given", async () => {
    const { store, taskId, outcome } = await run(
      landingStages(true),
      ["approved"],
      rounds,
    );
    expect(entered(store.events(taskId))).toEqual(before);
    const [gate] = outcome.openGates;
    expect([gate?.gate, gate?.stage]).toEqual(["visit-limit", "review"]);
    expect(gate?.prompt).toContain("Stage land has reached its visit limit");
  });

  it("or fails the task when it declares no gate", async () => {
    const { store, taskId, outcome } = await run(
      landingStages(false),
      ["approved"],
      rounds,
    );
    expect(entered(store.events(taskId))).toEqual(before);
    expect(outcome.failureReason).toBe(
      "stage land would be entered a 2nd time (maxVisits 1)",
    );
  });
});

describe("which stages are in the loop of a stage", () => {
  const ask = { prompt: "Go on?", outputs: "'yes' or 'no'." };
  const graph = (stages: Record<string, StageSpec>): BlueprintIndex =>
    BlueprintIndex.of(
      makeFactory({
        name: "loops",
        root: ctx.home,
        workers: { foreman: { role: "foreman" }, builder: {}, critic: {} },
        blueprint: { worker: "foreman", start: "implement", stages },
      }),
    );

  it("follows the edges, and a gate that has to be answered ends a way", () => {
    const landing = graph(landingStages(true));
    expect(inLoopOf(landing, "implement", "review")).toBe(true);
    expect(inLoopOf(landing, "implement", "land")).toBe(false);
    expect(inLoopOf(landing, "implement", "ship")).toBe(false);
    // From `land`, `ship` leads back when its gate does not open.
    expect(inLoopOf(landing, "land", "ship")).toBe(true);
  });

  it.each([
    { name: "one that always opens", gate: ask, stays: false },
    {
      name: "one a worker may open",
      gate: { ...ask, when: "Unsure." },
      stays: true,
    },
    {
      name: "one a command may open",
      gate: { ...ask, x: { openIf: { run: "exit 1" } } },
      stays: true,
    },
    {
      name: "one only its agent asks for",
      gate: { ...ask, x: { openIf: "requested" } },
      stays: true,
    },
  ])("a gate on the stage itself: $name", ({ gate, stays }) => {
    const index = graph({
      implement: { worker: "builder", to: "review" },
      review: { worker: "critic", gates: { ask: gate }, to: "implement" },
    });
    expect(inLoopOf(index, "implement", "review")).toBe(stays);
  });

  it("holds the stages nested in it, and follows the end of a nested scope", () => {
    const index = graph({
      implement: {
        worker: "builder",
        scope: {
          start: "write",
          stages: { write: { worker: "builder", to: "end" } },
        },
        to: "judge",
      },
      judge: {
        worker: "foreman",
        scope: {
          start: "review",
          stages: { review: { worker: "critic", to: "end" } },
        },
        to: [
          { to: "implement", when: "Again." },
          { to: "ship", when: "Done." },
        ],
      },
      ship: { worker: "foreman", to: "end" },
    });
    for (const name of ["write", "judge", "review"])
      expect(inLoopOf(index, "implement", name), name).toBe(true);
    expect(inLoopOf(index, "implement", "ship")).toBe(false);
  });
});
