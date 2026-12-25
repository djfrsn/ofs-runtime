/** Made-up answers of the forge about one pull request, each in a state of the task's page. Every name is made up. */
import type {
  PullCheckState,
  PullCheckView,
  PullReadingView,
  TaskPullRequestsResponse,
  TaskPullRequestView,
} from "../../../../src/ui/server/api/pull-requests-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import {
  DELIVERED,
  delivered,
  PULL,
  PUSHED,
  REVIEWED,
  state,
  TESTED,
} from "./seed-course-parts.ts";

/** Before the time of the made-up answers. */
const secondsAgo = (seconds: number) =>
  new Date(Date.parse(minutesAgo(0)) - seconds * 1000).toISOString();

const OUTSIDE = "3dd1c07be2a4f5";
const LANDED = "5e8b7f10c93a62";

/** A check that began so many seconds ago and, unless it is under way, took so many. */
const check = (
  name: string,
  how: PullCheckState,
  detail: string,
  [from, took]: readonly [from: number, took: number],
  other: Partial<PullCheckView> = {},
): PullCheckView => ({
  name,
  state: how,
  required: false,
  detail,
  by: "GitHub Actions",
  startedAt: secondsAgo(from),
  ...(how !== "running" && { endedAt: secondsAgo(from - took) }),
  url: `${PULL}/checks?name=${encodeURIComponent(name)}`,
  ...other,
});

const BUILD = check("build", "passed", "CI", [200, 62]);
const TEST = check("test", "running", "Run the tests", [134, 0]);
const LINT = check("lint", "passed", "CI", [190, 18]);
const PASSED = check("test", "passed", "CI", [134, 130]);

const BODY = `## What changed

- The index is built at **night** and swapped when it is whole.
- New test: \`swap.test.ts\`, 14 cases.

See [the plan](https://example.com/plan). <script>alert(1)</script>`;

const reading = (
  checks: readonly PullCheckView[],
  other: Partial<PullReadingView> = {},
): PullReadingView => ({
  readAt: secondsAgo(4),
  title: "Build the search index at night",
  body: BODY,
  state: "open",
  commit: PUSHED,
  standing: "current",
  checks: [...checks],
  unread: 0,
  ...other,
});

const answered = (
  pull: Partial<TaskPullRequestView>,
  againMs?: number,
): TaskPullRequestsResponse => ({
  now: minutesAgo(0),
  pulls: [{ url: PULL, number: 132, ...pull }],
  ...(againMs !== undefined && { againMs }),
});

const SOON = 12_000;
const SELDOM = 60_000;
/** While the forge is being asked. */
const ASKING = 250;

/** As the design has it: two passed, one under way. */
export const SOME_PASSED = answered(
  { reading: reading([TEST, BUILD, LINT]) },
  SOON,
);

/** A pull request whose checks passed, with what the forge says it changes. */
export const changing = (changes: NonNullable<PullReadingView["changes"]>) =>
  answered({ reading: reading([BUILD, LINT, PASSED], { changes }) }, SELDOM);

const OFFLINE = { reason: "offline", at: secondsAgo(2) } as const;

/** More than a card lists: the required ones, and the parts of two suites. */
const MANY: readonly PullCheckView[] = [
  check("test", "running", "Collect the results", [40, 0], { required: true }),
  { name: "test-windows", state: "expected", required: true },
  check("linux (3)", "failed", "Run the tests", [300, 194]),
  ...Array.from({ length: 20 }, (_, at) =>
    check(`windows (${at + 1})`, "passed", "CI", [400, 120 + at * 7]),
  ),
  check("browser", "skipped", "CI", [400, 0]),
  check("docs", "skipped", "CI", [400, 0]),
];

const one = (
  id: string,
  name: string,
  answer: TaskPullRequestsResponse,
): readonly [string, PageState] => [
  id,
  state(
    name,
    DELIVERED,
    [undefined, TESTED, REVIEWED, delivered(DELIVERED.id, 11)],
    answer,
  ),
];

/** Each state with its id in the address of the workbench. */
export const PULL_STATES: readonly (readonly [string, PageState])[] = [
  one(
    "checks-running",
    "Checks: all under way",
    answered(
      {
        reading: reading(
          [
            check("build", "running", "Install", [12, 0]),
            check("lint", "running", "Install", [11, 0]),
            {
              name: "test",
              state: "queued",
              required: false,
              detail: "CI",
              by: "GitHub Actions",
            },
          ],
          { state: "draft" },
        ),
      },
      SOON,
    ),
  ),
  one(
    "checks-failed",
    "Checks: a required one failed",
    answered(
      {
        reading: reading([
          check("test", "failed", "Run the tests", [134, 94], {
            required: true,
          }),
          check("deploy", "stopped", "Preview", [120, 9]),
          BUILD,
          LINT,
        ]),
      },
      SELDOM,
    ),
  ),
  one(
    "checks-passed",
    "Checks: all passed",
    answered({ reading: reading([BUILD, LINT, PASSED]) }, SELDOM),
  ),
  one(
    "checks-none",
    "Checks: none reported yet",
    answered({ reading: reading([], { body: "" }) }, SOON),
  ),
  one(
    "checks-older",
    "Checks: the forge answers for an older commit",
    answered(
      {
        reading: reading([], {
          commit: OUTSIDE,
          standing: "behind",
          pushed: PUSHED,
        }),
      },
      SOON,
    ),
  ),
  one(
    "checks-other",
    "Checks: of a commit the task did not push",
    answered(
      {
        reading: reading([PASSED], {
          commit: OUTSIDE,
          standing: "other",
          pushed: PUSHED,
        }),
      },
      SELDOM,
    ),
  ),
  one(
    "checks-unread",
    "Checks: never read",
    answered({ failed: { reason: "signed-out", at: secondsAgo(2) } }, SELDOM),
  ),
  one(
    "checks-stale",
    "Checks: read before the forge was out of reach",
    answered(
      {
        reading: reading([TEST, BUILD, LINT], { readAt: secondsAgo(64) }),
        failed: OFFLINE,
      },
      SOON,
    ),
  ),
  one(
    "checks-kept",
    "Checks: read some minutes ago, and being read again",
    answered(
      {
        reading: reading(
          [check("test", "running", "Run the tests", [434, 0]), BUILD, LINT],
          { readAt: secondsAgo(300) },
        ),
      },
      ASKING,
    ),
  ),
  one(
    "pull-logged",
    "A landed change before the forge has answered",
    answered({ landed: { commit: LANDED } }, ASKING),
  ),
  one(
    "checks-many",
    "Checks: more than fifteen",
    answered({ reading: reading(MANY) }, SOON),
  ),
  one(
    "pull-merged",
    "A pull request that was merged",
    answered({ reading: reading([BUILD, LINT, PASSED], { state: "merged" }) }),
  ),
  one(
    "pull-closed",
    "A pull request that was closed",
    answered({ reading: reading([BUILD, LINT, PASSED], { state: "closed" }) }),
  ),
  one(
    "pull-landed",
    "A change the runtime landed with its own push",
    answered({
      reading: reading([BUILD, LINT, PASSED], { state: "closed" }),
      landed: { commit: LANDED },
    }),
  ),
];
