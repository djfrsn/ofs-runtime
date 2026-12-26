/**
 * A made-up task with a stage of each kind that a task records, none of them named after what it
 * is: agent work, a review, a command, a person's answer and a delivery. Every name is made up.
 */
import type { TaskCommitView } from "../../../../src/ui/server/api-types.ts";
import { madeUpCost, minutesAgo } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import type { MapData } from "./reads.ts";
import { MAP_PATH, planGate, task, taskPath, visit } from "./seed.ts";
import {
  delivered,
  own,
  PULL,
  REPO,
  REVIEWED,
  run,
  state,
} from "./seed-course-parts.ts";
import { SOME_PASSED } from "./seed-pulls.ts";

const NAMES = ["mull", "tinker", "gaze", "crank", "nod", "ferry"];

/** The first worker has an icon of its own, the one of `tinker` the robot. */
const ODD_MAP = {
  blueprint: {
    scopes: [{ name: "root", stages: NAMES, start: [{ to: "mull" }] }],
    stages: NAMES.map((name) => ({
      name,
      kind: "leaf" as const,
      maxVisits: 4,
      maxAttempts: 2,
      gates: name === "nod" ? [{ name: "blessing" }] : [],
    })),
  },
  workers: [
    { id: "lifecycle-worker", icon: { name: "lifecycle" } },
    { id: "tinker-worker", icon: { name: "worker" } },
    { id: "gaze-worker", icon: { name: "reviewer" } },
  ],
} satisfies MapData;

const did = (from: number, to: number, summary: string) => ({
  attempts: [
    {
      attempt: 1,
      startedAt: minutesAgo(from),
      endedAt: minutesAgo(to),
      outcome: "accepted" as const,
      summary,
    },
  ],
});

const commit = (
  id: string,
  from: number,
  paths: string[],
  size: TaskCommitView["size"],
): TaskCommitView => ({
  repository: REPO,
  commit: id,
  stage: "mull",
  visit: 1,
  at: minutesAgo(from),
  paths,
  pathCount: paths.length,
  ...(size && { size }),
});

const COMMITS = [
  commit("4a1c07be2a4f5d6e", 58, ["src/a.ts", "src/b.ts"], {
    added: 107,
    removed: 1,
  }),
  commit("7c2e9a1f00aa12b3", 56, ["src/b.ts", "docs/c.md"], {
    added: 14,
    removed: 2,
  }),
];

const finding = (line: number, description: string, blocks = "none") => ({
  file: "src/jobs/index.ts",
  line,
  severity: "medium",
  description,
  blocks,
});

const ODD = task("t-odd1", {
  status: "completed",
  stage: "ferry",
  position: { scopes: [], phase: "stage", stage: "ferry" },
  statusSince: minutesAgo(10),
  finishedAt: minutesAgo(10),
  visits: { mull: 1, tinker: 1, gaze: 2, crank: 1, nod: 1, ferry: 1 },
  stageVisits: [
    visit("mull", 61, 55, {
      worker: "lifecycle-worker",
      adapter: "claude-code",
      model: "claude-opus-5-6",
      ...did(61, 55, "Built the index at night and swapped the two"),
    }),
    visit("gaze", 54, 48, {
      cost: madeUpCost(0.31),
      reviewer: { adapter: "codex", model: "gpt-terra" },
    }),
    visit("tinker", 47, 40, did(47, 40, "Put right what the review found")),
    visit("gaze", 39, 35, {
      visit: 2,
      reviewer: { adapter: "codex", model: "gpt-terra" },
    }),
    own("crank", 34, 20),
    own("nod", 19, 15),
    own("ferry", 11, 10),
  ],
  answeredGates: [
    {
      ...planGate,
      id: "g-nod1",
      taskId: "t-odd1",
      stage: "nod",
      gate: "blessing",
      question: "Does this go out today?",
      openedAt: minutesAgo(18),
      answeredAt: minutesAgo(15),
      choice: "go-ahead",
      text: "Watch the **first** build.",
    },
  ],
  delivery: {
    url: PULL,
    number: 132,
    base: "main",
    head: "ofs/t-odd1",
    draft: false,
    action: "opened",
  },
});

const REVIEW = {
  round: 1,
  tier: "medium",
  tierReasons: [],
  reviewer: { adapter: "codex", model: "gpt-terra" },
};

const seeded = state(
  "A stage of each kind, with names that say nothing",
  ODD,
  [
    undefined,
    {
      ...REVIEWED,
      stage: "gaze",
      startedAt: minutesAgo(54),
      review: {
        ...REVIEW,
        verdict: "changes_requested",
        criteria: [
          { id: "C1", met: true, evidence: "It is built at 02:00." },
          { id: "C2", met: true, evidence: "The save marks the entry." },
          { id: "C3", met: false, evidence: "No test swaps the two." },
        ],
        findings: [
          finding(12, "The page still names the old job."),
          finding(30, "The name of the job says nothing."),
          finding(
            42,
            "The old index is deleted before the new one is whole.",
            "criterion",
          ),
          finding(77, "The log line has no time."),
          finding(90, "The swap is tried once."),
        ],
      },
    },
    undefined,
    {
      ...REVIEWED,
      stage: "gaze",
      visit: 2,
      startedAt: minutesAgo(39),
      review: {
        ...REVIEW,
        round: 2,
        verdict: "approved",
        criteria: [{ id: "C1", met: true, evidence: "It is built at 02:00." }],
        findings: [],
      },
    },
    {
      stage: "crank",
      visit: 1,
      startedAt: minutesAgo(34),
      command: {
        command: "node check.mjs",
        runs: [
          run(1, 34),
          run(2, 27),
          run(3, 20, {
            exitCode: 1,
            result: "fail",
            reason: "The change fails the tests on the newest main",
          }),
        ],
        results: [
          { name: "passed", value: "214" },
          { name: "failed", value: "3" },
        ],
        committed: false,
      },
    },
    undefined,
    { ...delivered("t-odd1", 11), stage: "ferry" },
  ],
  SOME_PASSED,
);

export const OPENED_STATES: readonly (readonly [string, PageState])[] = [
  [
    "opened-kinds",
    {
      ...seeded,
      answers: new Map<string, object>([
        ...(seeded.answers ?? []),
        [MAP_PATH, ODD_MAP],
        [`${taskPath(ODD.id)}/commits`, { commits: COMMITS }],
      ]),
    },
  ],
];
