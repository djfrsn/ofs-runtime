/** Made-up pull requests as the server names one beside a task, one for each state. */
import type { NamedPullView } from "../../../src/ui/server/api/named-pulls-types.ts";
import { LONG, UNBROKEN } from "../kit/samples.ts";
import { minutesAgo } from "./made-up.ts";

type Checks = NonNullable<NamedPullView["checks"]>;

const passed = (name: string): Checks[number] => ({
  name,
  state: "passed",
  startedAt: minutesAgo(9),
  endedAt: minutesAgo(7),
});

const PASSED: Checks = [passed("lint"), passed("unit-tests"), passed("build")];

/** An open one with its checks, read just now. */
export const madeUpPull = (
  number: number,
  other: Partial<NamedPullView> = {},
): NamedPullView => ({
  number,
  url: `https://github.com/example-org/storefront/pull/${number}`,
  state: "open",
  at: minutesAgo(0),
  title: "Limit the items of one checkout",
  head: "ofs/checkout-limits",
  base: "main",
  changes: { files: 12, added: 412, removed: 38 },
  checks: PASSED,
  ...other,
});

export const READY = madeUpPull(145);

export const RUNNING = madeUpPull(143, {
  checks: [
    ...PASSED,
    { name: "browser", state: "running", startedAt: minutesAgo(2) },
  ],
});

export const FAILED = madeUpPull(144, {
  checks: [
    {
      name: "browser",
      state: "failed",
      startedAt: minutesAgo(9),
      endedAt: minutesAgo(5),
    },
    ...PASSED,
  ],
});

export const MERGED = madeUpPull(146, { state: "merged" });

/** What the log alone says of one: neither its title, nor its size, nor its checks. */
export const FROM_THE_LOG: NamedPullView = {
  number: 147,
  url: "https://github.com/example-org/storefront/pull/147",
  state: "draft",
  at: minutesAgo(180),
  head: "ofs/price-rounding",
};

export const LONG_PULL = madeUpPull(1_234_567, {
  title: LONG,
  head: UNBROKEN,
  base: UNBROKEN,
});
