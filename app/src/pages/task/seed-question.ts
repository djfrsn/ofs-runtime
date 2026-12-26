/**
 * Made-up answers for what a task asks a person: a finished change with all that is known of it, a
 * plan as its stage gave it, and an agent's question that names its parts. Every name is made up.
 */
import type { TaskCommitView } from "../../../../src/ui/server/api-types.ts";
import type { TaskCourseResponse } from "../../../../src/ui/server/api/course-types.ts";
import type { TaskEvidenceResponse } from "../../../../src/ui/server/api/evidence-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { PageBench } from "../bench.ts";
import { NEEDS_DECISION, needing, withGates } from "./seed-acting.ts";
import { REVIEWED } from "./seed-course-parts.ts";
import { type Made, WAITING } from "./seed.ts";

const TASK = `/api/task/${WAITING.id}`;

const commit = (id: string, title: string, from: number): TaskCommitView => ({
  repository: "example-org/storefront",
  commit: `${id}1f5d6e7f8091a2b3c4d5e6f7081920ab`.slice(0, 40),
  stage: "implement",
  visit: 1,
  at: minutesAgo(from),
  title,
  paths: ["jobs/index.ts"],
  pathCount: 1,
});

const COMMITS = {
  commits: [
    commit("4a1c07b", "Build the index in a nightly job", 40),
    commit("9be27d1", "Swap the two indexes in one step", 33),
  ],
};

const EVIDENCE: TaskEvidenceResponse = {
  criteria: [
    {
      id: "AC1",
      text: "Given the night, when the job runs, then the index is built beside the old one.",
      review: { met: true, evidence: "jobs/index.ts builds it at 02:00." },
    },
    {
      id: "AC2",
      text: "Given a build that fails, then the old index still answers.",
      review: { met: true, evidence: "swap.test.ts stops a build." },
    },
    {
      id: "AC3",
      text: "Given an entry that is saved, then the save does not wait for the index.",
      review: { met: true, evidence: "The save path only marks the entry." },
    },
  ],
  criteriaFrom: "plan",
  plan: null,
  notProven: [],
  sheet: false,
  decisions: [],
  history: [],
};

const FINDINGS = [
  {
    file: "jobs/index.ts",
    line: 42,
    severity: "low",
    description: "The log line of the job does not name the index it built.",
    blocks: "none",
  },
  {
    file: "src/search/swap.ts",
    line: 118,
    severity: "low",
    description:
      "The name of the old index is read twice. One read is enough here.",
    blocks: "none",
  },
];

const COURSE: TaskCourseResponse = {
  visits: [
    {
      ...REVIEWED,
      n: 4,
      seq: 40,
      ...(REVIEWED.review !== undefined && {
        review: { ...REVIEWED.review, findings: FINDINGS },
      }),
    },
  ],
};

/** The gate of the finished change: what its stage gave is the output of its reviewer. */
const SHIP = WAITING.openGates.map((one) => ({
  ...one,
  question: "Ship the nightly search index?",
  presented: JSON.stringify(
    {
      verdict: "approved",
      findings: FINDINGS,
      risk: "medium",
      criteria: EVIDENCE.criteria.map(({ id }) => ({ id, met: true })),
    },
    null,
    2,
  ),
}));

const PLAN = {
  goal: "Build the search index at night, and keep the old one until the new one is whole.",
  steps: [
    { step: "Move the build to a nightly job.", files: ["jobs/index.ts"] },
    {
      step: "Write the new index beside the old one, then swap the two.",
      files: ["src/search/index.ts", "src/search/swap.ts"],
    },
    { step: "Mark an entry as changed when it is saved." },
  ],
  leftOut: ["The search page", "The cache of the search page"],
  risk: "medium",
  openQuestions: [],
};

/** The gate of a plan, which its stage gave as an object of fields. */
const PLANNED = WAITING.openGates.map((one) => ({
  ...one,
  stage: "plan",
  gate: "approve-plan",
  question: "Build it this way?",
  presented: JSON.stringify(PLAN, null, 2),
  answers: ["approve", "rework"],
}));

/** The same question of an agent, which says what it would do and why in parts of their own. */
const IN_PARTS = NEEDS_DECISION.map((one) => ({
  ...one,
  question: [
    "Should the nightly job build from `orders` or from `orders_archive`?",
    "",
    "**Recommended:** `orders`. The archive has no rows of this week.",
    "",
    "**Why it stopped:** Both tables have the fields the index needs, and the request names neither.",
  ].join("\n"),
}));

const withAnswers = (
  state: Made,
  more: readonly (readonly [string, object])[],
): Made => ({ at: state.at, answers: new Map([...state.answers, ...more]) });

const KNOWN = [
  [`${TASK}/course`, COURSE],
  [`${TASK}/evidence`, EVIDENCE],
  [`${TASK}/commits`, COMMITS],
] as const;

export const QUESTION_STATES: PageBench = new Map([
  [
    "question-ship",
    {
      name: "Asked: a finished change, and what is known of it",
      ...withAnswers(withGates(SHIP), KNOWN),
    },
  ],
  [
    "question-plan",
    { name: "Asked: a plan, field by field", ...withGates(PLANNED) },
  ],
  [
    "question-parts",
    {
      name: "Asked: an agent's question, with its parts apart",
      ...withAnswers(needing(IN_PARTS), [[`${TASK}/commits`, COMMITS]]),
    },
  ],
]);
