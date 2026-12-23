/** The Workers page's states, each at `/workbench/shell?state=workers/<id>`. */
import type { PageBench } from "../bench.ts";
import { WORKERS_STATES } from "./seed.ts";

export const BENCH: PageBench = new Map(Object.entries(WORKERS_STATES));
