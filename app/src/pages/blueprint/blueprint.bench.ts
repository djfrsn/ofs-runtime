/** The Blueprint's states, each at `/workbench/shell?state=blueprint/<id>`. */
import type { PageBench } from "../bench.ts";
import { STATES } from "./seed.ts";

export const BENCH: PageBench = new Map(STATES);
