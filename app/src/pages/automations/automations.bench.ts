/** The states of the Automations page, each at `/workbench/shell?state=automations/<id>`. */
import type {
  AutomationPollsResponse,
  AutomationsResponse,
} from "../../../../src/ui/server/api/automations-types.ts";
import type { PageBench, PageState } from "../bench.ts";
import { automationPath, automationsPath } from "./reads.ts";
import {
  LIST,
  LONG_NAME,
  LONG_NAMES,
  NO_RUNNER,
  NONE,
  NOT_READ,
  ONE,
  ONE_FAILING,
  ONE_LONG,
  ONE_MORE,
  ONE_NEVER,
  ONE_NO_RUNNER,
  ONE_OLDER,
  ONE_SCHEDULE,
  SHOP,
} from "./seed.ts";

const list = (
  name: string,
  answer: Partial<AutomationsResponse>,
): PageState => ({
  name,
  answers: new Map([[automationsPath(SHOP.id), answer]]),
});

/** One automation: the list answers too, since the path in the top bar reads its name from it. */
const one = (
  name: string,
  automation: string,
  answer: AutomationPollsResponse | undefined,
  all: AutomationsResponse = LIST,
): PageState => ({
  name,
  at: `automations/${encodeURIComponent(automation)}`,
  answers: new Map<string, object>([
    [automationsPath(SHOP.id), all],
    ...(answer === undefined
      ? []
      : ([[automationPath(SHOP.id, automation), answer]] as const)),
  ]),
});

export const BENCH: PageBench = new Map([
  ["five", list("Five automations", LIST)],
  ["no-runner", list("No runner", NO_RUNNER)],
  ["none", list("No automation", NONE)],
  ["not-read", list("Files that cannot be read", NOT_READ)],
  ["long-names", list("Long names", LONG_NAMES)],
  ["one", one("One poll", "issues", ONE)],
  [
    "one-more",
    {
      ...one("One poll, more polls kept than shown", "issues", ONE_MORE),
      answers: new Map<string, object>([
        [automationsPath(SHOP.id), LIST],
        [automationPath(SHOP.id, "issues"), ONE_MORE],
        [automationPath(SHOP.id, "issues", 60), ONE_OLDER],
      ]),
    },
  ],
  ["one-never", one("One poll that never polled", "reviews", ONE_NEVER)],
  ["one-failing", one("One poll that keeps failing", "reviews", ONE_FAILING)],
  [
    "one-schedule",
    one("One that nothing fires", "nightly-scoring", ONE_SCHEDULE),
  ],
  [
    "one-no-runner",
    one("One poll, no runner", "issues", ONE_NO_RUNNER, NO_RUNNER),
  ],
  [
    "one-long-names",
    one("One poll, long names", LONG_NAME, ONE_LONG, LONG_NAMES),
  ],
  [
    "one-unknown",
    one("An automation the factory does not have", "no-such", undefined),
  ],
  [
    "new",
    {
      ...list("The form of a new automation", LIST),
      at: "automations/new/automation",
    },
  ],
  ["cannot-be-read", list("An answer that cannot be read", {})],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
