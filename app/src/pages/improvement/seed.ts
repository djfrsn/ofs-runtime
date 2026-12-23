/**
 * Made-up answers of `/api/improve` and of a proposal, for each state of the page: what the
 * workbench and the tests draw. Every name in them is made up.
 */
import type {
  ImprovePatternView,
  ImproveProposalResponse,
  ImproveProposalRowView,
  ImproveResponse,
} from "../../../../src/ui/server/api-types.ts";
import {
  madeUpId,
  madeUpOverview,
  minutesAgo,
  madeUpCard,
} from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";

/** The first factory of the made-up server, which the page is opened in. */
const NAME = "storefront";
export const FACTORY = { id: madeUpId(NAME, 0), name: NAME };

const HOUR = 60;
const DAY = 24 * HOUR;

const LONG =
  "storefront-checkout-and-payments-for-every-region-and-every-currency-with-a-name-that-does-not-fit";

function pattern(
  id: string,
  label: string,
  other: Partial<ImprovePatternView> = {},
): ImprovePatternView {
  return {
    id,
    label,
    kind: "check-failed",
    stage: "implement",
    worker: "implementer",
    signals: 3,
    tasks: 3,
    taskIds: ["t-k3m9qa", "t-p7wd2c", "t-x4hn8s"],
    candidate: true,
    why: "threshold",
    openProposals: [],
    firstAt: minutesAgo(6 * DAY),
    lastAt: minutesAgo(3 * HOUR),
    ...other,
  };
}

function row(
  id: string,
  other: Partial<ImproveProposalRowView> = {},
): ImproveProposalRowView {
  return {
    id,
    state: "open",
    pattern: { id: "p-1a2b3c4d", label: "check failed: tests" },
    createdAt: minutesAgo(12),
    where: {
      kind: "branch",
      repository: "storefront",
      branch: `ofs/improve-${id}`,
      base: "1f0a9c3e2b7d",
      commit: "4be1c0d2a9f1",
    },
    cost: "$0.0463",
    summary: "Tell the implementer to run the tests before it finishes.",
    evidence: { signals: 3, tasks: 3 },
    ...other,
  };
}

const ROLLUP = pattern("p-5e6f7a8b", "permission denied, every kind together", {
  kind: "permission-denied",
  signals: 6,
  tasks: 4,
  why: "rollup",
  rollup: {
    members: 3,
    top: [
      {
        id: "p-9f8e7d6c",
        label: "permission denied: tool Read, outside the workspace",
        count: 2,
      },
      { id: "p-0c1d2e3f", label: "permission denied: git push", count: 2 },
      { id: "p-7a7b7c7d", label: "permission denied: cat", count: 2 },
    ],
  },
  proposeCommand: "ofs improve --pattern p-5e6f7a8b --factory storefront",
});

const PROPOSED = pattern("p-1a2b3c4d", "check failed: tests", {
  openProposals: ["p-1a2b3c4d-1"],
});

const UNDER = pattern("p-9f8e7d6c", "permission denied: git push", {
  kind: "permission-denied",
  signals: 2,
  tasks: 2,
  candidate: false,
  lastAt: minutesAgo(2 * DAY),
});

const OPEN = row("p-1a2b3c4d-1");
const SECOND = row("p-3c3d3e3f-1", {
  pattern: { id: "p-3c3d3e3f", label: "sent back to spec" },
  createdAt: minutesAgo(26 * HOUR),
  summary: "Ask for the acceptance criteria in the spec before work starts.",
  evidence: { signals: 5, tasks: 4 },
  cost: "not reported",
});
const MERGED = row("p-4d4e4f4a-1", {
  state: "merged",
  pattern: { id: "p-4d4e4f4a", label: "visit limit reached" },
  createdAt: minutesAgo(3 * DAY),
  summary: "Ask for changes once, with every finding in one answer.",
});
const DISMISSED = row("p-6a6b6c6d-1", {
  state: "dismissed",
  pattern: { id: "p-6a6b6c6d", label: "cancelled" },
  createdAt: minutesAgo(5 * DAY),
  where: { kind: "patch", file: "proposal.patch" },
  summary: "Name the owner of a cancelled task in the triage prompt.",
  cost: "not reported",
});
const REFUSED = row("p-8e8f8a8b-1", {
  state: "refused",
  pattern: { id: "p-8e8f8a8b", label: "permission denied: git push" },
  createdAt: minutesAgo(9 * DAY),
  where: { kind: "none" },
  summary: "",
});

function report(other: Partial<ImproveResponse> = {}): ImproveResponse {
  return {
    now: minutesAgo(0),
    factories: [FACTORY],
    factory: FACTORY,
    settings: { minSignals: 3, minTasks: 2 },
    candidateRule:
      "A pattern is a candidate with at least 3 signals from 2 different tasks (x-ofs.improve).",
    signals: 11,
    excluded: { used: 3, beforeSince: 0, otherTasks: 0 },
    patterns: [ROLLUP, PROPOSED, UNDER],
    proposals: [OPEN, SECOND, MERGED, DISMISSED, REFUSED],
    ...other,
  };
}

function proposal(
  of: ImproveProposalRowView,
  other: Partial<ImproveProposalResponse> = {},
): ImproveProposalResponse {
  return {
    now: minutesAgo(0),
    factory: FACTORY,
    proposal: of,
    summary: `${of.summary}\n\nThree tasks ended with the tests failing after the implementer had said it was done. The worker's instructions did not ask for a run of the tests.`,
    by: "release-desk",
    channel: "cli",
    interactive: true,
    session: {
      worker: "foreman",
      adapter: "claude-code",
      model: "made-up-model",
      maxTurns: 3,
    },
    changes: [
      {
        file: "workers/implementer/worker.md",
        why: "The instructions now end with a run of the tests.",
        prevents: "a check that fails on work reported as done",
      },
    ],
    files: ["workers/implementer/worker.md"],
    events: [
      { eventId: "e-000041", taskId: "t-k3m9qa" },
      { eventId: "e-000067", taskId: "t-p7wd2c" },
      { eventId: "e-000102", taskId: "t-x4hn8s" },
    ],
    bench: {
      commands: [
        "ofs bench core --factory storefront --out bench-current-core.md",
        "ofs register worktree/factory",
        "ofs bench core --factory worktree/factory --out bench-proposed-core.md",
        "ofs unregister worktree/factory",
      ],
    },
    recordFolder: `factories/${FACTORY.id}/improve/${of.id}`,
    refusals: [],
    ...other,
  };
}

/** How its diff is read, for a proposal on a branch. */
const onBranch = (of: ImproveProposalRowView) => ({
  diffCommand: `git diff 1f0a9c3e2b7d...ofs/improve-${of.id}`,
  diffIn: "repository" as const,
});

/** How it is turned down, for one that is open. */
const answerable = (of: ImproveProposalRowView) => ({
  ...onBranch(of),
  dismissCommand: `ofs improve dismiss ${of.id} --factory storefront`,
});

const path = `/api/improve?factory=${encodeURIComponent(FACTORY.id)}`;
const proposalPath = (id: string) =>
  `/api/improve/proposal/${encodeURIComponent(id)}?factory=${encodeURIComponent(FACTORY.id)}`;

/** The frame's own answer, with this factory first, so the address of the state is this page's. */
const overview = madeUpOverview({
  factories: [madeUpCard(NAME, 0), madeUpCard("docs-site", 1)],
  registered: 2,
});

const RECORDS: [string, ImproveProposalResponse][] = [
  [proposalPath(OPEN.id), proposal(OPEN, answerable(OPEN))],
  [
    proposalPath(SECOND.id),
    proposal(SECOND, {
      ...answerable(SECOND),
      interactive: false,
      bench: { commands: [], note: "This factory has no benchmark suite." },
    }),
  ],
  [proposalPath(MERGED.id), proposal(MERGED, onBranch(MERGED))],
  [
    proposalPath(DISMISSED.id),
    proposal(DISMISSED, {
      diffCommand: "cat proposal.patch",
      diffIn: "record",
      dismissed: {
        at: minutesAgo(4 * DAY),
        by: "release-desk",
        reason: "applied",
      },
    }),
  ],
  [
    proposalPath(REFUSED.id),
    proposal(REFUSED, {
      summary: "",
      changes: [],
      files: [],
      bench: { commands: [] },
      refusals: [
        {
          turn: 1,
          rule: "permission",
          message: "the change would allow git push for the implementer",
        },
        {
          turn: 2,
          rule: "permission",
          message: "the change would allow git push for every worker",
        },
      ],
    }),
  ],
];

function state(
  name: string,
  answer: ImproveResponse,
  other: Partial<PageState> = {},
): PageState {
  return {
    name,
    overview,
    answers: new Map<string, object>([[path, answer], ...RECORDS]),
    ...other,
  };
}

const many = Array.from({ length: 50 }, (_, at) =>
  row(`p-${(at + 1).toString(16).padStart(8, "0")}-1`, {
    state: at < 12 ? "open" : at % 3 === 0 ? "dismissed" : "merged",
    createdAt: minutesAgo((at + 1) * 47),
    summary: `Change ${at + 1}: tell the implementer to run the tests before it finishes.`,
  }),
);

const manyPatterns = Array.from({ length: 23 }, (_, at) =>
  pattern(
    `p-${(at + 101).toString(16).padStart(8, "0")}`,
    `check failed: suite ${at + 1}`,
    {
      candidate: at < 4,
      signals: at < 4 ? 9 - at : 2,
      tasks: at < 4 ? 5 : 1,
      ...(at < 4 && {
        proposeCommand: `ofs improve --pattern p-${(at + 101).toString(16).padStart(8, "0")} --factory storefront`,
      }),
    },
  ),
);

const long = report({
  patterns: [
    pattern("p-5e6f7a8b", `check failed: ${LONG} ${LONG}`, {
      stage: LONG,
      worker: LONG,
      proposeCommand: `ofs improve --pattern p-5e6f7a8b --factory ${LONG}`,
    }),
  ],
  proposals: [
    row("p-1a2b3c4d-1", {
      summary: `Tell the implementer of ${LONG} to run every test of ${LONG} before it finishes.`,
      pattern: { id: "p-1a2b3c4d", label: `check failed: ${LONG}` },
      where: {
        kind: "branch",
        repository: LONG,
        branch: `ofs/improve-${LONG}`,
        base: "1f0a9c3e2b7d",
        commit: "4be1c0d2a9f1",
      },
    }),
  ],
});

/** A server of another version: no evidence on a row, a state and a place this page does not know. */
function fieldsAbsent() {
  const { evidence: _, ...bare } = OPEN;
  const other = {
    ...MERGED,
    state: "superseded",
    where: { kind: "forge" },
    createdAt: "",
  };
  return { ...report({ patterns: [UNDER] }), proposals: [bare, other] };
}

export const IMPROVEMENT_STATES = {
  "to-review": state("Proposals to review", report()),
  "proposal-open": state("A proposal open", report(), {
    at: `improvement?proposal=${OPEN.id}`,
  }),
  "proposal-refused": state("A refused proposal open", report(), {
    at: `improvement?proposal=${REFUSED.id}`,
  }),
  "proposal-dismissed": state("A dismissed proposal open", report(), {
    at: `improvement?proposal=${DISMISSED.id}`,
  }),
  "proposal-missing": state(
    "A proposal whose record cannot be read",
    report({ proposals: [row("p-0a0b0c0d-1"), ...report().proposals] }),
    { at: "improvement?proposal=p-0a0b0c0d-1" },
  ),
  "pattern-open": state("A pattern open", report(), {
    at: `improvement?pattern=${ROLLUP.id}`,
  }),
  "nothing-to-review": state(
    "Nothing to review",
    report({ proposals: [MERGED, DISMISSED, REFUSED] }),
  ),
  empty: state(
    "Nothing in the log yet",
    report({
      signals: 0,
      excluded: { used: 0, beforeSince: 0, otherTasks: 0 },
      patterns: [],
      proposals: [],
    }),
  ),
  many: state(
    "Fifty proposals and many patterns",
    report({ proposals: many, patterns: manyPatterns, signals: 64 }),
  ),
  "files-unreadable": state(
    "A factory whose files cannot be read",
    report({
      problem:
        "factory.yaml: line 12: x-ofs.improve.minSignals is not a number",
    }),
  ),
  "cannot-be-read": state(
    "A factory whose state cannot be read",
    report({
      signals: 0,
      patterns: [],
      proposals: [],
      unreadable: {
        kind: "schema",
        message: "its state was written by a newer version of the runtime",
      },
    }),
  ),
  "long-names": state("Long names", long),
  "fields-absent": {
    name: "A server that does not say everything",
    overview,
    answers: new Map<string, object>([[path, fieldsAbsent()], ...RECORDS]),
  },
  loading: state("Loading", report(), { server: "not yet" }),
  unavailable: state("Unavailable", report(), { server: "no" }),
} satisfies Record<string, PageState>;
