/** The Self-improvement page's states, each at `/workbench/shell?state=improvement/<id>`. */
import type { PageBench } from "../bench.ts";
import { IMPROVEMENT_STATES } from "./seed.ts";
import { ACTING_STATES } from "./seed-acting.ts";
import { ASKED_STATES } from "./seed-asked.ts";
import { LOOP_STATES } from "./seed-loop.ts";
import { LOOP_LIST_STATES } from "./seed-loops.ts";
import { PLUGIN_STATES } from "./seed-plugins.ts";

export const BENCH: PageBench = new Map(
  Object.entries({
    ...IMPROVEMENT_STATES,
    ...ASKED_STATES,
    ...ACTING_STATES,
    ...PLUGIN_STATES,
    ...LOOP_STATES,
    ...LOOP_LIST_STATES,
  }),
);
