/** The states of the Benchmarks page, each at `/workbench/shell?state=benchmarks/<id>`. */
import type { MeasureResponse } from "../../../../src/ui/server/api-types.ts";
import type { PageBench, PageState } from "../bench.ts";
import { measurePath } from "./reads.ts";
import {
  FIELDS_ABSENT,
  LIST,
  LONG_NAMES,
  MANY,
  NO_RUN,
  NO_SUITE,
  ONE_BROKEN,
  ONE_OF_ANOTHER_FACTORY,
  ONE_RUN,
  ONE_WITH_GAPS,
  SEVEN,
  SHOP,
} from "./seed.ts";

/** A state of the list, or with `run` of the result of that run. */
const state = (
  name: string,
  answer: Partial<MeasureResponse>,
  run?: string,
): PageState => ({
  name,
  answers: new Map([[measurePath(SHOP.id, run ?? null), answer]]),
  ...(run !== undefined && {
    at: `benchmarks/${encodeURIComponent(answer.run?.suite.slug ?? "checkout")}/${run}`,
  }),
});

export const BENCHMARKS_BENCH: PageBench = new Map([
  ["runs", state("Runs", LIST)],
  [
    "second-suite",
    {
      name: "The second suite, never run",
      at: "benchmarks/smoke",
      answers: new Map([[measurePath(SHOP.id, null), LIST]]),
    },
  ],
  ["no-run", state("No run", NO_RUN)],
  ["no-suite", state("No run and no suite", NO_SUITE)],
  ["many", state("Sixty runs", MANY)],
  ["long-names", state("Long names", LONG_NAMES)],
  [
    "fields-absent",
    state("A server that does not say everything", FIELDS_ABSENT),
  ],
  ["result", state("The result of a run", ONE_RUN, "b-k3m9qa")],
  [
    "result-gaps",
    state(
      "A result with a cost not reported and a configuration that did not run",
      ONE_WITH_GAPS,
      "b-p7wd2c",
    ),
  ],
  ["result-seven", state("A result of seven configurations", SEVEN, "b-seven")],
  [
    "result-long-names",
    state("A result with long names", LONG_NAMES, "b-longnames"),
  ],
  [
    "result-unreadable",
    state("A run whose report cannot be read", ONE_BROKEN, "b-x4hn8s"),
  ],
  [
    "result-elsewhere",
    state("A run of another factory", ONE_OF_ANOTHER_FACTORY, "b-elsewhere"),
  ],
  ["cannot-be-read", state("An answer that cannot be read", {})],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
