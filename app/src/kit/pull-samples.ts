/** The pull requests the workbench's sections and the tests draw: one of each state. Made up. */
import type {
  CheckLook,
  PullState,
  ShownCheck,
  ShownChecks,
  ShownPull,
} from "./pull-mark.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const WORDS = {
  fail: "Failed",
  run: "Running",
  none: "Stopped",
  wait: "Queued",
  ok: "Passed",
} satisfies Record<CheckLook, string>;

const check = (name: string, look: CheckLook, time = ""): ShownCheck => ({
  id: name,
  name,
  look,
  word: WORDS[look],
  time,
});

const checksOf = (...list: readonly ShownCheck[]): ShownChecks => ({ list });

export const WAITING = checksOf(
  check("lint", "wait"),
  check("unit-tests", "wait"),
  check("browser", "wait"),
  check("build", "wait"),
);

export const RUNNING = checksOf(
  check("lint", "ok", "18s"),
  check("unit-tests", "ok", "2m 04s"),
  check("browser", "run", "1m 12s"),
  check("build", "wait"),
);

export const FAILED = checksOf(
  check("browser", "fail", "3m 40s"),
  check("lint", "ok", "18s"),
  check("unit-tests", "ok", "2m 04s"),
  check("build", "ok", "51s"),
);

export const PASSED = checksOf(
  check("lint", "ok", "18s"),
  check("unit-tests", "ok", "2m 04s"),
  check("browser", "ok", "3m 31s"),
  check("build", "ok", "51s"),
);

export const TWO = checksOf(
  check("lint", "ok", "18s"),
  check("build", "ok", "51s"),
);

export const THIRTEEN = checksOf(
  ...Array.from({ length: 13 }, (_, at) =>
    check(`unit-tests-${at + 1}`, at === 4 ? "fail" : "ok", `${at + 20}s`),
  ),
);

/** One skipped, which is listed and not counted, and two of which nothing was read. */
export const PARTLY: ShownChecks = {
  list: [
    ...TWO.list,
    { ...check("deploy-preview", "none"), word: "Skipped", skipped: true },
  ],
  unread: 2,
};

const CHECKS = {
  draft: undefined,
  open: undefined,
  running: RUNNING,
  failed: FAILED,
  ready: PASSED,
  merged: PASSED,
  closed: undefined,
} satisfies Record<PullState, ShownChecks | undefined>;

/** One that everything is known of. */
export const pullOf = (
  number: number,
  state: PullState,
  more: Partial<ShownPull> = {},
): ShownPull => ({
  number,
  state,
  url: `https://example.com/pull/${number}`,
  title: "Limit the items of one checkout",
  head: "ofs/checkout-limits",
  base: "main",
  size: { added: 412, removed: 38, files: 12 },
  checks: CHECKS[state],
  ...more,
});

/** One of each state, as the design names them. */
export const EACH_PULL: readonly ShownPull[] = [
  pullOf(141, "draft"),
  pullOf(142, "open"),
  pullOf(143, "running"),
  pullOf(144, "failed"),
  pullOf(145, "ready"),
  pullOf(146, "merged"),
  pullOf(147, "closed"),
];

export const LONG_PULL = pullOf(1_234_567, "failed", {
  title: LONG,
  head: UNBROKEN,
  base: UNBROKEN,
  size: { added: 123_456, removed: 98_765, files: 4_321 },
  checks: {
    list: [{ ...check(UNBROKEN, "fail", "11h 04m") }, ...THIRTEEN.list],
  },
  age: "As of yesterday",
});
