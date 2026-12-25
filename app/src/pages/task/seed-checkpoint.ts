/**
 * Made-up answers of the reads for checkpoints (the shapes are
 * `src/ui/server/api/checkpoint-types.ts`), for the workbench and the tests. Every name is made up.
 */
import type {
  RunUntilResponse,
  RunUntilStepView,
  TaskCheckpointsResponse,
} from "../../../../src/ui/server/api/checkpoint-types.ts";
import { madeUpCost, minutesAgo } from "../../data/made-up.ts";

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

/**
 * The task was sent to `ready-for-review` and stopped there: a gate approved ahead and a checkpoint
 * passed on the way.
 */
export const STOPPED = {
  checkpoints: [
    { name: "spec-done", stage: "spec" },
    { name: "ready-for-review", stage: "security-check" },
  ],
  runTo: { to: "ready-for-review", gate: "scoping" },
  preApproved: [
    {
      gateId: "g-review1",
      gate: "spec-review",
      stage: "spec",
      byGate: "scoping",
      byGateId: "g-scope1",
      answerEvent: "e-answer1",
      to: "ready-for-review",
      at: minutesAgo(24),
    },
  ],
  reached: [
    {
      checkpoint: "spec-done",
      stage: "spec",
      stopped: false,
      to: "ready-for-review",
      sinceGate: "scoping",
      at: minutesAgo(23),
    },
    {
      checkpoint: "ready-for-review",
      stage: "security-check",
      stopped: true,
      to: "ready-for-review",
      sinceGate: "scoping",
      at: minutesAgo(4),
    },
  ],
  stop: {
    gateId: "g-stop1",
    checkpoint: "ready-for-review",
    stage: "security-check",
    sinceGate: "scoping",
    stoppedAt: minutesAgo(4),
    stagesRun: ["spec", "implement", "security-check"],
    filesChanged: 5,
    checks: { passed: 12, total: 12 },
    cost: madeUpCost(1.76, { notReported: 1 }),
    targets: ["next", "pull-request"],
    ahead: [
      { name: "review", kind: "stage" },
      { name: "ship", kind: "gate" },
      { name: "docs", kind: "stage" },
      { name: "docs-review", kind: "gate", preApprovable: true },
    ],
  },
} satisfies TaskCheckpointsResponse;
