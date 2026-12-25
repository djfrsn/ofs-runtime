/** The states of the form of a new loop. Every name is made up. */
import { type Session, SESSION_PATH } from "../../../../src/app/act.ts";
import type { AutomationCreated } from "../../../../src/app/act-automation-file.ts";
import type {
  AutomationPollsResponse,
  AutomationView,
} from "../../../../src/ui/server/api/automations-types.ts";
import type { LoopFormResponse } from "../../../../src/ui/server/api/loop-form-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { automationPath, automationsPath } from "../automations/reads.ts";
import { DELEGATE, LIST, NONE, PERSON, READER } from "../automations/seed.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { loopFormPath } from "./loop-form.ts";
import { FACTORY } from "./seed.ts";

const CHOICES: LoopFormResponse = {
  now: minutesAgo(0),
  zone: { name: "Europe/London", offsetMinutes: 60 },
  stages: ["triage", "spec", "implement", "review", "land", "propose"].map(
    (name) => ({ name, starts: name !== "land" && name !== "propose" }),
  ),
  proposing: "propose",
  scorers: [
    { name: "change-quality", stages: ["implement"] },
    { name: "whole-task", stages: [] },
  ],
};

const form = (
  name: string,
  {
    session = PERSON,
    choices = CHOICES,
    act,
  }: { session?: Session; choices?: LoopFormResponse; act?: MadeUpAct } = {},
): PageState => ({
  name,
  at: "improvement/new",
  answers: new Map<string, object>([
    [SESSION_PATH, session],
    [loopFormPath(FACTORY.id), choices],
    [automationsPath(FACTORY.id), NONE],
  ]),
  ...(act !== undefined && { act }),
});

const refused = (says: AutomationCreated): MadeUpAct => ({ status: 200, says });

const MADE: AutomationView = {
  name: "failed-checks",
  title: "Failed checks",
  about: "Find the cause and fix it.",
  file: "automations/failed-checks/automation.md",
  kind: "poll",
  enabled: false,
  fires: false,
  schedule: ["0 5 * * *"],
  hooks: [],
  maxItems: 20,
  timeoutSeconds: 120,
  failedInRow: 0,
  failedInRowAtLeast: false,
};
const MADE_PAGE: AutomationPollsResponse = {
  now: minutesAgo(0),
  polling: true,
  factory: FACTORY,
  automation: MADE,
  polls: [],
  total: 0,
  limit: 20,
  day: { polls: 0, failed: 0 },
};

const created: MadeUpAct = {
  status: 200,
  says: {
    written: true,
    automation: MADE.name,
    path: MADE.file,
  } satisfies AutomationCreated,
  after: {
    task: "",
    answers: new Map<string, object>([
      [automationsPath(FACTORY.id), { ...LIST, automations: [MADE] }],
      [automationPath(FACTORY.id, MADE.name), MADE_PAGE],
    ]),
  },
};

export const LOOP_STATES = {
  "new-loop": form("The form of a new loop", { act: created }),
  "new-loop-taken": form("A new loop whose name is taken", {
    act: refused({
      written: false,
      problems: [
        {
          field: "name",
          message:
            "The factory has an automation in automations/failed-checks already. Choose another name.",
        },
      ],
    }),
  }),
  "new-loop-invalid": form("A new loop in a factory with errors", {
    act: refused({
      written: false,
      problems: [
        {
          message:
            "The factory does not validate without this file either: 1 error of its own, which the Blueprint lists. Nothing is written until they are gone.",
        },
      ],
    }),
  }),
  "new-loop-delegate": form("A delegate at the form of a new loop", {
    session: DELEGATE,
  }),
  "new-loop-read-only": form(
    "The form of a new loop in a control room that only reads",
    { session: READER },
  ),
  "new-loop-branch": form("A new loop in a factory read from a branch", {
    choices: {
      ...CHOICES,
      problem:
        "The factory is read from the branch main, so a file written in its folder would not be read. Add the file on that branch, or have the factory read from its folder in Settings, Machine.",
    },
  }),
};
