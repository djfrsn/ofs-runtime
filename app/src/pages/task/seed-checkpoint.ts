/**
 * Made-up answers of the reads for checkpoints (the shapes are
 * `src/ui/server/api/checkpoint-types.ts`), for the workbench and the tests. Every name is made up.
 */
import type {
  BlueprintCheckpointsResponse,
  RunUntilResponse,
  RunUntilStepView,
  TaskCheckpointsResponse,
} from "../../../../src/ui/server/api/checkpoint-types.ts";
import { minutesAgo } from "../../data/made-up.ts";

type Does = RunUntilStepView["does"];
type Named = readonly [string, RunUntilStepView["kind"], string?];

const WAY: readonly Named[] = [
  ["spec", "stage"],
  ["spec-review", "gate"],
  ["spec-done", "checkpoint"],
  ["implement", "stage"],
  ["security-check", "stage"],
  ["ready-for-review", "checkpoint"],
  ["review", "stage"],
  ["ship", "gate", "guards the push and any force push"],
  ["pull-request", "checkpoint"],
];

/** A way over `named`, with what a choice makes of each step; what is not said comes later. */
const wayOver = (
  named: readonly Named[],
  does: readonly Does[],
): RunUntilStepView[] =>
  named.map(([name, kind, why], at) => {
    const step: RunUntilStepView = { name, kind, does: does[at] ?? "later" };
    if (why !== undefined) step.why = why;
    return step;
  });

/** The way from `scoping`. */
const way = (does: readonly Does[]) => wayOver(WAY, does);

const REFUSED =
  'the task does not come to checkpoint ready-for-review any more, and the factory does not say that "iterate" at gate g-scope1 (scoping) leads back to it';

/**
 * The gate `scoping` is open. `approve` sends the task on: to the next gate, past it to a
 * checkpoint, or to the pull request, before which `ship` asks. `iterate` sends it back to triage,
 * from where no checkpoint is ahead any more. `reject` ends it.
 */
export const RUN_UNTIL: RunUntilResponse = {
  gate: "scoping",
  alwaysStops: "ship",
  answers: [
    {
      choice: "approve",
      without: { steps: way(["runs", "stops"]) },
      targets: [
        { to: "next", kind: "next", steps: way(["stops", "preapproved"]) },
        {
          to: "ready-for-review",
          kind: "checkpoint",
          recommended: true,
          steps: way([
            "runs",
            "preapproved",
            "passes",
            "runs",
            "runs",
            "stops",
          ]),
        },
        {
          to: "pull-request",
          kind: "end",
          steps: way([
            "runs",
            "preapproved",
            "passes",
            "runs",
            "runs",
            "passes",
            "runs",
            "stops",
          ]),
        },
      ],
    },
    {
      choice: "iterate",
      without: {
        steps: wayOver(
          [["triage", "stage"], ["scoping", "gate"], ...WAY],
          ["runs", "stops"],
        ),
      },
      targets: [
        {
          to: "next",
          kind: "next",
          steps: wayOver(
            [["triage", "stage"], ["scoping", "gate"], ...WAY],
            ["runs", "stops"],
          ),
        },
        {
          to: "ready-for-review",
          kind: "checkpoint",
          steps: [],
          refused: REFUSED,
        },
        {
          to: "pull-request",
          kind: "end",
          steps: wayOver(
            [["triage", "stage"], ["scoping", "gate"], ...WAY],
            ["runs", "stops"],
          ),
        },
      ],
    },
    { choice: "reject", ends: true, targets: [] },
  ],
};

/** A gate a version of the runtime opened that recorded no targets. */
export const RUN_UNTIL_NONE: RunUntilResponse = {
  gate: "scoping",
  none: "This gate was opened by a version of ofs that recorded no targets: it is answered without one.",
  answers: [],
};

/** The task was sent to `ready-for-review` and stopped there. */
export const STOPPED: TaskCheckpointsResponse = {
  runTo: "ready-for-review",
  preApproved: [
    {
      gate: "spec-review",
      stage: "spec",
      byGate: "scoping",
      byGateId: "g-scope1",
      to: "ready-for-review",
      at: minutesAgo(24),
    },
  ],
  reached: [
    {
      checkpoint: "spec-done",
      stopped: false,
      to: "ready-for-review",
      sinceGate: "scoping",
      at: minutesAgo(23),
    },
    {
      checkpoint: "ready-for-review",
      stopped: true,
      to: "ready-for-review",
      sinceGate: "scoping",
      at: minutesAgo(4),
    },
  ],
  stop: {
    checkpoint: "ready-for-review",
    sinceGate: "scoping",
    stoppedAt: minutesAgo(4),
    stagesRun: 3,
    filesChanged: 5,
    checks: { passed: 12, total: 12 },
    cost: { usd: 1.76, atLeast: true },
    iterate: { stage: "implement", worker: "lifecycle-worker" },
    ahead: [
      { name: "review", kind: "stage" },
      { name: "ship", kind: "gate", alwaysStops: true, why: "guards the push" },
      {
        name: "pull-request",
        kind: "checkpoint",
        why: "the PR opens after ship",
      },
    ],
  },
};

/** A task that went past nothing yet. */
export const NOTHING_PASSED: TaskCheckpointsResponse = {
  preApproved: [],
  reached: [],
};

export const BLUEPRINT_CHECKPOINTS: BlueprintCheckpointsResponse = {
  checkpoints: [
    { name: "spec-done", after: "spec-review", before: "implement", tasks: 2 },
    {
      name: "ready-for-review",
      after: "security-check",
      before: "review",
      tasks: 5,
    },
    {
      name: "pull-request",
      after: "ship",
      when: "once the PR is open",
      tasks: 1,
    },
  ],
  gates: [
    {
      gate: "scoping",
      preApprovable: "no",
      why: "The first decision. Its answer sets how far the task goes.",
    },
    {
      gate: "spec-review",
      preApprovable: "yes",
      why: "An approval that runs past it answers it. Logged as pre-approved, linked to that answer.",
    },
    {
      gate: "ship",
      preApprovable: "never",
      why: "Guards the push and any force push. It always stops for a person.",
    },
  ],
  source: {
    file: "factory.yaml",
    text: [
      "x-ofs:",
      "  checkpoints:",
      "    spec-done: { after: spec-review }",
      "    ready-for-review: { after: security-check }",
      "    pull-request: { after: ship }",
      "  gates:",
      "    spec-review: { preApprovable: true }",
      "    ship: { preApprovable: never }",
    ].join("\n"),
  },
};
