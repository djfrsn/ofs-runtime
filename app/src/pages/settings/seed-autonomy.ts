/**
 * Made-up answers of the shapes an autonomy policy will be read in
 * (`src/ui/server/api/autonomy-types.ts`), for the workbench and the tests of the parts that draw
 * them. Every name is made up; no server answers these.
 */
import type {
  AutonomyAssessmentView,
  AutonomyPolicyResponse,
  AutonomyRecordView,
  AutonomyRowView,
  TaskAssessmentsResponse,
} from "../../../../src/ui/server/api/autonomy-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";

/** The time it is in the made-up answers. */
export const NOW = minutesAgo(0);

const HOUR = 60;
const DAY = 24 * HOUR;

const RECORD: AutonomyRecordView = {
  labelled: 14,
  needed: 20,
  noPersonCalls: 9,
  misses: 0,
  missLimitPercent: 5,
  agreed: 12,
};

const vote = (reason: string, durationMs: number) =>
  ({ says: "no-person", reason, model: "haiku-5.5", durationMs }) as const;

/** A policy that only records, and would not have asked: every step agrees. */
export const SHADOW: AutonomyAssessmentView = {
  gate: "ship",
  stage: "review",
  scorer: "no-person-needed",
  digest: "a3f91c",
  mode: "shadow",
  says: "no-person",
  decidedBy: { step: 3 },
  require: [
    {
      name: "checks-passed-first-run",
      holds: true,
      detail: "npm test, lint: passed on the first run of implement",
    },
    {
      name: "criteria-proven",
      holds: true,
      detail: "3 of 3 acceptance criteria have a red/green proof",
    },
    {
      name: "review-approved",
      holds: true,
      detail: "reviewer approved · 0 findings",
    },
    { name: "no-rework", holds: true, detail: "no stage was visited twice" },
  ],
  never: [
    {
      name: "paths",
      holds: true,
      detail: "migrations/**, .github/**, factory/**, src/auth/**: no match",
    },
    {
      name: "dependencyChange",
      holds: true,
      detail: "package.json and lockfile unchanged",
    },
    {
      name: "minDiffLines 800",
      holds: true,
      detail: "142 lines changed, under the limit",
    },
  ],
  judge: {
    votesNeeded: 3,
    votes: [
      vote(
        "Exporter-only change with a new test for anchor ids. Nothing in the policy asks for a person.",
        4100,
      ),
      vote(
        "No money, permissions or deletion. The request fixed the choice; the diff follows it.",
        3800,
      ),
      vote(
        "Small fix that ships with a test. Tests were added, none removed or weakened.",
        4400,
      ),
    ],
  },
  at: minutesAgo(3),
  record: RECORD,
};

const { judge: _judge, ...UNJUDGED } = SHADOW;

/** Step 2 sent it to a person: a manifest changed, and the judge was never asked. */
export const SHADOW_STOPPED: AutonomyAssessmentView = {
  ...UNJUDGED,
  says: "person",
  decidedBy: { step: 2, name: "dependencyChange" },
  never: [
    { name: "paths", holds: true, detail: "no protected path" },
    {
      name: "dependencyChange",
      holds: false,
      detail: "package.json changed: one dependency added",
    },
    {
      name: "minDiffLines 800",
      holds: true,
      detail: "96 lines changed, under the limit",
    },
  ],
};

/** The judge was asked, and one vote was for a person. */
export const SHADOW_SPLIT: AutonomyAssessmentView = {
  ...SHADOW,
  says: "person",
  decidedBy: { step: 3 },
  judge: {
    votesNeeded: 3,
    votes: [
      vote("Outline-only change with tests for each heading level.", 3900),
      {
        says: "person",
        reason:
          "The request left the choice of numbering open, and the diff picks one.",
        model: "haiku-5.5",
        durationMs: 5200,
      },
      vote("Nothing touches money, permissions or deletion.", 4000),
    ],
  },
};

/** A policy that may keep its gate closed, and did. */
export const ENFORCED: AutonomyAssessmentView = {
  gate: "ship",
  stage: "review",
  scorer: "no-person-needed",
  digest: "a3f91c",
  mode: "enforce",
  says: "no-person",
  decidedBy: { step: 3 },
  require: [
    {
      name: "checks-passed-first-run",
      holds: true,
      detail: "npm test, lint: passed first time",
    },
    { name: "criteria-proven", holds: true, detail: "2 of 2 criteria proven" },
    { name: "review-approved", holds: true, detail: "approved · 0 findings" },
    { name: "no-rework", holds: true, detail: "no stage visited twice" },
  ],
  never: [
    { name: "paths", holds: true, detail: "docs/** only, no protected path" },
    { name: "dependencyChange", holds: true, detail: "none" },
    { name: "minDiffLines 800", holds: true, detail: "212 lines changed" },
  ],
  judge: {
    votesNeeded: 3,
    votes: [
      vote("Docs only; nothing touches money, permissions or deletion.", 3600),
      vote("The request named the API surface; the docs follow it.", 4000),
      vote("No test removed or weakened.", 3300),
    ],
  },
  at: minutesAgo(6),
  record: { ...RECORD, labelled: 23, noPersonCalls: 15, agreed: 21 },
};

/** Names and reasons longer than their places. */
export const LONG_ASSESSMENT: AutonomyAssessmentView = {
  ...SHADOW,
  scorer: UNBROKEN,
  require: [{ name: UNBROKEN, holds: true, detail: LONG }],
  never: [{ name: "paths", holds: false, detail: LONG }],
  says: "person",
  decidedBy: { step: 2, name: "paths" },
  judge: {
    votesNeeded: 3,
    votes: [{ says: "person", reason: LONG, model: UNBROKEN, durationMs: 0 }],
  },
};

export const TASK_ASSESSMENTS: TaskAssessmentsResponse = {
  assessments: [SHADOW, ENFORCED],
};

const row = (
  at: number,
  name: string,
  decidedBy: AutonomyRowView["decidedBy"],
  says: AutonomyRowView["says"],
  other: Partial<AutonomyRowView> & { readonly answer: string },
): AutonomyRowView => ({
  task: `t-made${at.toString(16).padStart(4, "0")}`,
  name,
  gate: "ship",
  at: minutesAgo(at),
  digest: "a3f91c",
  counted: true,
  decidedBy,
  says,
  miss: false,
  ...other,
});

const JUDGE = { step: 3, votes: "3 of 3" } as const;

/** The policy of a factory that only records so far: 14 of the 20 answers it needs. */
export const POLICY: AutonomyPolicyResponse = {
  gate: "ship",
  stage: "review",
  answers: ["ship", "rework"],
  mode: "shadow",
  modeSource: { file: "factory.yaml", line: 83 },
  gateSource: { file: "factory.yaml", line: 77 },
  digest: "a3f91c",
  changedAt: minutesAgo(12 * DAY),
  require: [
    {
      name: "checks-passed-first-run",
      about: "Every check passed on its first try, with no retries.",
    },
    {
      name: "criteria-proven",
      about: "Each acceptance criterion has a proof in the log.",
    },
    {
      name: "review-approved",
      about: "The reviewer approved with no blocking findings.",
    },
    { name: "no-rework", about: "No stage was sent back during the task." },
  ],
  never: {
    paths: ["migrations/**", ".github/**", "factory/**", "src/auth/**"],
    dependencyChange: true,
    minDiffLines: 800,
  },
  judge: {
    scorer: "no-person-needed",
    file: "scorers/no-person-needed/scorer.md",
    votes: 3,
    model: "haiku-5.5",
    rubric:
      "Send the change to a person when it touches money, permissions or the deletion of data, when the request left a choice open that the change makes, or when a test was removed or weakened.",
    source: { file: "factory.yaml", line: 84 },
  },
  autoMerge: false,
  record: RECORD,
  assessments: [
    row(
      3 * HOUR,
      "Export: preserve heading anchors in HTML",
      JUDGE,
      "no-person",
      { answer: "ship" },
    ),
    row(2 * DAY, "Render footnotes in the export to PDF", JUDGE, "no-person", {
      answer: "ship",
    }),
    row(
      2 * DAY + 5,
      "Keep alt text on pasted images",
      { step: 1, name: "no-rework" },
      "person",
      { answer: "rework" },
    ),
    row(
      4 * DAY,
      "Add tag autocomplete to the editor",
      { step: 2, name: "dependencyChange" },
      "person",
      { answer: "ship" },
    ),
    row(5 * DAY, "Document the plugin API", JUDGE, "no-person", {
      answer: "ship",
    }),
    row(
      6 * DAY,
      "Outline: show heading levels",
      { step: 3, votes: "2 of 3" },
      "person",
      { answer: "rework" },
    ),
    row(
      9 * DAY,
      "Sync the factory schema to 0.2.0",
      { step: 2, name: "factory/**" },
      "person",
      { answer: "ship" },
    ),
    row(13 * DAY, "Fix broken links in the export guide", JUDGE, "no-person", {
      answer: "rework",
      digest: "7c2e04",
      counted: false,
      miss: true,
    }),
  ],
  total: 31,
  replay: {
    at: minutesAgo(HOUR),
    digest: "a3f91c",
    tasks: 31,
    wouldSkip: 12,
    byStep: [
      { step: 1, tasks: 11, most: { name: "no-rework", tasks: 7 } },
      { step: 2, tasks: 8, most: { name: "dependencyChange", tasks: 5 } },
    ],
  },
};

/** The same policy once its record is valid and its file says `enforce`. */
export const POLICY_ENFORCING: AutonomyPolicyResponse = {
  ...POLICY,
  mode: "enforce",
  autoMerge: true,
  record: { ...RECORD, labelled: 23, noPersonCalls: 15, agreed: 21 },
};

/** A record with a miss too many, and no replay yet. */
export const POLICY_MISSED: AutonomyPolicyResponse = (() => {
  const { replay: _replay, ...rest } = POLICY;
  return {
    ...rest,
    record: {
      ...RECORD,
      labelled: 20,
      noPersonCalls: 10,
      misses: 2,
      agreed: 15,
    },
    assessments: [
      row(30, UNBROKEN, JUDGE, "no-person", { answer: "rework", miss: true }),
      {
        ...row(90, "A gate nobody has answered yet", JUDGE, "no-person", {
          answer: "",
        }),
      },
    ].map((one) =>
      one.answer === "" ? (({ answer: _a, ...kept }) => kept)(one) : one,
    ),
    total: 2,
  };
})();
