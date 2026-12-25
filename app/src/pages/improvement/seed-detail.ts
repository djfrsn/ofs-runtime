/**
 * Made-up answers of a proposal's detail (`/api/improve/proposal/<id>/detail`): its change as
 * lines, its signals and its comparison, for the proposals of `seed.ts`. Every name is made up.
 */
import type {
  ImproveDetailResponse,
  ImproveSignalView,
} from "../../../../src/ui/server/api/improve-detail-types.ts";
import { minutesAgo } from "../../data/made-up.ts";

type ImproveFileChangeView = Extract<
  ImproveDetailResponse["change"],
  { kind: "lines" }
>["files"][number];

const HOUR = 60;
const DAY = 24 * HOUR;

const LONG_LINE =
  "- Before you say that the work is done, run every test of the repository, every check of the stage and every linter that the repository names, and read what each of them printed to its end.";

const WORKER: ImproveFileChangeView = {
  name: "workers/implementer/worker.md",
  change: "changed",
  added: 4,
  removed: 1,
  binary: false,
  hunks: [
    {
      header: "@@ -12,3 +12,6 @@ ## Before you finish",
      lines: [
        { kind: "same", before: 12, after: 12, text: "## Before you finish" },
        {
          kind: "removed",
          before: 13,
          text: "- Say that you are done when the change is made.",
        },
        {
          kind: "added",
          after: 13,
          text: "- Run the tests of what you changed before you finish.",
        },
        {
          kind: "added",
          after: 14,
          text: "- Say that you are done only when they pass, and name the",
        },
        { kind: "added", after: 15, text: "  command you ran." },
        { kind: "added", after: 16, text: "" },
        {
          kind: "same",
          before: 14,
          after: 17,
          text: "- Keep the change to what the spec names.",
        },
      ],
    },
  ],
};

const SKILL: ImproveFileChangeView = {
  name: "skills/run-the-tests/SKILL.md",
  change: "added",
  added: 3,
  removed: 0,
  binary: false,
  hunks: [
    {
      header: "@@ -0,0 +1,3 @@",
      lines: [
        { kind: "added", after: 1, text: "# Run the tests" },
        { kind: "added", after: 2, text: "" },
        { kind: "added", after: 3, text: LONG_LINE },
      ],
    },
  ],
};

export const signal = (
  eventId: string,
  taskId: string,
  title: string,
  ago: number,
  other: Partial<ImproveSignalView> = {},
): ImproveSignalView => ({
  eventId,
  taskId,
  title,
  kind: "check-failed",
  stage: "implement",
  worker: "implementer",
  detail: "tests: exit 1",
  time: minutesAgo(ago),
  ...other,
});

const SIGNALS = [
  signal(
    "e-000041",
    "t-k3m9qa",
    "Show the delivery date in the cart",
    2 * DAY,
    {
      excerpt:
        "FAIL test/cart/delivery.test.ts > shows the date of the slowest item",
    },
  ),
  signal("e-000067", "t-p7wd2c", "Round a refund to the currency's unit", DAY),
  signal("e-000102", "t-x4hn8s", "Keep the basket after signing in", 5 * HOUR, {
    kind: "judge-failed",
    stage: "review",
    worker: "reviewer",
    detail: "tests-were-run: the answer names no test run",
  }),
];

function detail(
  other: Partial<ImproveDetailResponse> = {},
): ImproveDetailResponse {
  return {
    now: minutesAgo(0),
    change: { kind: "lines", files: [WORKER], cut: false },
    signals: SIGNALS,
    // One more is the grade of a scorer that is not validated.
    signalCount: SIGNALS.length + 1,
    hiddenSignals: 1,
    turns: 1,
    compare: [],
    ...other,
  };
}

export const detailPath = (factory: string, id: string) =>
  `/api/improve/proposal/${encodeURIComponent(id)}/detail?factory=${encodeURIComponent(factory)}`;

/** The detail of each proposal of `seed.ts`, by its id. */
const DETAILS: [string, ImproveDetailResponse][] = [
  ["p-1a2b3c4d-1", detail()],
  [
    "p-3c3d3e3f-1",
    detail({
      change: { kind: "lines", files: [WORKER, SKILL], cut: true },
      signalCount: 6,
      turns: 2,
    }),
  ],
  [
    "p-4d4e4f4a-1",
    detail({
      compare: [
        {
          suite: "smoke",
          currentAt: minutesAgo(3 * DAY - 40),
          proposedAt: minutesAgo(3 * DAY - 25),
        },
      ],
    }),
  ],
  ["p-6a6b6c6d-1", detail({ change: { kind: "gone" } })],
  ["p-8e8f8a8b-1", detail({ change: { kind: "none" }, turns: 2 })],
];

export const detailRecords = (factory: string): [string, object][] =>
  DETAILS.map(([id, answer]) => [detailPath(factory, id), answer]);
