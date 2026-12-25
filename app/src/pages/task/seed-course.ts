/** Made-up answers of the server for the states of a task's page that show its course. Every name is made up. */
import { minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import type { PageState } from "../bench.ts";
import {
  CONFLICT,
  CONFLICT_FILES,
  DELIVERED,
  FAILED,
  LANDING,
  LAND_FAILED,
  LIMITED,
  LONG_TASK,
  LOOP,
  RAN,
  REPO,
  REVIEWED,
  TESTED,
  TESTED_EARLY,
  REVIEWED_EARLY,
  delivered,
  run,
  state,
  waiting,
} from "./seed-course-parts.ts";
import { withEditor } from "./seed-editor.ts";
import { SOME_PASSED } from "./seed-pulls.ts";

const long = delivered("t-pull9", 11);

/** Each state with its id in the address of the workbench. */
export const COURSE_STATES: readonly (readonly [string, PageState])[] = [
  ["limited", state("Its agent is at a usage limit", LIMITED, [undefined])],
  [
    "delivered",
    state(
      "Delivered: a pull request",
      DELIVERED,
      [undefined, TESTED, REVIEWED, delivered("t-pull1", 11)],
      SOME_PASSED,
    ),
  ],
  [
    "delivery-failed",
    state("A delivery that failed", FAILED, [
      undefined,
      TESTED,
      REVIEWED,
      {
        stage: "deliver",
        visit: 1,
        startedAt: minutesAgo(11),
        delivery: {
          repository: REPO,
          branch: "ofs/t-pull2",
          base: "main",
          syncs: [
            {
              at: minutesAgo(11),
              outcome: "current",
              base: "main",
              target: "b0b4634d1e2f30",
              conflicts: [],
              conflictCount: 0,
              overlapCount: 0,
              durationMs: 2000,
            },
          ],
          failed: {
            at: minutesAgo(10),
            cause: "push-refused",
            reason:
              "The remote refused the push of ofs/t-pull2 as not fast-forward.",
          },
          artifacts: [],
        },
      },
    ]),
  ],
  [
    "conflict",
    state("A conflict, sent back and resolved", CONFLICT, [
      undefined,
      TESTED,
      REVIEWED,
      {
        stage: "deliver",
        visit: 1,
        startedAt: minutesAgo(11),
        delivery: {
          repository: REPO,
          branch: "ofs/t-pull3",
          base: "main",
          syncs: [
            {
              at: minutesAgo(11),
              outcome: "conflict",
              base: "main",
              target: "e41c09a7d1e2f3",
              conflicts: CONFLICT_FILES,
              conflictCount: 2,
              overlapCount: 0,
              durationMs: 1000,
            },
          ],
          artifacts: [],
        },
      },
      undefined,
      { ...delivered("t-pull3", 6), visit: 2 },
      {
        stage: "review",
        visit: 2,
        startedAt: minutesAgo(1),
        review: {
          round: 2,
          tier: "high",
          tierReasons: ["a merge was resolved by hand"],
          reviewer: { adapter: "codex", model: "gpt-terra" },
          criteria: [],
          findings: [],
        },
      },
    ]),
  ],
  [
    "review-loop",
    withEditor(
      state("Review round 2, with findings, and a review skipped", LOOP, [
        undefined,
        TESTED,
        {
          ...REVIEWED,
          review: {
            round: 1,
            tier: "high",
            tierReasons: [
              "rule 1 (high) matched: package.json matches package.json",
            ],
            reviewer: {
              adapter: "codex",
              model: "gpt-5.6-luna",
              escalated: true,
            },
            verdict: "changes_requested",
            corrected: true,
            criteria: [
              {
                id: "C1",
                met: true,
                evidence: "jobs/index.ts builds the index at 02:00.",
              },
              {
                id: "C2",
                met: false,
                evidence: "No test swaps the two indexes.",
              },
            ],
            findings: [
              {
                file: "src/jobs/index.ts",
                line: 42,
                severity: "high",
                description:
                  "The old index is deleted before the new one is whole. A search between the two finds nothing.",
                blocks: "criterion",
              },
              {
                file: "src/search/swap.ts",
                line: 118,
                severity: "medium",
                description: "The swap is not covered by a test.",
                blocks: "none",
              },
              {
                file: "docs/search.md",
                line: 12,
                severity: "low",
                description: "The page still names the old job.",
                blocks: "none",
              },
            ],
            postFailed: {
              cause: "no-pull-request",
              reason: "the task has no pull request yet",
            },
          },
        },
        undefined,
        {
          stage: "review",
          visit: 2,
          startedAt: minutesAgo(8),
          review: {
            ...REVIEWED.review,
            round: 2,
            tierReasons: REVIEWED.review?.tierReasons ?? [],
            criteria: [],
            findings: [],
          },
        },
        {
          stage: "review",
          visit: 3,
          startedAt: minutesAgo(5),
          review: {
            round: 3,
            tier: "low",
            tierReasons: [
              "rule 2 (low) matched: docs/search.md matches docs/**",
            ],
            skipped:
              "The change since the last review is of low risk: documents only.",
            criteria: [],
            findings: [],
          },
        },
      ]),
      LOOP.id,
      [
        { file: "src/jobs/index.ts", line: 42 },
        {
          file: "src/search/swap.ts",
          why: "The task's workspace has no such file now.",
        },
      ],
    ),
  ],
  [
    "landing",
    state("Waiting to land: in the merge queue", LANDING, [
      undefined,
      TESTED_EARLY,
      REVIEWED_EARLY,
      delivered("t-land1", 41),
      undefined,
      waiting(),
    ]),
  ],
  [
    "command-ran",
    state("A command stage that ran once", RAN, [undefined, TESTED]),
  ],
  [
    "landing-failed",
    state("A landing that failed: the gate is open again", LAND_FAILED, [
      undefined,
      TESTED,
      REVIEWED,
      delivered("t-land2", 11),
      undefined,
      {
        stage: "land",
        visit: 1,
        startedAt: minutesAgo(8),
        command: {
          command: "node factory/land/queue.mjs",
          runs: [
            run(1, 8),
            run(2, 6),
            run(3, 4, { exitCode: 0, result: "success" }),
          ],
          committed: false,
        },
      },
    ]),
  ],
  [
    "course-long",
    state("Long text in what the stages did", LONG_TASK, [
      {
        ...REVIEWED,
        review: {
          round: 1,
          tier: UNBROKEN,
          tierReasons: [LONG, LONG],
          reviewer: { adapter: UNBROKEN, model: UNBROKEN },
          verdict: "changes_requested",
          criteria: [{ id: UNBROKEN, met: false, evidence: LONG }],
          findings: [
            {
              file: UNBROKEN,
              line: 120_456,
              severity: "critical",
              description: `${LONG} ${UNBROKEN}`,
              blocks: LONG,
            },
          ],
          postFailed: { cause: "refused", reason: LONG },
        },
      },
      {
        stage: "deliver",
        visit: 1,
        startedAt: minutesAgo(11),
        delivery: {
          repository: UNBROKEN,
          branch: UNBROKEN,
          base: UNBROKEN,
          syncs: [
            {
              at: minutesAgo(11),
              outcome: "conflict",
              base: UNBROKEN,
              conflicts: [UNBROKEN, `src/${UNBROKEN}`, LONG, "a.ts"],
              conflictCount: 64,
              overlapCount: 0,
            },
          ],
          failed: { at: minutesAgo(10), cause: UNBROKEN, reason: LONG },
          artifacts: [],
        },
      },
      {
        ...long,
        visit: 2,
        delivery: {
          ...long.delivery,
          repository: UNBROKEN,
          artifacts: [
            {
              name: UNBROKEN,
              kind: "document",
              published: false,
              reason: LONG,
            },
          ],
          syncs: [
            {
              at: minutesAgo(10),
              outcome: "refused",
              base: UNBROKEN,
              conflicts: [],
              conflictCount: 0,
              overlapCount: 0,
              reason: LONG,
            },
          ],
        },
      },
      {
        ...waiting({ note: LONG, maxRuns: 400, noLimit: true }),
        startedAt: minutesAgo(9),
        command: {
          command: UNBROKEN,
          runs: Array.from({ length: 40 }, (_, at) =>
            run(at + 1, 9, {
              ...(at === 39 && { reason: LONG }),
              result: at === 20 ? "fail" : "retry",
            }),
          ),
          wait: {
            at: minutesAgo(1),
            intervalSeconds: 300,
            dueAt: minutesAgo(-4),
            firstStartedAt: minutesAgo(9),
            maxRuns: 400,
            note: LONG,
          },
          committed: false,
        },
      },
    ]),
  ],
];
