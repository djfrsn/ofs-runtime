/**
 * Responses of the improve routes for the tests, shaped as the fixture home's `docs-site` answers:
 * a roll-up candidate, a candidate, a candidate with an open proposal, one pattern under the
 * thresholds, and three proposals (open, refused, dismissed). Texts hold markup on purpose.
 */
import type {
  ImprovePatternView,
  ImproveProposalResponse,
  ImproveResponse,
} from "../../../../src/ui/server/api-types.ts";

export const MARKUP = "<script>alert(1)</script>";

const FACTORIES = [
  { id: "f-1", name: "storefront" },
  { id: "f-2", name: "docs-site" },
];

function pattern(over: Partial<ImprovePatternView>): ImprovePatternView {
  return {
    id: "p-x",
    label: "a pattern",
    kind: "edge-rejected",
    signals: 3,
    tasks: 2,
    taskIds: ["t-a", "t-b"],
    candidate: true,
    openProposals: [],
    firstAt: "2026-03-06T07:00:01.000Z",
    lastAt: "2026-03-06T07:00:05.000Z",
    ...over,
  };
}

export function report(over: Partial<ImproveResponse> = {}): ImproveResponse {
  return {
    now: "2026-03-08T12:00:00.000Z",
    factories: FACTORIES,
    factory: { id: "f-2", name: "docs-site" },
    settings: { minSignals: 3, minTasks: 2 },
    candidateRule:
      "A pattern is a candidate with at least 3 signals from 2 different tasks (x-ofs.improve).",
    signals: 8,
    excluded: { used: 3, beforeSince: 0, otherTasks: 0 },
    patterns: [
      pattern({
        id: "p-roll",
        label:
          "edge answer refused, every kind together [roll-up of 2 patterns]",
        signals: 5,
        tasks: 4,
        taskIds: ["t-a", "t-b", "t-c", "t-d"],
        why: "rollup",
        rollup: {
          members: 2,
          top: [
            { id: "p-m1", label: "there is no stage rewrite", count: 3 },
            {
              id: "p-m2",
              label: `the edge answer is empty ${MARKUP}`,
              count: 2,
            },
          ],
        },
        proposeCommand: "ofs improve --pattern p-roll --factory docs-site",
      }),
      pattern({
        id: "p-limit",
        label: "visit limit reached (stage implement)",
        why: "threshold",
        openProposals: ["p-limit-2"],
      }),
      pattern({
        id: "p-under",
        label: "under the bar",
        signals: 2,
        candidate: false,
        taskIds: [],
        tasks: 0,
      }),
    ],
    proposals: [
      {
        id: "p-limit-2",
        state: "open",
        pattern: { id: "p-limit", label: "visit limit reached" },
        createdAt: "2026-03-07T16:40:00.000Z",
        where: {
          kind: "branch",
          repository: "docs-site",
          branch: "ofs/improve-p-limit-2",
          base: "fdf22cf",
          commit: "c00f371",
        },
        cost: "$0.0463",
        summary: `The review stage loops ${MARKUP}`,
      },
      {
        id: "p-limit-1",
        state: "refused",
        pattern: { id: "p-limit", label: "visit limit reached" },
        createdAt: "2026-03-07T10:15:00.000Z",
        where: {
          kind: "branch",
          repository: "docs-site",
          branch: "ofs/improve-p-limit-1",
          base: "fdf22cf",
        },
        cost: "$0.0214",
        summary: "",
      },
      {
        id: "p-plan-1",
        state: "dismissed",
        pattern: { id: "p-plan", label: "error: agent-turn" },
        createdAt: "2026-03-06T09:20:00.000Z",
        where: { kind: "patch", file: "proposal.patch" },
        cost: "not reported",
        summary: "The planner writes the plan in one message.",
      },
    ],
    ...over,
  };
}

export function openProposal(
  over: Partial<ImproveProposalResponse> = {},
): ImproveProposalResponse {
  const row = report().proposals[0];
  if (row === undefined) throw new Error("the report has no proposal");
  return {
    now: "2026-03-08T12:00:00.000Z",
    factory: { id: "f-2", name: "docs-site" },
    proposal: row,
    summary: `The review stage loops ${MARKUP}. Now it asks once.`,
    by: "human",
    channel: "cli",
    interactive: false,
    session: {
      worker: "foreman",
      adapter: "claude-code",
      model: "fixture-model",
      maxTurns: 3,
    },
    changes: [
      {
        file: "factory.yaml",
        why: "The review prompt asks for changes once.",
        prevents: "A task going round until the visit limit.",
      },
    ],
    files: ["factory.yaml", "workers/reviewer/worker.md"],
    events: [
      { eventId: "e-1", taskId: "t-a" },
      { eventId: "e-2", taskId: "" },
    ],
    diffCommand: "git diff fdf22cf...ofs/improve-p-limit-2",
    diffIn: "repository",
    bench: {
      commands: [
        "ofs bench smoke --factory docs-site --out bench-current-smoke.md",
        "ofs bench smoke --factory worktree --out bench-proposed-smoke.md",
      ],
    },
    recordFolder: "factories/docs-site-00000002/improve/p-limit-2",
    dismissCommand: "ofs improve dismiss p-limit-2 --factory docs-site",
    refusals: [],
    ...over,
  };
}

export function refusedProposal(): ImproveProposalResponse {
  const row = report().proposals[1];
  if (row === undefined) throw new Error("the report has no refused proposal");
  const base = openProposal({
    proposal: row,
    summary: "",
    changes: [],
    files: [],
    events: [],
    bench: { commands: [], note: "refused: no proposal to compare" },
    refusals: [
      {
        turn: 1,
        rule: "limit",
        message:
          "the effective maxVisits goes from 5 to 8; a proposal may only lower it",
      },
      {
        turn: 2,
        rule: "path",
        message: `a proposal may not change a scorer ${MARKUP}`,
      },
    ],
  });
  const {
    diffCommand: _command,
    diffIn: _in,
    dismissCommand: _dismiss,
    ...rest
  } = base;
  return rest;
}
