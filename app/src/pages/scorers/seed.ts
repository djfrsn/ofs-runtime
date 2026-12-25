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

/** A week with its grades, as a validated scorer has it. */
type FullWeek = Required<ScorerWeekView>;

/** Twelve weeks that end with the made-up day, each with these verdicts: passed of how many. */
const weeksOf = (
  counts: readonly (readonly [passed: number, verdicts: number])[],
): FullWeek[] =>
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

const sum = (weeks: readonly FullWeek[], of: "verdicts" | "passed" | "tasks") =>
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

/** As the server answers: the grades are there only when it is validated. */
const scorer = (
  slug: string,
  name: string,
  weekly: FullWeek[],
  other: Partial<ScorerRowView> = {},
): ScorerRowView => {
  const verdicts = sum(weekly, "verdicts");
  const passed = sum(weekly, "passed");
  const counts = {
    factory: SHOP,
    slug,
    name,
    minSamples: 20,
    minAgreement: 0.8,
    labelled: 0,
    graded: sum(weekly, "tasks"),
    cost: {
      judgeCalls: verdicts,
      usd: verdicts === 0 ? null : verdicts * 0.041,
      estimatedUsd: null,
      notReported: 0,
      average: verdicts === 0 ? null : { usd: 0.041, estimated: false },
    },
    rubricUnclear: false,
    config: config(),
  };
  if (other.validated !== true)
    return {
      ...counts,
      validated: false,
      reason:
        "no agreement record yet: label the tasks it graded in the control room",
      weekly: weekly.map(({ from, verdicts: given, tasks }) => ({
        from,
        verdicts: given,
        tasks,
      })),
      ...other,
    };
  return {
    ...counts,
    validated: true,
    grades: {
      verdicts,
      passed,
      passRate: verdicts === 0 ? null : passed / verdicts,
      last: TEN,
    },
    weekly,
    ...other,
  };
};

const PR_QUALITY = scorer("pr-quality", "PR quality", RISING, {
  validated: true,
  labelled: 24,
  agreement: {
    n: 24,
    failed: { n: 10, agreed: 8 },
    passed: { n: 14, agreed: 13 },
    agreement: 0.83,
    kappa: 0.71,
    models: [{ model: "judge-large", n: 24 }],
    computedAt: minutesAgo(3 * DAY),
  },
  sameTwice: { same: 9, n: 10, of: 10 },
});

const TESTS_RUN = scorer("tests-run", "Tests run", LEVEL, {
  reason: "you agree on 5 of 10 tasks the judge failed, and 80% is needed",
  labelled: 20,
  agreement: {
    n: 20,
    failed: { n: 10, agreed: 5 },
    passed: { n: 10, agreed: 10 },
    agreement: 0.7,
    kappa: null,
    models: [{ model: "judge-large", n: 20 }],
    computedAt: minutesAgo(9 * DAY),
  },
  sameTwice: { same: 6, n: 10, of: 10 },
  rubricUnclear: true,
  config: config({
    description: "Whether the change ran the tests it should have.",
    target: { kind: "stages", names: ["implement", "review"] },
    samplingRate: 50,
  }),
});

const TRIAGE_CLARITY = scorer("triage-clarity", "Triage clarity", FALLING, {
  labelled: 14,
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
    RISING.map(() => [0, scorers.some(({ graded }) => graded > 0) ? 31 : 0]),
  ).map(({ from, verdicts }) => ({ from, tasks: verdicts })),
  ...other,
});

export const THREE = answer([PR_QUALITY, TESTS_RUN, TRIAGE_CLARITY]);

export const NONE = answer([]);

/** Declared in the factory's files and never run: no verdict, no week, no record. */
export const NEVER_SCORED = answer([
  scorer("pr-quality", "PR quality", weeksOf(RISING.map(() => [0, 0]))),
]);

const LONG_SLUG = `scorer-${UNBROKEN}`;

export const LONG_NAMES = answer([
  scorer(
    LONG_SLUG,
    `Scorer with a name that does not fit ${UNBROKEN}`,
    RISING,
    {
      validated: true,
      grades: {
        verdicts: 1,
        passed: 1,
        passRate: 1,
        last: [
          verdict(1, {
            label: UNBROKEN,
            target: `worker ${UNBROKEN}`,
            reason: UNBROKEN,
          }),
        ],
      },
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
  grades,
  ...row
}: ScorerRowView): ScorerRowView => ({
  ...row,
  ...(grades !== undefined && {
    grades: {
      ...grades,
      last: grades.last.map(({ title: _title, ...one }) => one),
    },
  }),
});

export const FIELDS_ABSENT: MeasureResponse = {
  now: minutesAgo(0),
  factories: [SHOP],
  scorers: [PR_QUALITY, TESTS_RUN].map(bare),
  runs: [],
};

/** Eight validated scorers: more than a chart draws, and three rows of cards. */
export const MANY = answer(
  Array.from({ length: 8 }, (_, at) =>
    scorer(
      `scorer-${at + 1}`,
      `Scorer ${at + 1}`,
      [RISING, LEVEL, FALLING][at % 3] ?? LEVEL,
      { validated: true, labelled: 20 },
    ),
  ),
);
