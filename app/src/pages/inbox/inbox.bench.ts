/** The Inbox's states, each at `/workbench/shell?state=inbox/<id>`. */
import type { PageBench } from "../bench.ts";
import { ACTING_STATES } from "./seed-acting.ts";
import { VERSION_STATES } from "./seed-version.ts";
import {
  FIELDS_ABSENT,
  LONG_TEXT,
  NO_MATCH,
  NO_MATCH_OPEN,
  NONE_ANSWERED,
  NONE_EVER,
  NOTHING_WAITING,
  NOTHING_WAITING_OVERVIEW,
  WAITING,
} from "./seed.ts";

const HISTORY = "inbox?tab=answered";

export const BENCH: PageBench = new Map([
  ["waiting", { name: "Gates that wait", answers: WAITING }],
  ...ACTING_STATES,
  ...VERSION_STATES,
  [
    "nothing-waiting",
    {
      name: "Nothing waiting",
      answers: NOTHING_WAITING,
      overview: NOTHING_WAITING_OVERVIEW,
    },
  ],
  ["answered", { name: "The answered gates", at: HISTORY, answers: WAITING }],
  [
    "none-answered",
    {
      name: "No gate answered in the range",
      at: HISTORY,
      answers: NONE_ANSWERED,
    },
  ],
  [
    "none-ever",
    {
      name: "No gate answered yet",
      at: `${HISTORY}&range=all`,
      answers: NONE_EVER,
    },
  ],
  [
    "no-match",
    {
      name: "Filters that leave nothing",
      at: `${HISTORY}&gate=ship&by=delegate`,
      answers: NO_MATCH,
    },
  ],
  [
    "no-match-open",
    {
      name: "Filters that leave nothing waiting",
      at: "inbox?gate=spec-review",
      answers: NO_MATCH_OPEN,
    },
  ],
  ["long-text", { name: "Long text", at: HISTORY, answers: LONG_TEXT }],
  ["long-text-open", { name: "Long text, waiting", answers: LONG_TEXT }],
  [
    "fields-absent",
    {
      name: "A server that does not say everything",
      at: HISTORY,
      answers: FIELDS_ABSENT,
    },
  ],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
