/** Made-up loops of the factory, as the server gives its automations. Every name is made up. */
import type {
  AutomationPollView,
  AutomationsResponse,
  AutomationView,
} from "../../../../src/ui/server/api/automations-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { LIST, SHOP } from "../automations/seed.ts";

const HOUR = 60;

const poll = (
  minutes: number,
  more: Partial<AutomationPollView> = {},
): AutomationPollView => ({
  at: minutesAgo(minutes),
  result: "ok",
  exitCode: null,
  items: 0,
  new: 0,
  started: [],
  held: [],
  refused: [],
  skipped: [],
  ...more,
});

const loop = (
  name: string,
  title: string,
  more: Partial<AutomationView>,
): AutomationView => ({
  name,
  title,
  about: "",
  file: `automations/${name}/automation.md`,
  kind: "poll",
  enabled: true,
  fires: true,
  schedule: ["0 6 * * *"],
  hooks: [],
  loop: "self-improvement",
  maxItems: 20,
  maxOpen: 1,
  timeoutSeconds: 120,
  failedInRow: 0,
  failedInRowAtLeast: false,
  ...more,
});

const enough = { min: 3, tasks: 2, days: 14 };

/** The task of the made-up server that a loop started. */
export const LOOP_TASK = "t-loop1";

export const HEALING = loop("self-healing", "Self-healing", {
  about: "A required check failed on main. Make it green again.",
  run: "node source/main.mjs",
  schedule: ["* * * * *"],
  stage: "implement",
  nextDue: minutesAgo(-1),
  lastPoll: poll(4, { exitCode: 0 }),
  lastTask: poll(3 * HOUR, {
    items: 1,
    new: 1,
    started: [
      {
        key: "4be1c0d",
        taskId: LOOP_TASK,
        name: "Mend the date test",
        status: "running",
      },
    ],
  }),
});

const BUDGETS = loop("after-landing", "Budgets after a landing", {
  about: "A budget is broken on main. Bring it back within its limit.",
  run: "node source/budgets.mjs",
  schedule: ["* * * * *"],
  nextDue: minutesAgo(-1),
  lastPoll: poll(3 * HOUR, {
    result: "failed",
    reason: "exit 1",
    exitCode: 1,
  }),
  failedInRow: 1,
});

export const REPEATED = loop("repeated-problems", "Repeated problems", {
  about: "A problem came back in several finished tasks.",
  enabled: false,
  fires: false,
  watch: { problems: "any", ...enough },
  stage: "propose",
  proposes: true,
});

export const GRADES = loop("failed-grades", "Failed grades", {
  about: "A judge that is validated failed several finished tasks.",
  enabled: false,
  fires: false,
  schedule: ["30 6 * * *"],
  watch: { grades: "quality", ...enough },
  waiting:
    "the scorer quality is not validated: 6 more labels needed (14 of 20)",
  stage: "propose",
  proposes: true,
});

/** The loops among the automations that are none, as the server lists them all. */
export const LOOPS: AutomationsResponse = {
  now: minutesAgo(0),
  polling: true,
  factory: SHOP,
  complaints: true,
  automations: [BUDGETS, GRADES, ...LIST.automations, REPEATED, HEALING],
};
