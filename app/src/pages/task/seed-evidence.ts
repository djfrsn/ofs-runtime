/** Made-up answers of the server for the states of a task's page that show its evidence. Every name is made up. */
import { minutesAgo } from "../../data/made-up.ts";
import { LONG } from "../../kit/samples.ts";
import type { TaskEvidenceResponse } from "../../../../src/ui/server/api/evidence-types.ts";
import type { PageState } from "../bench.ts";
import { PROOF_STATES } from "./seed-evidence-proofs.ts";
import { REMOVED, withEditor } from "./seed-editor.ts";
import { AC, FIVE, ONE, SEVEN, withPlaces } from "./seed-evidence-rows.ts";
import { COMPLETE, made, planGate, task, visit, WAITING } from "./seed.ts";

const [SHIP_GATE] = WAITING.openGates;

const evidencePath = (id: string) => `/api/task/${id}/evidence`;

const NOTHING: TaskEvidenceResponse = {
  criteria: [],
  criteriaFrom: "none",
  plan: null,
  notProven: [],
  sheet: false,
  decisions: [],
  history: [],
};

const FOREMAN = "role foreman (claude-code/sonnet)";

/** A state: the task's own answers, and what the server says of its evidence. */
function state(
  name: string,
  view: Parameters<typeof made>[0],
  evidence: TaskEvidenceResponse,
  search = "",
): PageState {
  const { at, answers } = made(view);
  return {
    name,
    at: at + search,
    answers: new Map([...answers, [evidencePath(view.id), evidence]]),
  };
}

const proposedStep = {
  what: "proposed",
  by: FOREMAN,
  at: minutesAgo(58),
} as const;

/** A worker proposed the list, and it waits at its gate. */
const PROPOSED = task("t-crit1", {
  status: "waiting_gate",
  stage: "criteria",
  position: { scopes: [], phase: "gate", stage: "criteria" },
  visits: { criteria: 1 },
  stageVisits: [visit("criteria", 61, 57, { turns: 1 })],
  answeredGates: [],
  openGates:
    SHIP_GATE === undefined
      ? []
      : [
          {
            ...SHIP_GATE,
            id: "g-crit1",
            taskId: "t-crit1",
            stage: "criteria",
            gate: "criteria",
            question: "Are these the criteria the task is to meet?",
            presented: "",
            openedAt: minutesAgo(57),
            answerCommands: [
              "ofs answer g-crit1 approve",
              "ofs answer g-crit1 rework",
            ],
          },
        ],
});

const PROPOSED_EVIDENCE: TaskEvidenceResponse = {
  ...NOTHING,
  proposal: {
    criteria: AC.map((one) => ({ ...one })),
    by: FOREMAN,
    stage: "criteria",
    at: minutesAgo(58),
    gate: "criteria",
    waiting: true,
  },
  history: AC.map((one) => ({ ...one, removed: false, steps: [proposedStep] })),
};

const approved = {
  what: "approved",
  gate: "criteria",
  by: "sam",
  at: minutesAgo(56),
} as const;

const criteriaGate = {
  ...planGate,
  id: "g-crit2",
  stage: "criteria",
  gate: "criteria",
  question: "Are these the criteria the task is to meet?",
  openedAt: minutesAgo(57),
  answeredAt: minutesAgo(56),
  answerer: "foreman",
};

/** The list is in force, approved at its gate, and the task works on. */
const IN_FORCE = task("t-crit2", {
  status: "running",
  stage: "implement",
  position: { scopes: ["build"], phase: "stage", stage: "implement" },
  visits: { criteria: 1, implement: 1 },
  stageVisits: [
    visit("criteria", 61, 57, { turns: 1 }),
    visit("implement", 55, undefined, { turns: 3 }),
  ],
  answeredGates: [criteriaGate],
});

const IN_FORCE_EVIDENCE: TaskEvidenceResponse = {
  ...NOTHING,
  criteria: AC.map((one) => ({ ...one })),
  criteriaFrom: "answer",
  change: {
    gate: "criteria",
    by: "sam",
    at: minutesAgo(56),
    proposedBy: FOREMAN,
  },
  proposal: {
    criteria: AC.map((one) => ({ ...one })),
    by: FOREMAN,
    stage: "criteria",
    at: minutesAgo(58),
    gate: "criteria",
    waiting: false,
  },
  history: AC.map((one) => ({
    ...one,
    removed: false,
    steps: [proposedStep, approved],
  })),
};

const shipChange = { gate: "ship", by: "sam", at: minutesAgo(6) } as const;

/** Reviewed: two are met and one is not; an answer at a later gate changed one and removed one. */
const REVIEWED_EVIDENCE: TaskEvidenceResponse = {
  ...IN_FORCE_EVIDENCE,
  criteria: [
    {
      ...AC[0],
      review: { met: true, evidence: "test/index/nightly.test.ts:41" },
    },
    {
      id: "AC2",
      text: "Given the job fails half way, when a person searches, then the index of the day before answers, and the page says which day it is of.",
      review: {
        met: false,
        evidence:
          "src/index/swap.ts:88 swaps before the job has ended, so a half-built index can answer",
      },
    },
    {
      id: "AC4",
      text: "Given the job ran, when it ends, then how long it took is written to the log.",
      review: { met: true, evidence: "src/index/job.ts:19" },
    },
  ],
  review: {
    stage: "review",
    visit: 1,
    at: minutesAgo(12),
    verdict: "changes_requested",
    adapter: "codex",
    model: "gpt-terra",
    skipped: false,
  },
  history: [
    { ...AC[0], removed: false, steps: [proposedStep, approved] },
    {
      id: "AC2",
      text: "Given the job fails half way, when a person searches, then the index of the day before answers, and the page says which day it is of.",
      removed: false,
      steps: [proposedStep, approved, { what: "changed", ...shipChange }],
    },
    {
      ...AC[2],
      removed: true,
      steps: [proposedStep, approved, { what: "removed", ...shipChange }],
    },
    {
      id: "AC4",
      text: "Given the job ran, when it ends, then how long it took is written to the log.",
      removed: false,
      steps: [{ what: "added", ...shipChange }],
    },
  ],
};

/** Given with the request, and every one met. */
export const MET_EVIDENCE: TaskEvidenceResponse = {
  ...NOTHING,
  criteria: AC.map((one, at) => ({
    ...one,
    review: {
      met: true,
      evidence: `test/index/nightly.test.ts:${41 + at * 30}`,
    },
  })),
  criteriaFrom: "request",
  review: {
    stage: "review",
    visit: 1,
    at: minutesAgo(12),
    verdict: "approved",
    adapter: "codex",
    model: "gpt-terra",
    skipped: false,
  },
  history: AC.map((one) => ({
    ...one,
    removed: false,
    steps: [{ what: "added", at: minutesAgo(62) }],
  })),
};

/** The task whose criteria these are, reviewed with its request's list. */
const listed = (
  criteria: TaskEvidenceResponse["criteria"],
): TaskEvidenceResponse => ({ ...MET_EVIDENCE, criteria, history: [] });

const LONG_EVIDENCE: TaskEvidenceResponse = {
  ...MET_EVIDENCE,
  criteria: [
    {
      id: "AC1",
      text: LONG,
      review: {
        met: true,
        evidence: LONG,
        places: [{ file: "src/index/night.ts", line: 31 }],
      },
    },
    { id: "AC2", text: `${LONG}-${LONG}`.replaceAll(" ", "-") },
  ],
  history: [],
};

const NO_PROPOSAL: TaskEvidenceResponse = {
  ...NOTHING,
  proposal: {
    criteria: [],
    by: FOREMAN,
    stage: "criteria",
    at: minutesAgo(58),
    gate: "criteria",
    waiting: true,
    problem: "the worker returned no list the task can take",
  },
};

const reviewed = (id: string) => ({ ...WAITING, id });

const done = (id: string) => ({ ...COMPLETE, id });

/** Each state with its id in the address of the workbench. */
export const EVIDENCE_STATES: readonly (readonly [string, PageState])[] = [
  [
    "criteria-proposed",
    state(
      "Criteria: proposed, waiting at their gate",
      PROPOSED,
      PROPOSED_EVIDENCE,
    ),
  ],
  [
    "criteria-in-force",
    state(
      "Criteria: approved at their gate, in force",
      IN_FORCE,
      IN_FORCE_EVIDENCE,
    ),
  ],
  [
    "criteria-reviewed",
    state(
      "Criteria: changed at a gate, and reviewed",
      reviewed("t-crit3"),
      REVIEWED_EVIDENCE,
    ),
  ],
  [
    "criteria-met",
    state(
      "Criteria: given with the request, all met",
      done("t-crit4"),
      MET_EVIDENCE,
    ),
  ],
  [
    "evidence",
    state(
      "Evidence: the criteria of a reviewed task",
      reviewed("t-crit5"),
      REVIEWED_EVIDENCE,
      "?view=evidence",
    ),
  ],
  [
    "evidence-met",
    withPlaces(
      state(
        "Evidence: seven criteria, all met",
        done("t-crit10"),
        listed(SEVEN),
        "?view=evidence",
      ),
      "t-crit10",
    ),
  ],
  [
    "evidence-unmet",
    withPlaces(
      state(
        "Evidence: one not met and one not proven",
        reviewed("t-crit11"),
        listed(FIVE),
        "?view=evidence",
      ),
      "t-crit11",
    ),
  ],
  [
    "evidence-not-reviewed",
    state(
      "Evidence: criteria before the review",
      { ...IN_FORCE, id: "t-crit12" },
      IN_FORCE_EVIDENCE,
      "?view=evidence",
    ),
  ],
  [
    "evidence-one",
    state(
      "Evidence: an earlier task, its criteria saved as one",
      done("t-crit13"),
      listed(ONE),
      "?view=evidence",
    ),
  ],
  [
    "evidence-proposed",
    state(
      "Evidence: criteria that wait at their gate",
      { ...PROPOSED, id: "t-crit6" },
      PROPOSED_EVIDENCE,
      "?view=evidence",
    ),
  ],
  [
    "evidence-none",
    state(
      "Evidence: a task without criteria",
      done("t-crit7"),
      NOTHING,
      "?view=evidence",
    ),
  ],
  [
    "evidence-no-proposal",
    state(
      "Evidence: no criteria could be proposed",
      { ...PROPOSED, id: "t-crit8" },
      NO_PROPOSAL,
      "?view=evidence",
    ),
  ],
  [
    "evidence-long",
    // The workspace is gone, so the place leads to the forge.
    withEditor(
      state(
        "Evidence: long text",
        done("t-crit9"),
        LONG_EVIDENCE,
        "?view=evidence",
      ),
      "t-crit9",
      [
        {
          file: "src/index/night.ts",
          why: REMOVED,
          forge: "https://github.com/example/demo-app/pull/12/files#diff-0f",
        },
      ],
    ),
  ],
  ...PROOF_STATES,
];
