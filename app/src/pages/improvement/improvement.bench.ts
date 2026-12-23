/** The Self-improvement page's states, each at `/workbench/shell?state=improvement/<id>`. */
import type { PageBench } from "../bench.ts";
import { IMPROVEMENT_STATES } from "./seed.ts";
import { ACTING_STATES } from "./seed-acting.ts";

export const BENCH: PageBench = new Map(
  Object.entries({ ...IMPROVEMENT_STATES, ...ACTING_STATES }),
);
