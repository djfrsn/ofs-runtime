/**
 * Made-up answers of the server for the states of a task's Evidence view that show its proofs, its
 * recorded decisions and the comparison of its log with its tables. Every name is made up.
 */
import { minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import type {
  CriterionProofView,
  TaskEvidenceResponse,
  TaskVerifyResponse,
} from "../../../../src/ui/server/api/evidence-types.ts";
import { type PageState, PlainText } from "../bench.ts";
import { textPath, under } from "./depth-reads.ts";
import { made, STATES, taskPath } from "./seed.ts";
import type { TaskDetailView, TaskResponse } from "./seed-types.ts";

/** The task that completed, made in `seed.ts`. */
const COMPLETE: TaskDetailView = (() => {
  const [id = ""] = STATES.complete.at.split("/").slice(-1);
  // SAFETY: `made` of seed.ts put the answer for the task of this state under this path.
  return (STATES.complete.answers.get(taskPath(id)) as TaskResponse).task;
})();

const BASE = "7f3e21a4c09d1b2e3f4a5b6c7d8e9f0a1b2c3d4e";
const HEAD = "91bd0c4e2a7f6b5c4d3e2f1a0b9c8d7e6f5a4b3c";
const EVENT = "evt-proof";

const AC = [
  {
    id: "AC1",
    text: "Given a night with new notes, when the job has ended, then a search finds each of them.",
  },
  {
    id: "AC2",
    text: "Given the job fails half way, when a person searches, then the index of the day before answers.",
  },
  {
    id: "AC3",
    text: "Given the two indexes are swapped, when the swap ends, then no search was refused.",
  },
] as const;

const PLAN = {
  digest: "4be19c0d",
  stage: "plan",
  gate: "plan",
  approved: true,
  approvedBy: "sam",
};

const reviewed = {
  stage: "review",
  visit: 1,
  at: minutesAgo(14),
  verdict: "approved",
  adapter: "codex",
  model: "gpt-terra",
  skipped: false,
} as const;

/** A test that failed at the base and passes at the head, with what each run wrote. */
const test = (file: string, at: number): CriterionProofView => ({
  type: "test",
  status: "passed",
  reason: "",
  repository: "example-org/storefront",
  baseCommit: BASE,
  headCommit: HEAD,
  runs: [
    {
      label: "base",
      command: `npm test -- ${file}`,
      commit: BASE,
      exitCode: 1,
      timedOut: false,
      durationMs: 38 - at * 3,
      output: { event: EVENT, path: `proofs.${at}.runs.0.output` },
    },
    {
      label: "head",
      command: `npm test -- ${file}`,
      commit: HEAD,
      exitCode: 0,
      timedOut: false,
      durationMs: 41 - at * 4,
      output: { event: EVENT, path: `proofs.${at}.runs.1.output` },
    },
  ],
  files: [],
  tamper: [],
});

const SHOT: CriterionProofView = {
  type: "screenshot",
  status: "passed",
  reason: "",
  headCommit: HEAD,
  runs: [
    {
      label: "viewport 1440x900",
      command: "node scripts/shot.mjs /search",
      commit: HEAD,
      exitCode: 0,
      timedOut: false,
      durationMs: 2140,
      output: { event: "", path: "" },
    },
  ],
  files: [
    {
      path: "AC3/search-1440x900.png",
      mediaType: "image/png",
      size: 48_312,
      viewport: { width: 1440, height: 900 },
    },
  ],
  tamper: [],
};

const PROVEN: TaskEvidenceResponse = {
  criteria: [
    {
      ...AC[0],
      review: { met: true, evidence: "test/index/nightly.test.ts:41" },
      proof: test("test/index/nightly.test.ts", 0),
    },
    {
      ...AC[1],
      review: { met: true, evidence: "test/index/fallback.test.ts:18" },
      proof: {
        ...test("test/index/fallback.test.ts", 1),
        tamper: [{ file: "test/index/fallback.test.ts", change: "modified" }],
      },
    },
    { ...AC[2], review: { met: true, evidence: "" }, proof: SHOT },
  ],
  criteriaFrom: "plan",
  review: reviewed,
  plan: PLAN,
  notProven: [],
  sheet: true,
  decisions: [],
  history: [],
};

/** What a run wrote. One of them holds markup, which is shown as the text it is. */
const OUTPUT = [
  " FAIL  test/index/nightly.test.ts > a search finds the notes of the night\nAssertionError: expected [] to include 'note-41'",
  " ✓ test/index/nightly.test.ts (3 tests)\n Test Files  1 passed (1)",
  " FAIL  test/index/fallback.test.ts > the index of the day before answers\n<script>document.title = 'ran'</script>\nError: no index answers",
  " ✓ test/index/fallback.test.ts (2 tests)\n Test Files  1 passed (1)",
];

const verifyPath = (id: string) => under(id, "verify");

const MATCHES: TaskVerifyResponse = {
  checkedAt: minutesAgo(2),
  events: 412,
  consistent: true,
  differences: [],
};

const DIFFERS: TaskVerifyResponse = {
  checkedAt: minutesAgo(2),
  events: 412,
  consistent: false,
  differences: [
    {
      kind: "status",
      message: "the log says completed, the table says running",
    },
    { kind: "visits", message: "review: the log has 2 visits, the table 1" },
  ],
};

/** The proofs that did not pass, each for its own reason, and a criterion the plan leaves out. */
const lacking = (
  status: CriterionProofView["status"],
  type: string,
  reason: string,
): CriterionProofView => ({
  type,
  status,
  reason,
  runs: [],
  files: [],
  tamper: [],
});

const LACKING: TaskEvidenceResponse = {
  ...PROVEN,
  criteria: [
    {
      ...AC[0],
      proof: {
        ...test("test/index/nightly.test.ts", 0),
        status: "failed",
        reason: "The test passes at the base too: it does not show the change.",
        runs: test("test/index/nightly.test.ts", 0).runs.map((run) => ({
          ...run,
          exitCode: 0,
          timedOut: run.label === "head",
        })),
      },
    },
    {
      ...AC[1],
      proof: lacking("unproven", "metric", "Nothing reported the metric."),
    },
    {
      ...AC[2],
      proof: lacking(
        "needs_human",
        "human",
        "A person looks at the swap and says so at the gate.",
      ),
    },
    {
      id: "AC4",
      text: "The job writes how long it took.",
      proof: lacking("not_collected", "command", ""),
    },
    { id: "AC5", text: "The old index is deleted after a week." },
  ],
  notProven: ["AC5"],
  sheet: false,
};

const DECIDED: TaskEvidenceResponse = {
  criteria: [...AC],
  criteriaFrom: "request",
  plan: null,
  notProven: [],
  sheet: false,
  history: [],
  decisions: [
    {
      id: "D1",
      unclear: "Whether the old index is kept while the new one is built.",
      chosen: "Keep the old index until the new one is whole, then swap.",
      alternative: "Build in place, and answer nothing meanwhile.",
      where: "src/index/swap.ts:20",
      changes: "The swap is one rename.",
      stage: "implement",
      visit: 1,
      at: minutesAgo(40),
      worker: "implement-worker",
      model: "sonnet",
      changedBy: "D3",
      namedIn: ["plan", "ship"],
    },
    {
      id: "D2",
      unclear: "When the job starts.",
      chosen: "At 02:00, where the reader is.",
      alternative: "At midnight UTC.",
      stage: "implement",
      visit: 1,
    },
    {
      id: "D3",
      unclear: "Whether the old index is kept while the new one is built.",
      chosen: "Keep the old index for a day after the swap as well.",
      alternative: "Delete it with the swap.",
      where: "src/index/swap.ts:31",
      stage: "implement",
      visit: 2,
      worker: "implement-worker",
    },
  ],
};

const LONG_PROOFS: TaskEvidenceResponse = {
  ...PROVEN,
  criteria: [
    {
      id: UNBROKEN,
      text: LONG,
      proof: {
        ...test(UNBROKEN, 0),
        status: "failed",
        reason: `${LONG} ${UNBROKEN}`,
        tamper: [{ file: UNBROKEN, change: "deleted" }],
        files: [
          { path: `${UNBROKEN}.png`, mediaType: "image/png", size: 9_400_000 },
        ],
      },
    },
  ],
  notProven: [UNBROKEN, "AC7"],
  decisions: [
    {
      id: UNBROKEN,
      unclear: LONG,
      chosen: `${LONG} ${UNBROKEN}`,
      alternative: LONG,
      where: UNBROKEN,
      stage: UNBROKEN,
      visit: 12,
      namedIn: [UNBROKEN],
    },
  ],
};

/** A state: the task that completed under this id, its evidence, and what else the server answers. */
function state(
  name: string,
  id: string,
  evidence: TaskEvidenceResponse,
  verify: TaskVerifyResponse | undefined,
): PageState {
  const { at, answers } = made({ ...COMPLETE, id });
  const texts = OUTPUT.map(
    (text, n) =>
      [
        textPath(id, EVENT, `proofs.${n >> 1}.runs.${n % 2}.output`),
        new PlainText(text),
      ] as const,
  );
  const more = new Map<string, object>([
    ...answers,
    [under(id, "evidence"), evidence],
    ...texts,
  ]);
  if (verify !== undefined) more.set(verifyPath(id), verify);
  return { name, at: `${at}?view=evidence`, answers: more };
}

/** Each state with its id in the address of the workbench, after those of `seed-evidence.ts`. */
export const PROOF_STATES: readonly (readonly [string, PageState])[] = [
  [
    "evidence-proofs",
    state(
      "Evidence: proofs, a flag and a screenshot",
      "t-proof1",
      PROVEN,
      MATCHES,
    ),
  ],
  [
    "evidence-lacking",
    state(
      "Evidence: proofs that failed, are not proven or wait",
      "t-proof2",
      LACKING,
      MATCHES,
    ),
  ],
  [
    "evidence-decisions",
    state(
      "Evidence: decisions that were recorded",
      "t-proof3",
      DECIDED,
      MATCHES,
    ),
  ],
  [
    "evidence-differs",
    state("Evidence: the log differs", "t-proof4", PROVEN, DIFFERS),
  ],
  [
    "evidence-old-server",
    state(
      "Evidence: a server that does not compare",
      "t-proof5",
      PROVEN,
      undefined,
    ),
  ],
  [
    "evidence-proofs-long",
    state(
      "Evidence: long text in the proofs",
      "t-proof6",
      LONG_PROOFS,
      DIFFERS,
    ),
  ],
];
