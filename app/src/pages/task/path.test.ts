/** The steps of a task's path, and which steps are too small to be one. The page: `path-card.test.tsx`. */
import { expect, test } from "vitest";
import { NO_COURSE, readCourseAnswer } from "./depth-reads.ts";
import { pathOf } from "./path.ts";
import { readTaskAnswer, type TaskData } from "./reads.ts";
import { STATES, taskPath } from "./seed.ts";
import { MAP } from "./seed-map.ts";
import { PATH_MAP, PATH_STATES } from "./seed-path.ts";
import { smallStepsOf } from "./small-steps.ts";

/** The made-up task of a state, read as the page reads the server's answer. */
const taskOf = (state: keyof typeof STATES) => {
  const { at, answers } = STATES[state];
  return readTaskAnswer(answers.get(taskPath(at.slice("tasks/".length)))).task;
};

function pathStateOf(name: string) {
  const state = PATH_STATES.find(([id]) => id === name)?.[1];
  if (state === undefined) throw new Error(`no state ${name}`);
  const path = taskPath((state.at ?? "").slice("tasks/".length));
  return {
    task: readTaskAnswer(state.answers.get(path)).task,
    course: readCourseAnswer(state.answers.get(`${path}/course`)),
  };
}

const smallOf = (name: string) => {
  const { task, course } = pathStateOf(name);
  return smallStepsOf(task, course, [], new Set());
};

const ahead = (...stages: readonly string[]) => ({
  steps: stages.map((stage) => ({ stage })),
});

const words = (steps: ReturnType<typeof pathOf>) =>
  steps.map(({ name, state, times = 0, after }) =>
    [after ? `- ${name}` : name, state, times > 1 ? `×${times}` : ""]
      .filter(Boolean)
      .join(" "),
  );

test("a completed task that was sent back: what it went through, repeated ones once with their count", () => {
  const { task } = pathStateOf("path-sent-back");
  const steps = pathOf(task, { ...PATH_MAP, small: smallOf("path-sent-back") });
  expect(words(steps)).toEqual([
    "Plan done",
    "Implement done ×2",
    "Review done ×2",
    "Deliver done",
  ]);
  expect(steps.map(({ visits }) => visits)).toEqual([[1], [2, 5], [4, 7], [8]]);
});

test("a failed task ends at the stage that failed, and a cancelled one where it was", () => {
  // Even where a server says what would have come.
  const read = { ...MAP, ahead: ahead("review", "deliver") };
  expect(words(pathOf(taskOf("failed"), read))).toEqual([
    "Plan done",
    "- approve-plan done",
    "Implement done",
    "Unit tests fail",
  ]);
  expect(words(pathOf(taskOf("cancelled"), read)).at(-1)).toBe(
    "Implement cancelled",
  );
});

test("a running task: what ran, where it is, what is ahead; nothing of a scope, and no start or end", () => {
  const read = { ...MAP, ahead: ahead("unit-tests", "review", "deliver") };
  expect(words(pathOf(taskOf("running"), read))).toEqual([
    "Plan done",
    "- approve-plan done",
    "Implement run ×2",
    "Unit tests ahead",
    "Review ahead",
    "Deliver ahead",
  ]);
  // A list that ends early ends the path early.
  expect(
    words(pathOf(taskOf("running"), { ...MAP, ahead: ahead("unit-tests") })),
  ).toHaveLength(4);
});

test("the stage for blocked work is a step only of a task that went to it", () => {
  const names = (name: string, ...next: readonly string[]) =>
    pathOf(pathStateOf(name).task, {
      ...PATH_MAP,
      ahead: ahead(...next),
    }).map(({ known }) => known);
  expect(names("path-scoping", "implement", "review")).toEqual([
    "plan",
    "scoping",
    "implement",
    "review",
  ]);
  expect(names("path-blocked")).toEqual(["plan", "implement", "ask-for-help"]);
});

test("a stage that ran and is ahead again stands once, ahead, and keeps its visits", () => {
  const steps = pathOf(pathStateOf("path-again").task, {
    ...PATH_MAP,
    small: smallOf("path-again"),
    ahead: ahead("review", "deliver"),
  });
  expect(words(steps)).toEqual([
    "Plan done",
    "Implement run ×2",
    "Review ahead",
    "Deliver ahead",
  ]);
  expect(steps[2]?.visits).toEqual([4]);
});

test("a gate has a row once it was asked; one with its stage's name has none, and that stage waits", () => {
  const waiting = taskOf("waiting");
  const read = { ...MAP, ahead: ahead("deliver") };
  expect(words(pathOf(waiting, read)).slice(-3)).toEqual([
    "Review done",
    "- ship wait",
    "Deliver ahead",
  ]);
  const own = {
    ...waiting,
    openGates: waiting.openGates.map((gate) => ({ ...gate, gate: "review" })),
  };
  expect(words(pathOf(own, read)).slice(-2)).toEqual([
    "Review wait",
    "Deliver ahead",
  ]);
});

const checkpoint = (
  name: string,
  stage: string,
  did?: "stopped" | "passed",
) => ({
  name,
  stage,
  did,
});
const marks = (...checkpoints: readonly ReturnType<typeof checkpoint>[]) => ({
  preApproved: new Set<string>(),
  checkpoints,
});

test("a checkpoint of a stage that holds others stands after the last step in it: stopped at, passed and ahead", () => {
  const waiting = taskOf("waiting");
  // The task has left `build`, whose last stage was its last visit, and waits there.
  const stopped = {
    ...waiting,
    position: { ...waiting.position, stage: "build" },
    stageVisits: waiting.stageVisits.slice(0, 3),
    openGates: waiting.openGates.map((gate) => ({
      ...gate,
      stage: "build",
      gate: "run-to",
    })),
  };
  const read = { ...MAP, ahead: ahead("review", "deliver") };
  const steps = pathOf(stopped, {
    ...read,
    marks: marks(
      checkpoint("built", "build", "stopped"),
      checkpoint("tested", "unit-tests", "passed"),
    ),
  });
  expect(words(steps).slice(2)).toEqual([
    "Implement done",
    "Unit tests done",
    "- tested done",
    "- built stopped",
    "Review ahead",
    "Deliver ahead",
  ]);
  // It is on the path also where nothing says what `build` holds.
  expect(
    words(
      pathOf(stopped, {
        blueprint: null,
        marks: marks(checkpoint("built", "build", "stopped")),
      }),
    ).at(-1),
  ).toBe("- built stopped");

  const built = marks(checkpoint("built", "build"));
  // Passed, by a task that is at Review.
  expect(words(pathOf(waiting, { ...read, marks: built }))).toContain(
    "- built done",
  );
  // Ahead, of one that is in it.
  expect(
    words(
      pathOf(taskOf("running"), {
        ...MAP,
        ahead: ahead("unit-tests", "review"),
        marks: built,
      }),
    ).slice(-3),
  ).toEqual(["Unit tests ahead", "- built ahead", "Review ahead"]);
  // The failed task never came to it.
  expect(words(pathOf(taskOf("failed"), { ...MAP, marks: built })).at(-1)).toBe(
    "Unit tests fail",
  );
});

test("a checkpoint of a step that is folded stands after the step it is folded into", () => {
  const { task } = pathStateOf("path-sent-back");
  const steps = pathOf(task, {
    ...PATH_MAP,
    small: smallOf("path-sent-back"),
    marks: marks(
      checkpoint("noted", "note-change", "passed"),
      checkpoint("changed", "implement", "passed"),
      checkpoint("asked", "ask-for-help"),
    ),
  });
  expect(words(steps)).toEqual([
    "Plan done",
    "Implement done ×2",
    "- changed done",
    "- noted done",
    "Review done ×2",
    "Deliver done",
  ]);
});

test("a checkpoint of a stage whose every step is folded stands after the step they are folded into", () => {
  const { task } = pathStateOf("path-sent-back");
  const { blueprint } = PATH_MAP;
  const steps = pathOf(task, {
    blueprint: {
      ...blueprint,
      scopes: [
        ...blueprint.scopes,
        { name: "notes", stages: ["note-change"], start: [] },
      ],
    },
    small: smallOf("path-sent-back"),
    marks: marks(checkpoint("written-down", "notes", "passed")),
  });
  expect(words(steps)).toEqual([
    "Plan done",
    "Implement done ×2",
    "- written-down done",
    "Review done ×2",
    "Deliver done",
  ]);
});

test("a command that succeeded at once and made nothing folds into the step before it", () => {
  expect([...smallOf("path-sent-back")]).toEqual([
    [3, 2],
    [6, 5],
  ]);
});

test("a step keeps its row when it failed, took a second, ran twice, made something, or nobody knows", () => {
  expect(smallOf("path-failed").size).toBe(0);
  const { task, course } = pathStateOf("path-sent-back");
  const at = (
    change: (
      command: NonNullable<(typeof course.visits)[number]["command"]>,
    ) => object,
    of: TaskData = task,
  ) => {
    const visits = course.visits.map((visit) =>
      visit.n === 3 && visit.command
        ? { ...visit, command: { ...visit.command, ...change(visit.command) } }
        : visit,
    );
    return smallStepsOf(of, { ...course, visits }, [], new Set()).has(3);
  };
  expect(at(() => ({}))).toBe(true);
  expect(at(() => ({ committed: true }))).toBe(false);
  expect(at(() => ({ committed: undefined }))).toBe(false);
  expect(at(({ runs }) => ({ runs: [...runs, ...runs] }))).toBe(false);
  for (const other of [{ durationMs: 1000 }, { result: "fail" }])
    expect(
      at(({ runs }) => ({ runs: runs.map((run) => ({ ...run, ...other })) })),
    ).toBe(false);
  const documented = {
    ...task,
    documents: [
      {
        name: "note.md",
        kind: "document",
        file: "note.md",
        by: { stage: "note-change", visit: 1 },
      },
    ],
  };
  expect(at(() => ({}), { ...task, ...Object(documented) })).toBe(false);
  expect(smallStepsOf(task, NO_COURSE, [], new Set()).size).toBe(0);
});
