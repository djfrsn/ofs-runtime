/** The Factory definition page's states, each at `/workbench/shell?state=definition/<id>`. */
import type { PageBench } from "../bench.ts";
import { DEFINITION_STATES } from "./seed.ts";

export const BENCH: PageBench = new Map(Object.entries(DEFINITION_STATES));
