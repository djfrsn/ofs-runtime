/**
 * Made-up answers for what the runtime makes of a task: the page of its reviews, its evidence
 * sheet, and the pictures its proofs kept. No state opens one of the two pages where the task has
 * it: a frame would ask the real server, which has no such task. Every name is made up.
 */
import type { TaskCommitView } from "../../../../src/ui/server/api-types.ts";
import type {
  CourseFindingView,
  CourseVisitView,
} from "../../../../src/ui/server/api/course-types.ts";
import type {
  CriterionProofView,
  ProofFileView,
  TaskEvidenceResponse,
} from "../../../../src/ui/server/api/evidence-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";
import type { PageState } from "../bench.ts";
import { under } from "./depth-reads.ts";
import { taskPath, WAITING } from "./seed.ts";
import {
  DELIVERED,
  delivered,
  REPO,
  state,
  TESTED,
} from "./seed-course-parts.ts";
import { changing } from "./seed-pulls.ts";
import type { TaskDetailView } from "./seed-types.ts";

type Visit = Omit<CourseVisitView, "n" | "seq">;
type Attached = TaskDetailView["documents"][number];

const HEAD = "91bd0c4e2a7f6b5c4d3e2f1a0b9c8d7e6f5a4b3c";

/** A note of a review: it blocks nothing. */
const note = (file: string, line: number, said: string): CourseFindingView => ({
  file,
  line,
  severity: "low",
  description: said,
  blocks: "none",
});

const KEPT = note(
  "src/search/swap.ts",
  41,
  "Say in the docs how long the old index is kept.",
);
const TWICE = note("docs/search.md", 12, "The time of the job is said twice.");
const NOTES = [KEPT, TWICE];

/** One visit of the review stage, with what its review found. */
const reviewed = (
  visit: number,
  review: Partial<NonNullable<CourseVisitView["review"]>>,
): Visit => ({
  stage: "review",
  visit,
  startedAt: minutesAgo(30 - visit * 3),
  review: {
    round: visit,
    tier: "standard",
    tierReasons: ["the change touches the search index"],
    reviewer: { adapter: "codex", model: "gpt-terra" },
    verdict: "approved",
    criteria: [],
    findings: [],
    ...review,
  },
});

const proof = (
  type: string,
  status: CriterionProofView["status"],
  files: ProofFileView[] = [],
): CriterionProofView => ({
  type,
  status,
  reason: "",
  headCommit: HEAD,
  runs: [],
  files,
  tamper: [],
});

const picture = (width: number, height: number, of = "AC4"): ProofFileView => ({
  path: `${of}/search-${width}x${height}.png`,
  mediaType: "image/png",
  size: 48_312,
  viewport: { width, height },
});

const PLAN = {
  digest: "4be19c0d",
  stage: "plan",
  gate: "plan",
  approved: true,
  approvedBy: "sam",
};

const evidence = (
  proofs: readonly CriterionProofView[],
  other: Partial<TaskEvidenceResponse> = {},
): TaskEvidenceResponse => ({
  criteria: proofs.map((kept, at) => ({
    id: `AC${at + 1}`,
    text: `Given the nightly index, criterion ${at + 1} holds.`,
    proof: kept,
  })),
  criteriaFrom: "plan",
  plan: PLAN,
  notProven: [],
  sheet: true,
  decisions: [],
  history: [],
  ...other,
});

/** As the design has it: four proofs that passed, and a picture at each of three widths. */
const PROVEN = evidence([
  proof("test", "passed"),
  proof("test", "passed"),
  proof("test", "passed"),
  proof("screenshot", "passed", [
    picture(390, 844),
    picture(820, 1180),
    picture(1440, 900),
  ]),
]);

/** Pictures that were kept for a plan nobody approved, so there is no sheet that holds them. */
const UNAPPROVED = evidence(
  [
    proof("test", "failed"),
    proof("screenshot", "not_collected", [
      picture(1440, 900, "AC2"),
      { path: `AC2/${UNBROKEN}.png`, mediaType: "image/png", size: 9_400_000 },
      { path: "AC2/trace.zip", mediaType: "application/zip", size: 1_024 },
    ]),
  ],
  { sheet: false, plan: { ...PLAN, approved: false } },
);

const DESIGN: Attached = {
  name: "design.html",
  title: "Design: the nightly index",
  kind: "html",
  size: 6_240,
  version: 2,
  by: { kind: "stage", stage: "plan", visit: 1 },
  at: minutesAgo(56),
};

const COMMITS: TaskCommitView[] = [
  {
    repository: REPO,
    commit: "4a1c07be2a4f5d6e7f8091a2b3c4d5e6f7081920",
    stage: "implement",
    visit: 1,
    at: minutesAgo(33),
    paths: ["src/search/index.ts", "src/search/swap.ts"],
    pathCount: 2,
  },
];

const CHANGES = {
  files: 5,
  added: 142,
  removed: 18,
  list: [{ path: "src/search/swap.ts", added: 142, removed: 18 }],
};

function one(
  id: string,
  name: string,
  has: {
    readonly task: TaskDetailView;
    readonly view: string;
    readonly reviews?: readonly Visit[];
    readonly evidence?: TaskEvidenceResponse;
    readonly commits?: readonly TaskCommitView[];
  },
): readonly [string, PageState] {
  const { task } = has;
  const done = task.delivery !== undefined;
  const drawn = state(
    name,
    task,
    [
      undefined,
      TESTED,
      ...(has.reviews ?? []),
      ...(done ? [delivered(task.id, 11)] : []),
    ],
    done ? changing(CHANGES) : undefined,
  );
  return [
    id,
    {
      ...drawn,
      at: `${drawn.at ?? ""}?view=${has.view}`,
      answers: new Map<string, object>([
        ...(drawn.answers ?? []),
        [`${taskPath(task.id)}/commits`, { commits: has.commits ?? [] }],
        ...(has.evidence === undefined
          ? []
          : [[under(task.id, "evidence"), has.evidence] as const]),
      ]),
    },
  ];
}

/** Each state with its id in the address of the workbench. */
export const MADE_STATES: readonly (readonly [string, PageState])[] = [
  one("made", "Artifacts: a review, an evidence sheet and screenshots", {
    task: { ...DELIVERED, id: "t-made1", documents: [DESIGN] },
    view: "commits",
    reviews: [reviewed(1, { findings: NOTES })],
    evidence: PROVEN,
    commits: COMMITS,
  }),
  one("made-rounds", "Artifacts: a review of two rounds and a skipped one", {
    task: { ...DELIVERED, id: "t-made2" },
    view: "commits",
    reviews: [
      reviewed(1, {
        verdict: "changes_requested",
        findings: [{ ...KEPT, severity: "high", blocks: "request" }],
      }),
      reviewed(2, {
        findings: [
          ...NOTES,
          { ...TWICE, line: 30, severity: "medium", blocks: "request" },
        ],
      }),
      reviewed(3, { skipped: "low risk: the change is in the docs alone" }),
    ],
    commits: COMMITS,
  }),
  one(
    "made-off",
    "Artifacts: screenshots without a sheet, which is asked for",
    {
      task: { ...WAITING, id: "t-made3" },
      view: "sheet",
      evidence: UNAPPROVED,
    },
  ),
  one("made-none", "Artifacts: a review that is asked for and is not there", {
    task: { ...WAITING, id: "t-made4" },
    view: "review",
    reviews: [reviewed(1, { skipped: "low risk" })],
  }),
];
