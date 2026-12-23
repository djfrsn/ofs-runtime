/** The Dashboard's states, each at `/workbench/shell?state=dashboard/<id>`. */
import type { PageBench } from "../bench.ts";
import { RUNNER_STATES } from "./seed-runner.ts";
import {
  CANNOT_BE_SHOWN,
  CANNOT_RUN,
  FIELDS_ABSENT,
  FILES_DO_NOT_VALIDATE,
  LONG_NAMES,
  MANY_WAITING,
  NO_FACTORY,
  NOTHING_WAITING,
  ONE_FACTORY,
  ONE_OF_EACH,
  RUNNER_NOT_RUNNING,
  SIX_FACTORIES,
} from "./seed.ts";

export const BENCH: PageBench = new Map([
  ["nothing-waiting", { name: "Nothing waiting", overview: NOTHING_WAITING }],
  ["one-of-each", { name: "One of each kind waiting", overview: ONE_OF_EACH }],
  ["many-waiting", { name: "Fifty waiting", overview: MANY_WAITING }],
  ["no-factory", { name: "No factory", overview: NO_FACTORY }],
  ["one-factory", { name: "One factory", overview: ONE_FACTORY }],
  ["six-factories", { name: "Six factories", overview: SIX_FACTORIES }],
  ["cannot-run", { name: "A factory that cannot run", overview: CANNOT_RUN }],
  [
    "files-do-not-validate",
    {
      name: "A factory whose files do not validate",
      overview: FILES_DO_NOT_VALIDATE,
    },
  ],
  [
    "cannot-be-shown",
    { name: "A factory that cannot be shown", overview: CANNOT_BE_SHOWN },
  ],
  [
    "runner-not-running",
    { name: "Runner not running", overview: RUNNER_NOT_RUNNING },
  ],
  ["long-names", { name: "Long names", overview: LONG_NAMES }],
  [
    "fields-absent",
    { name: "A server that does not say everything", overview: FIELDS_ABSENT },
  ],
  ...RUNNER_STATES,
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
