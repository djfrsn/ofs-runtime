/** The states of the Scorers page, each at `/workbench/shell?state=scorers/<id>`. */
import type { MeasureResponse } from "../../../../src/ui/server/api-types.ts";
import type { PageBench, PageState } from "../bench.ts";
import { measurePath } from "./reads.ts";
import {
  FIELDS_ABSENT,
  LONG_NAMES,
  LONG_SLUG_ASKED,
  MANY,
  NEVER_SCORED,
  NONE,
  SHOP,
  THREE,
} from "./seed.ts";

const state = (
  name: string,
  answer: Partial<MeasureResponse>,
  scorer?: string,
): PageState => ({
  name,
  answers: new Map([[measurePath(SHOP.id), answer]]),
  ...(scorer !== undefined && {
    at: `scorers?scorer=${encodeURIComponent(scorer)}`,
  }),
});

export const SCORERS_BENCH: PageBench = new Map([
  ["three", state("Three scorers", THREE)],
  ["none", state("No scorer", NONE)],
  ["never-scored", state("A scorer that never scored", NEVER_SCORED)],
  ["many", state("Eight scorers", MANY)],
  ["long-names", state("Long names", LONG_NAMES)],
  [
    "fields-absent",
    state("A server that does not say everything", FIELDS_ABSENT),
  ],
  ["one", state("One scorer, validated", THREE, "pr-quality")],
  ["one-not-validated", state("One scorer, not validated", THREE, "tests-run")],
  [
    "one-no-record",
    state("One scorer without a record", THREE, "triage-clarity"),
  ],
  [
    "one-never-scored",
    state("One scorer that never scored", NEVER_SCORED, "pr-quality"),
  ],
  [
    "one-long-names",
    state("One scorer, long names", LONG_NAMES, LONG_SLUG_ASKED),
  ],
  [
    "one-fields-absent",
    state(
      "One scorer of a server that does not say everything",
      FIELDS_ABSENT,
      "pr-quality",
    ),
  ],
  [
    "one-unknown",
    state("A scorer the factory does not have", THREE, "no-such-scorer"),
  ],
  ["cannot-be-read", state("An answer that cannot be read", {})],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
