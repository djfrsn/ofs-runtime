/** The states of the Automations page, each at `/workbench/shell?state=automations/<id>`. */
import type {
  AutomationPollsResponse,
  AutomationsResponse,
} from "../../../../src/ui/server/api/automations-types.ts";
import type { AutomationAsked } from "../../../../src/app/act-automation.ts";
import type { AutomationSwitched } from "../../../../src/app/act-automation-file.ts";
import { type Session, SESSION_PATH } from "../../../../src/app/act.ts";
import type { MadeUpAct, PageBench, PageState } from "../bench.ts";
import { automationPath, automationsPath } from "./reads.ts";
import {
  DELEGATE,
  LIST,
  LIST_ASKED,
  LIST_SWITCHED,
  LONG_NAME,
  LONG_NAMES,
  NO_RUNNER,
  NO_RUNNER_ASKED,
  NONE,
  NOT_READ,
  ONE,
  ONE_ASKED,
  ONE_ASKED_NO_RUNNER,
  ONE_FAILING,
  ONE_HOOK,
  ONE_LONG,
  ONE_MORE,
  ONE_NEVER,
  ONE_NO_RUNNER,
  ONE_OFF,
  ONE_OLDER,
  ONE_ON,
  ONE_SCHEDULE,
  PERSON,
  READER,
  REFUSED,
  SHOP,
  SWITCH_REFUSED,
  TAKEN,
  TAKEN_NO_RUNNER,
} from "./seed.ts";

const list = (
  name: string,
  answer: Partial<AutomationsResponse>,
  { session = PERSON, act }: { session?: Session; act?: MadeUpAct } = {},
): PageState => ({
  name,
  answers: new Map<string, object>([
    [SESSION_PATH, session],
    [automationsPath(SHOP.id), answer],
  ]),
  ...(act !== undefined && { act }),
});

/** A server that writes the switch: from then on the read at `path` answers with it. */
const switched = (
  path: string,
  then: AutomationsResponse | AutomationPollsResponse,
): MadeUpAct => ({
  status: 200,
  says: { changed: true } satisfies AutomationSwitched,
  after: { task: "", answers: new Map([[path, then]]) },
});

/** A server that takes the request: from then on it says that the request waits. */
const taken = (
  says: AutomationAsked,
  then: AutomationsResponse,
): MadeUpAct => ({
  status: 200,
  says,
  after: { task: "", answers: new Map([[automationsPath(SHOP.id), then]]) },
});

/** One automation: the list answers too, since the path in the top bar reads its name from it. */
const one = (
  name: string,
  automation: string,
  answer: AutomationPollsResponse | undefined,
  all: AutomationsResponse = LIST,
  { session = PERSON, act }: { session?: Session; act?: MadeUpAct } = {},
): PageState => ({
  name,
  at: `automations/${encodeURIComponent(automation)}`,
  answers: new Map<string, object>([
    [SESSION_PATH, session],
    [automationsPath(SHOP.id), all],
    ...(answer === undefined
      ? []
      : ([[automationPath(SHOP.id, automation), answer]] as const)),
  ]),
  ...(act !== undefined && { act }),
});

export const BENCH: PageBench = new Map([
  ["five", list("Five automations", LIST)],
  ["no-runner", list("No runner", NO_RUNNER)],
  ["run-now", list("One is run now", LIST, { act: taken(TAKEN, LIST_ASKED) })],
  [
    "run-now-no-runner",
    list("One is run now, no runner", NO_RUNNER, {
      act: taken(TAKEN_NO_RUNNER, NO_RUNNER_ASKED),
    }),
  ],
  [
    "run-now-refused",
    list("One is run now and refused", LIST, {
      act: { status: 422, says: REFUSED },
    }),
  ],
  [
    "switched",
    list("One is switched on", LIST, {
      act: switched(automationsPath(SHOP.id), LIST_SWITCHED),
    }),
  ],
  ["delegate", list("A delegate", LIST, { session: DELEGATE })],
  ["read-only", list("A server that only reads", LIST, { session: READER })],
  ["none", list("No automation", NONE)],
  ["not-read", list("Files that cannot be read", NOT_READ)],
  ["long-names", list("Long names", LONG_NAMES)],
  ["one", one("One poll", "issues", ONE)],
  [
    "one-more",
    {
      ...one("One poll, more polls kept than shown", "issues", ONE_MORE),
      answers: new Map<string, object>([
        [SESSION_PATH, PERSON],
        [automationsPath(SHOP.id), LIST],
        [automationPath(SHOP.id, "issues"), ONE_MORE],
        [automationPath(SHOP.id, "issues", 60), ONE_OLDER],
      ]),
    },
  ],
  ["one-never", one("One poll that never polled", "reviews", ONE_NEVER)],
  ["one-failing", one("One poll that keeps failing", "reviews", ONE_FAILING)],
  ["one-schedule", one("One schedule", "nightly-scoring", ONE_SCHEDULE)],
  ["one-hook", one("One hook", "on-push", ONE_HOOK)],
  ["one-asked", one("One that is off, asked for", "stale-branches", ONE_ASKED)],
  [
    "one-asked-no-runner",
    one(
      "One that is off, asked for, no runner",
      "stale-branches",
      ONE_ASKED_NO_RUNNER,
      NO_RUNNER,
    ),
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
    "one-switched",
    one("One that is switched on", "stale-branches", ONE_OFF, LIST, {
      act: switched(automationPath(SHOP.id, "stale-branches"), ONE_ON),
    }),
  ],
  [
    "one-switch-refused",
    one("One whose switch is refused", "stale-branches", ONE_OFF, LIST, {
      act: { status: 422, says: SWITCH_REFUSED },
    }),
  ],
  [
    "one-delegate",
    one("One automation, a delegate", "stale-branches", ONE_OFF, LIST, {
      session: DELEGATE,
    }),
  ],
  [
    "one-read-only",
    one("One automation, a server that only reads", "issues", ONE, LIST, {
      session: READER,
    }),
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
