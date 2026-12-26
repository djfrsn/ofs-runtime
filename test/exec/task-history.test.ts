// @module-tag data
/**
 * A task's stored state always matches its log, whatever happens to the task: histories are made
 * up by fast-check, played against the runtime (`task-history.ts`) and, when one breaks a rule, cut
 * down to the smallest that still does (docs/quality.md, "A generated test").
 *
 * The suite plays the same histories every time. The nightly run (.github/workflows/histories.yml)
 * sets `OFS_HISTORY_MINUTES` and plays new ones for that long. `OFS_HISTORY_SEED` and
 * `OFS_HISTORY_PATH`, which a failure prints, play exactly that one again.
 *
 * A history that found a fault is written out below as a plain test, from the data the failure
 * prints.
 */
import { DatabaseSync } from "node:sqlite";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type Act,
  type During,
  gateAnswers,
  type History,
  historyWords,
  type Outcomes,
  type Step,
} from "./task-history-data.js";
import { play, type Prepare } from "./task-history.js";

/** The histories a pull request plays: these, every time. */
const SEED = 20261225;
const CASES = 200;
/** How many the nightly run plays from one seed before it takes the next. */
const NIGHTLY_CASES = 500;
const NAME = "holds for every history";

const setting = (name: string): string | undefined =>
  process.env[`OFS_HISTORY_${name}`] || undefined;

// ---------------------------------------------------------------------------
// Making histories up. What comes first in a list is what a failure is cut down to.
// ---------------------------------------------------------------------------

/** Up to `max` values, each of which can be left out by itself. */
const upTo = <T>(max: number, value: fc.Arbitrary<T>): fc.Arbitrary<T[]> =>
  fc
    .tuple(...Array.from({ length: max }, () => fc.option(value, { freq: 2 })))
    .map((made) => made.flatMap((one) => (one === null ? [] : [one])));

/** Outcomes in their order; the first of the choices is the one that goes well. */
const inOrder = <const T extends string>(max: number, ...choices: T[]) =>
  fc
    .tuple(...Array.from({ length: max }, () => fc.constantFrom(...choices)))
    .map((made) =>
      made.slice(0, made.findLastIndex((one) => one !== choices[0]) + 1),
    );

const act: fc.Arbitrary<Act> = fc.oneof(
  { weight: 2, arbitrary: fc.record({ do: fc.constant("cancel") }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("retry") }) },
  fc.record({
    do: fc.constant("rename"),
    name: fc.constantFrom("A name", "Another name", ""),
  }),
  {
    weight: 6,
    arbitrary: fc.record({
      do: fc.constant("answer"),
      says: fc.constantFrom("ship", "again", "drop", "drop", "maybe", ""),
      back: fc.constantFrom(0, 0, 0, 1, 2),
    }),
  },
);

const during: fc.Arbitrary<During> = fc.record({
  at: fc.integer({ min: 1, max: 24 }),
  act: fc.oneof(fc.record({ do: fc.constant("kill") }), act),
});

/** What happens to a task by itself or by a person, or a run with what happens meanwhile. */
const does = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant("run"),
      during: upTo(3, during),
    }),
  },
  fc.record({ do: fc.constant("wait") }),
  { weight: 6, arbitrary: act },
);

/** A run nobody disturbs, and then what happens where the task has come to; or one of the two. */
const moves: fc.Arbitrary<Step[]> = fc
  .tuple(fc.nat(1), fc.boolean(), fc.option(does, { freq: 8 }))
  .map(([task, runs, then]) => [
    ...(runs ? [{ task, do: "run" as const, during: [] }] : []),
    ...(then === null ? [] : [{ task, ...then }]),
  ]);

const outcomes: fc.Arbitrary<Outcomes> = fc.record({
  turns: inOrder(6, "done", "done", "done", "asks", "nonsense", "breaks"),
  checks: inOrder(4, "passes", "passes", "fails"),
  commands: inOrder(4, "succeeds", "waits", "fails"),
});

const histories: fc.Arbitrary<History> = fc.record({
  steps: upTo(8, moves).map((several) => several.flat()),
  tasks: fc.constantFrom(1, 1, 2),
  parts: fc.record({
    check: fc.boolean(),
    command: fc.boolean(),
    gate: fc.constantFrom(false, true, true),
  }),
  outcomes,
});

// ---------------------------------------------------------------------------
// Playing them
// ---------------------------------------------------------------------------

/** Every history with one thing less than this one. */
function* oneLess(history: History): Generator<History> {
  const { steps, parts, outcomes: all } = history;
  for (const [at, step] of steps.entries()) {
    yield { ...history, steps: steps.toSpliced(at, 1) };
    if (step.do !== "run") continue;
    for (const part of step.during.keys()) {
      const less = { ...step, during: step.during.toSpliced(part, 1) };
      yield { ...history, steps: steps.with(at, less) };
    }
  }
  if (history.tasks === 2) yield { ...history, tasks: 1 };
  for (const part of ["check", "command", "gate"] as const)
    if (parts[part]) yield { ...history, parts: { ...parts, [part]: false } };
  for (const kind of ["turns", "checks", "commands"] as const)
    for (const at of all[kind].keys())
      yield {
        ...history,
        outcomes: { ...all, [kind]: all[kind].toSpliced(at, 1) },
      };
}

/** Why a history breaks a rule; undefined when it does not. */
const broken = (
  history: History,
  prepare: Prepare | undefined,
): Promise<string | undefined> =>
  play(history, prepare).then(
    () => undefined,
    (error: unknown) =>
      error instanceof Error ? error.message : String(error),
  );

/**
 * What a failure says: the smallest history in words, what it breaks, and how to play it again.
 * fast-check cuts each part of a history once, in their order. This goes on until nothing more
 * can be left out.
 */
async function report(
  { counterexample, seed, counterexamplePath }: fc.RunDetails<[History]>,
  prepare: Prepare | undefined,
): Promise<string> {
  if (counterexample === null) return `no history was played (seed ${seed})`;
  let [smallest] = counterexample;
  let why = await broken(smallest, prepare);
  for (let cut = why !== undefined; cut; ) {
    cut = false;
    for (const less of oneLess(smallest)) {
      const still = await broken(less, prepare);
      if (still === undefined) continue;
      [smallest, why, cut] = [less, still, true];
      break;
    }
  }
  return [
    "The smallest history that breaks a rule:",
    historyWords(smallest),
    `What it breaks: ${why ?? "nothing when it was played again: something other than the history decides"}`,
    `Play it again: OFS_HISTORY_SEED=${seed} OFS_HISTORY_PATH=${counterexamplePath} npx vitest run test/exec/task-history.test.ts -t "${NAME}"`,
  ].join("\n");
}

/** Plays made-up histories; without a seed, new ones. */
async function search(
  params: Pick<fc.Parameters<[History]>, "seed" | "path" | "numRuns">,
  { met, prepare }: { met?: Set<string>; prepare?: Prepare } = {},
): Promise<void> {
  await fc.assert(
    fc.property(histories, async (history) => {
      for (const events of await play(history, prepare))
        for (const { type } of events) met?.add(type);
    }),
    {
      ...params,
      // A path leads to a history that fast-check has cut already.
      endOnFailure: params.path !== undefined,
      noDefaultPlugins: true,
      plugins: [
        () => ({
          onAllRunsComplete: async (details) => {
            if (details.failed) throw new Error(await report(details, prepare));
          },
        }),
      ],
    },
  );
}

/** What the suite's own histories must have come across, or they would show little. */
const MET = [
  "check.ran",
  "command.retry_scheduled",
  "error",
  "gate.answer_rejected",
  "gate.answered",
  "gate.reopened",
  "task.cancelled",
  "task.completed",
  "task.failed",
  "task.renamed",
  "task.retried",
];

describe("a task's stored state, its end and its gates", () => {
  it(NAME, async () => {
    const [seed, path] = [setting("SEED"), setting("PATH")];
    const minutes = setting("MINUTES");
    if (seed !== undefined) {
      const again = { seed: Number(seed), numRuns: CASES };
      await search(path === undefined ? again : { ...again, path });
    } else if (minutes !== undefined) {
      const until = Date.now() + Number(minutes) * 60_000;
      while (Date.now() < until) await search({ numRuns: NIGHTLY_CASES });
    } else {
      const met = new Set<string>();
      await search({ seed: SEED, numRuns: CASES }, { met });
      expect([...met]).toEqual(expect.arrayContaining(MET));
    }
  });

  it("makes up the same histories from the same seed", async () => {
    const made = () => fc.sample(histories, { seed: SEED, numRuns: CASES });
    expect(await made()).toEqual(await made());
  });
});

/** Makes a runtime that no longer writes a new name into the task's row. */
const forgetsNames = (stateDb: string): void => {
  const db = new DatabaseSync(stateDb);
  db.exec(
    "CREATE TRIGGER forgets AFTER UPDATE OF name ON tasks BEGIN UPDATE tasks SET name = OLD.name WHERE id = NEW.id; END",
  );
  db.close();
};
const failure = (params: Parameters<typeof search>[0]): Promise<string> =>
  search(params, { prepare: forgetsNames }).then(
    () => "nothing was found",
    (error: Error) => error.message,
  );
/** What a failure says of the history itself. */
const toldHistory = (text: string) => text.split("What it breaks")[0];

describe("a history that breaks a rule", () => {
  it("is told as the smallest one, and is played again from its seed and path", async () => {
    const told = await failure({ seed: SEED, numRuns: CASES });
    expect(told).toContain(
      [
        "The factory: write (an agent)",
        "Turns: all go well; checks: all go well; commands: all go well",
        '1. Task 1: a person renames it "A name"',
        "Then the task is run",
      ].join("\n"),
    );
    expect(told).toContain("after the step that saved task.renamed:\n- ");
    const [, seed, path] =
      /OFS_HISTORY_SEED=(\S+) OFS_HISTORY_PATH=(\S+) /.exec(told) ?? [];
    const again = await failure({ seed: Number(seed), path: path ?? "" });
    expect(toldHistory(again)).toBe(toldHistory(told));
  });
});

// ---------------------------------------------------------------------------
// Histories written out
// ---------------------------------------------------------------------------

const ALL = { check: true, command: true, gate: true };
const run: Step = { task: 0, do: "run", during: [] };
const answer = (says: "ship" | "again", back = 0): Step => ({
  task: 0,
  do: "answer",
  says,
  back,
});

describe("one history through every part", () => {
  const history: History = {
    tasks: 1,
    parts: ALL,
    outcomes: { turns: ["asks"], checks: [], commands: ["waits"] },
    steps: [
      run,
      answer("ship"),
      run,
      { task: 0, do: "wait" },
      run,
      answer("again"),
      run,
      answer("ship", 1),
      answer("ship"),
    ],
  };

  it("refuses the answer to the first opening of a gate and takes the one to its second", async () => {
    const [events = []] = await play(history);
    const answers = events.flatMap(({ type }) =>
      type.startsWith("gate.answer") ? [type] : [],
    );
    expect(answers).toEqual([
      "gate.answered",
      "gate.answered",
      "gate.answer_rejected",
      "gate.answered",
    ]);
    expect(gateAnswers(events)).toEqual({});
    expect(events.at(-2)?.type).toBe("step.committed");
    // The rule sees an answer the runtime should have refused.
    const late = events.find(({ type }) => type === "gate.answered")!;
    expect(gateAnswers([...events, late]).fault).toContain("was over");
  });

  it("comes to the same end wherever the runner is killed in its first run", async () => {
    const parts = { ...ALL, gate: false };
    const killed = async (at: number) => {
      const [events = []] = await play({
        tasks: 1,
        parts,
        outcomes: { turns: [], checks: [], commands: [] },
        steps: [{ task: 0, do: "run", during: [{ at, act: { do: "kill" } }] }],
      });
      return {
        killed: events.some(
          (e) => e.type === "runner.started" && e.payload.takeover,
        ),
        // A command may have done something before the runner died: only a person runs it again.
        end: events.findLast(({ type }) => /^task\.(comp|fail)/.test(type)),
      };
    };
    const ends = [];
    for (let at = 1; ; at += 1) {
      const { killed: was, end } = await killed(at);
      ends.push(end?.type);
      if (!was) break;
    }
    expect(ends.length).toBeGreaterThan(10);
    expect(ends.filter((end) => end === "task.failed")).toHaveLength(1);
    expect(new Set(ends)).toEqual(new Set(["task.completed", "task.failed"]));
  });
});
