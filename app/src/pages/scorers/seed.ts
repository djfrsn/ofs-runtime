/** Made-up answers of the server for the Scorers page, one for each state. Every name is made up. */
import type {
  MeasureResponse,
  ScorerConfigView,
  ScorerRowView,
  ScorerWeekView,
  ScoreVerdictView,
} from "../../../../src/ui/server/api-types.ts";
import { madeUpId, minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";

/** The factory the made-up server opens a page of. */
export const SHOP = { id: madeUpId("storefront", 0), name: "storefront" };

const DAY = 24 * 60;

/** Twelve weeks that end with the made-up day, each with these verdicts: passed of how many. */
const weeksOf = (
  counts: readonly (readonly [passed: number, verdicts: number])[],
): ScorerWeekView[] =>
  counts.map(([passed, verdicts], week) => ({
    from: minutesAgo((counts.length - week) * 7 * DAY),
    verdicts,
    passed,
    passRate: verdicts === 0 ? null : passed / verdicts,
    // A task in ten is scored twice: once for each of two workers.
    tasks: verdicts - Math.floor(verdicts / 10),
  }));

const RISING = weeksOf([
  [18, 28],
  [20, 29],
  [19, 28],
  [22, 30],
  [21, 28],
  [23, 29],
  [22, 28],
  [24, 29],
  [23, 27],
  [24, 28],
  [23, 26],
  [24, 28],
]);

const LEVEL = weeksOf([
  [21, 24],
  [22, 25],
  [21, 24],
  [23, 25],
  [22, 24],
  [22, 24],
  [23, 25],
  [22, 24],
  [23, 25],
  [22, 24],
  [23, 25],
  [22, 24],
]);

/** A scorer that began five weeks ago: the weeks before have no verdict. */
const FALLING = weeksOf([
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
  [17, 19],
  [16, 19],
  [16, 18],
  [15, 19],
  [15, 18],
]);

const sum = (weeks: readonly ScorerWeekView[], of: "verdicts" | "passed") =>
  weeks.reduce((total, week) => total + week[of], 0);

const TITLES = [
  "Keep the cart when the session ends",
  "Checkout: raise the order limit for business accounts",
  "Show the delivery estimate before payment",
  "Gift message on the confirmation page",
  "Retry a declined card once",
];

const verdict = (
  at: number,
  other: Partial<ScoreVerdictView> = {},
): ScoreVerdictView => ({
  taskId: `t-scored${at}`,
  target: "worker implementer",
  label: "solid",
  passed: true,
  reason: "The change does what the request asks, and its checks cover it.",
  at: minutesAgo(at * 95),
  title: TITLES[at % TITLES.length] ?? "",
  ...other,
});

const TEN = Array.from({ length: 10 }, (_, at) =>
  at % 4 === 1
    ? verdict(at, {
        label: "unverified",
        passed: false,
        reason:
          "The diff changes the checkout limit, but no check runs the new branch.",
      })
    : verdict(at),
);

/** The body of a scorer's file: made up, as every answer here. */
const RUBRIC = `# Rubric

Read the request, then the change.

- **solid**: the change does what the request asks, and nothing else.
- **weak**: it does it, with something missing a reviewer would ask for.
- **wrong**: it does not do what was asked.

Say which line of the request each finding is about.
`;

const config = (other: Partial<ScorerConfigView> = {}): ScorerConfigView => ({
  description:
    "Scores every finished change for fidelity to its request, test coverage and review readiness.",
  samplingRate: 100,
  target: { kind: "workers", names: ["implementer"] },
  model: "judge-large",
  passingScore: 0.75,
  labels: [
    { value: "solid", score: 1, description: "Correct, in scope, verified." },
    {
      value: "unverified",
      score: 0.5,
      description: "Plausible, but no check shows it.",
    },
    { value: "wrong", score: 0, description: "Does not do what was asked." },
  ],
  rubricDigest: "9f2c41d07ab35e6618c0f4d2b7a9e3c5",
  minSamples: 20,
  minAgreement: 0.8,
  file: "scorers/pr-quality/scorer.md",
  rubric: RUBRIC,
  ...other,
});

const scorer = (
  slug: string,
  name: string,
  weekly: ScorerWeekView[],
  other: Partial<ScorerRowView> = {},
): ScorerRowView => {
  const verdicts = sum(weekly, "verdicts");
  const passed = sum(weekly, "passed");
  return {
    factory: SHOP,
    slug,
    name,
    validated: false,
    state:
      "no agreement record yet: label the same tasks yourself, then run ofs score agreement <scorer> --labels <file>",
    verdicts,
    passed,
    passRate: verdicts === 0 ? null : passed / verdicts,
    last: TEN,
    weekly,
    config: config(),
    ...other,
  };
};

const PR_QUALITY = scorer("pr-quality", "PR quality", RISING, {
  validated: true,
  state:
    "validated: 24 labelled pairs, 88% agreement, which meets the thresholds (20 pairs, 80%)",
  agreement: {
    n: 24,
    agreement: 0.875,
    kappa: 0.71,
    minSamples: 20,
    minAgreement: 0.8,
    computedAt: minutesAgo(3 * DAY),
  },
});

const TESTS_RUN = scorer("tests-run", "Tests run", LEVEL, {
  state:
    "not validated: 12 labelled pairs, 75% agreement, which does not meet the thresholds (20 pairs, 80%)",
  agreement: {
    n: 12,
    agreement: 0.75,
    kappa: null,
    minSamples: 20,
    minAgreement: 0.8,
    computedAt: minutesAgo(9 * DAY),
  },
  config: config({
    description: "Whether the change ran the tests it should have.",
    target: { kind: "stages", names: ["implement", "review"] },
    samplingRate: 50,
  }),
});

const TRIAGE_CLARITY = scorer("triage-clarity", "Triage clarity", FALLING, {
  config: config({
    description: "Whether the triage note says what is asked and what is not.",
    target: { kind: "task", names: [] },
    samplingRate: 25,
  }),
});

/** A scorer of another factory: the page of this one does not show it. */
const ELSEWHERE = scorer("docs-quality", "Docs quality", LEVEL, {
  factory: { id: madeUpId("docs-site", 1), name: "docs-site" },
});

const answer = (
  scorers: ScorerRowView[],
  other: Partial<MeasureResponse> = {},
): MeasureResponse => ({
  now: minutesAgo(0),
  factories: [SHOP],
  scorers: [...scorers, ELSEWHERE],
  runs: [],
  suites: [],
  tasksScored: weeksOf(
    RISING.map(() => [
      0,
      scorers.some(({ verdicts }) => verdicts > 0) ? 31 : 0,
    ]),
  ).map(({ from, verdicts }) => ({ from, tasks: verdicts })),
  ...other,
});

export const THREE = answer([PR_QUALITY, TESTS_RUN, TRIAGE_CLARITY]);

export const NONE = answer([]);

/** Declared in the factory's files and never run: no verdict, no week, no record. */
export const NEVER_SCORED = answer([
  scorer("pr-quality", "PR quality", weeksOf(RISING.map(() => [0, 0])), {
    last: [],
  }),
]);

const LONG_SLUG = `scorer-${UNBROKEN}`;

export const LONG_NAMES = answer([
  scorer(
    LONG_SLUG,
    `Scorer with a name that does not fit ${UNBROKEN}`,
    RISING,
    {
      state: `not validated: ${UNBROKEN}`,
      last: [
        verdict(1, {
          label: UNBROKEN,
          target: `worker ${UNBROKEN}`,
          reason: UNBROKEN,
        }),
      ],
      config: config({
        description: UNBROKEN,
        target: { kind: "workers", names: [UNBROKEN] },
        model: UNBROKEN,
      }),
    },
  ),
  TESTS_RUN,
]);

export const LONG_SLUG_ASKED = LONG_SLUG;

/** A server of a version that says neither the weeks nor what the files say. */
const bare = ({
  weekly: _weekly,
  config: _config,
  ...row
}: ScorerRowView): ScorerRowView => ({
  ...row,
  last: row.last.map(({ title: _title, ...one }) => one),
});

export const FIELDS_ABSENT: MeasureResponse = {
  now: minutesAgo(0),
  factories: [SHOP],
  scorers: [PR_QUALITY, TESTS_RUN].map(bare),
  runs: [],
};

/** Eight scorers: more than a chart draws, and three rows of cards. */
export const MANY = answer(
  Array.from({ length: 8 }, (_, at) =>
    scorer(
      `scorer-${at + 1}`,
      `Scorer ${at + 1}`,
      [RISING, LEVEL, FALLING][at % 3] ?? LEVEL,
    ),
  ),
);
