/** The states of the list of loops. Every name is made up. */
import { type Session, SESSION_PATH } from "../../../../src/app/act.ts";
import type { AutomationSwitched } from "../../../../src/app/act-automation-file.ts";
import type {
  AutomationsResponse,
  AutomationView,
} from "../../../../src/ui/server/api/automations-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { automationPath, automationsPath } from "../automations/reads.ts";
import { DELEGATE, NOT_READ, PERSON, SHOP } from "../automations/seed.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { answer, task, taskPath } from "../task/seed.ts";
import { report, state } from "./seed.ts";
import { GRADES, LOOP_TASK, LOOPS, REPEATED } from "./seed-automations.ts";

const LIST_PATH = automationsPath(SHOP.id);

/** The page of one automation, which never ran. */
const pageOf = (automation: AutomationView) => ({
  now: LOOPS.now,
  polling: true,
  factory: SHOP,
  automation,
  polls: [],
  total: 0,
  limit: 20,
  day: { polls: 0, failed: 0 },
});

const STARTED = task(LOOP_TASK, {
  name: "Mend the date test",
  startedBy: {
    kind: "trigger",
    automation: "self-healing",
    key: "4be1c0d",
    loop: "self-improvement",
  },
  createdBy: { kind: "runtime", name: "runtime", via: "poll" },
});

const list = (
  name: string,
  loops: AutomationsResponse,
  { session = PERSON, act }: { session?: Session; act?: MadeUpAct } = {},
): PageState => {
  const base = state(name, report());
  return {
    ...base,
    answers: new Map<string, object>([
      ...(base.answers ?? []),
      [SESSION_PATH, session],
      [LIST_PATH, loops],
      [taskPath(LOOP_TASK), answer(STARTED)],
      [automationPath(SHOP.id, REPEATED.name), pageOf(REPEATED)],
      [automationPath(SHOP.id, GRADES.name), pageOf(GRADES)],
    ]),
    ...(act !== undefined && { act }),
  };
};

/** The list once the person has switched `Repeated problems` on, and the complaints off. */
const SWITCHED: AutomationsResponse = {
  ...LOOPS,
  complaints: false,
  automations: LOOPS.automations.map((one) =>
    one.name === REPEATED.name
      ? { ...one, enabled: true, fires: true, nextDue: minutesAgo(-120) }
      : one,
  ),
};

export const LOOP_LIST_STATES = {
  loops: list("The loops of a factory", LOOPS, {
    act: {
      status: 200,
      says: { changed: true } satisfies AutomationSwitched,
      after: { task: "", answers: new Map([[LIST_PATH, SWITCHED]]) },
    },
  }),
  "loops-delegate": list("A delegate at the loops", LOOPS, {
    session: DELEGATE,
  }),
  "loops-no-runner": list("The loops without a runner", {
    ...SWITCHED,
    polling: false,
    automations: SWITCHED.automations.map(({ nextDue: _, ...one }) => one),
  }),
  "loops-none": list("A factory without a loop", {
    ...LOOPS,
    complaints: false,
    automations: [],
  }),
  "loops-not-read": list(
    "Loops of files that cannot be read",
    // Without the files the server says nothing of the complaints either.
    NOT_READ,
  ),
};
