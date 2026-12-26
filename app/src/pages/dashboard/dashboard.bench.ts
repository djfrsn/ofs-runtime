/** The Dashboard's states, each at `/workbench/shell?state=dashboard/<id>`. */
import { PLAN_WAY_STATES } from "../../plans/seed.ts";
import type { PageBench } from "../bench.ts";
import { ACTING_STATES } from "./seed-acting.ts";
import { MATCH_STATES } from "./seed-match.ts";
import { RUNNER_STATES } from "./seed-runner.ts";
import {
  CANNOT_BE_SHOWN,
  CANNOT_RUN,
  FIELDS_ABSENT,
  FILES_DO_NOT_VALIDATE,
  LONG_NAMES,
  MANY_WAITING,
  NO_FACTORY,
  NONE_MERGED,
  NOTHING_WAITING,
  NOT_A_CHECKOUT,
  ONE_FACTORY,
  ONE_FACTORY_WAITS,
  ONE_MERGED_NONE,
  ONE_OF_EACH,
  RUNNER_NOT_RUNNING,
  SIX_FACTORIES,
  WHAT_THEY_LACK,
} from "./seed.ts";

export const BENCH: PageBench = new Map([
  ["nothing-waiting", { name: "Nothing waiting", overview: NOTHING_WAITING }],
  ["one-of-each", { name: "One of each kind waiting", overview: ONE_OF_EACH }],
  ["many-waiting", { name: "Fifty waiting", overview: MANY_WAITING }],
  ["no-factory", { name: "No factory", overview: NO_FACTORY }],
  ["one-factory", { name: "One factory", overview: ONE_FACTORY }],
  [
    "one-factory-waits",
    { name: "One factory, three wait", overview: ONE_FACTORY_WAITS },
  ],
  ["six-factories", { name: "Six factories", overview: SIX_FACTORIES }],
  ["cannot-run", { name: "A factory that cannot run", overview: CANNOT_RUN }],
  [
    "what-it-lacks",
    {
      name: "What a factory lacks, row by row",
      overview: CANNOT_RUN,
      answers: WHAT_THEY_LACK,
      act: { status: 200, says: { repository: "", notes: [] } },
    },
  ],
  [
    "folder-refused",
    {
      name: "A folder that is refused",
      overview: CANNOT_RUN,
      answers: WHAT_THEY_LACK,
      act: { status: 422, says: NOT_A_CHECKOUT },
    },
  ],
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
  [
    "numbers-awaited",
    {
      name: "The numbers of 30 days are not here yet",
      overview: NOTHING_WAITING,
      awaited: ["/api/headlines"],
    },
  ],
  [
    "one-merged-none",
    {
      name: "A factory that merged nothing in 30 days",
      overview: NOTHING_WAITING,
      answers: new Map([["/api/headlines", ONE_MERGED_NONE]]),
    },
  ],
  [
    "none-merged",
    {
      name: "Nothing merged in 30 days",
      overview: NOTHING_WAITING,
      answers: new Map([["/api/headlines", NONE_MERGED]]),
    },
  ],
  [
    "numbers-not-available",
    {
      name: "A server that does not say the numbers of 30 days",
      overview: NOTHING_WAITING,
      answers: new Map([["/api/headlines", {}]]),
    },
  ],
  ...MATCH_STATES,
  ...ACTING_STATES,
  ...RUNNER_STATES,
  ...PLAN_WAY_STATES,
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
