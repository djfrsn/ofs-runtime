/** The states of the Scorers page, each at `/workbench/shell?state=scorers/<id>`. */
import type { MeasureResponse } from "../../../../src/ui/server/api-types.ts";
import type { PageBench, PageState } from "../bench.ts";
import { DRAFT_STATES } from "./draft-seed.ts";
import {
  LABEL_REFUSED,
  LABELLED,
  WALK,
  WALK_DONE,
  WALK_LONG,
  WALK_NOTHING,
  WALK_TOO_FEW,
  walkState,
} from "./label-seed.ts";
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
    at: `scorers/${encodeURIComponent(scorer)}`,
  }),
});

export const BENCH: PageBench = new Map([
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
  [
    "label",
    walkState("The label walk", WALK, {
      act: { status: 200, says: LABELLED },
    }),
  ],
  [
    "label-agrees",
    walkState("The label walk, a judge that agrees", WALK, {
      act: {
        status: 200,
        says: {
          ...LABELLED,
          agrees: true,
          judge: { ...LABELLED.judge, label: "solid", score: 1, passed: true },
        },
      },
    }),
  ],
  [
    "label-sending",
    walkState("The label walk, a label not answered yet", WALK, {
      act: { status: "never" as const },
    }),
  ],
  [
    "label-refused",
    walkState("The label walk, a label the server refuses", WALK, {
      act: { status: 422, says: LABEL_REFUSED },
    }),
  ],
  [
    "label-read-only",
    walkState("The label walk on a control room that only reads", WALK, {
      nobody: true,
    }),
  ],
  ["label-done", walkState("The label walk, every sample labelled", WALK_DONE)],
  [
    "label-too-few",
    walkState("The label walk, fewer verdicts than it needs", WALK_TOO_FEW),
  ],
  ["label-nothing", walkState("The label walk, no verdict", WALK_NOTHING)],
  ["label-long", walkState("The label walk, long text", WALK_LONG)],
  ["label-unknown", walkState("The label walk of no scorer", undefined)],
  ...DRAFT_STATES,
  ["cannot-be-read", state("An answer that cannot be read", {})],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
