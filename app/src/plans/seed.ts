/**
 * The made-up plans of the workbench and the tests, in the frame's first factory: the states of the
 * Tasks page's tab and of the Dashboard's row, which the pages' own benches take in.
 */
import type {
  PlanGroupView,
  PlansResponse,
  PlanTaskView,
  PlanView,
} from "../../../src/ui/server/plans/types.ts";
import {
  madeUpCard,
  madeUpId,
  madeUpOverview,
  minutesAgo,
} from "../data/made-up.ts";
import type { PageState } from "../pages/bench.ts";
import { plansPath } from "./reads.ts";

const NAME = "storefront";
const FACTORY = madeUpId(NAME, 0);
const FORGE = "https://github.com/example-org/storefront/pull";

const named = (
  key: string,
  title: string,
  state: PlanTaskView["state"],
  more: Partial<PlanTaskView> = {},
): PlanTaskView => ({ key, title, state, ...more });

/** One that landed: with its task here where the factory has it. */
const landed = (key: string, title: string, pull: number, task?: string) =>
  named(key, title, "done", {
    pulls: [{ number: pull, url: `${FORGE}/${pull}` }],
    ...(task !== undefined && { task: { id: task, status: "completed" } }),
  });

/** That many tasks, each called by its number. */
const many = (key: string, count: number, state: PlanTaskView["state"]) =>
  Array.from({ length: count }, (_, at) =>
    named(`${key}-${at + 1}`, `Part ${at + 1}`, state),
  );

function groupOf(
  group: string,
  title: string,
  tasks: PlanTaskView[],
): PlanGroupView {
  const having = (state: PlanTaskView["state"]) =>
    tasks.filter((task) => task.state === state).length;
  return {
    group,
    title,
    count: {
      done: having("done"),
      running: having("running"),
      total: tasks.length - having("dropped"),
    },
    tasks,
  };
}

function planOf(
  at: number,
  goal: string,
  groups: PlanGroupView[],
  more: Partial<PlanView> = {},
): PlanView {
  const sum = (of: "done" | "running" | "total") =>
    groups.reduce((all, { count }) => all + count[of], 0);
  return {
    file: `${String(at).padStart(2, "0")}.yaml`,
    plan: `plan-${at}`,
    goal,
    count: { done: sum("done"), running: sum("running"), total: sum("total") },
    groups,
    releases: [],
    ...more,
  };
}

const leadsTo = (
  raises: string,
  needs: string[],
  released?: string,
): Pick<PlanView, "releases"> => ({
  releases: [
    {
      needs,
      when: "tested",
      raises,
      met: released !== undefined,
      ...(released !== undefined && { released }),
    },
  ],
});

const PALETTE = groupOf("palette", "Palette", [
  landed("X-shortcut", "Open with a shortcut", 431, "t-shortcut"),
  landed("X-recent", "List recent notes", 432),
  named("X-voice", "Voice search", "dropped"),
  named("X-tags", "Match note tags", "running", {
    task: { id: "t-gate", status: "waiting_gate" },
  }),
  named("X-letters", "Highlight the matching letters", "running", {
    task: { id: "t-letters", status: "running" },
  }),
  named("X-inside", "Search inside notes", "running", {
    task: { id: "t-inside", status: "running" },
  }),
  named("words", "Choose the words", "person", { byPerson: true }),
  named("X-folder", "Filter by folder", "waiting", { waitsFor: ["X-inside"] }),
  named("X-rename", "Rename from the palette", "waiting", {
    waitsFor: ["X-tags", "X-letters", "X-elsewhere"],
  }),
  named("X-keep", "Keep results while typing", "not-started"),
]);

const PLANS: PlanView[] = [
  planOf(
    1,
    "Notes open fast and never lose an edit",
    [groupOf("files", "Files", many("files", 7, "done"))],
    leadsTo("middle", ["files"], "0.2.0"),
  ),
  planOf(2, "Find any note in a second", [
    groupOf("search", "Search", many("search", 8, "done")),
  ]),
  planOf(
    3,
    "Reach any note or tag from the keyboard",
    [
      groupOf("tags", "Tags", many("tags", 5, "done")),
      PALETTE,
      groupOf("pages", "Tag pages", [
        named("X-list", "List the notes with a tag", "waiting", {
          waitsFor: ["X-tags"],
        }),
        named("X-colour", "Colour a tag", "not-started"),
      ]),
    ],
    leadsTo("middle", ["tags", "palette", "pages"]),
  ),
  planOf(4, "Move around a long note by its headings", [
    groupOf("outline", "Outline", [
      named("X-headings", "Show headings", "running", {
        task: { id: "t-headings", status: "running" },
      }),
      ...many("outline", 5, "not-started"),
    ]),
  ]),
  planOf(
    5,
    "The same notes on every device",
    [
      groupOf("sync", "Sync", [
        ...many("sync", 2, "done"),
        ...many("sync-later", 6, "not-started"),
      ]),
    ],
    { paused: "Until the phone app is there", ...leadsTo("middle", ["sync"]) },
  ),
  planOf(
    6,
    "Read and edit on a phone",
    [groupOf("reading", "Reading", many("reading", 5, "not-started"))],
    leadsTo("first", ["reading"]),
  ),
  planOf(
    7,
    "Catch typos, skip code",
    [groupOf("typos", "Spellcheck", many("typos", 3, "not-started"))],
    leadsTo("last", ["typos"]),
  ),
];

const LONG = "a-name-that-does-not-fit-on-one-line-of-any-window-there-is";
const LONG_WORDS =
  "Notes in every folder of every shared notebook open, close, print and are found again without a reader waiting for them";

const LONG_NAMES: PlanView[] = [
  planOf(
    1,
    LONG_WORDS,
    [
      groupOf("long", LONG_WORDS, [
        named(`X-${LONG}`, LONG_WORDS, "running", {
          task: { id: "t-long", status: "running" },
        }),
        landed("X-landed", LONG_WORDS, 1_234_567),
        named("X-waits", LONG_WORDS, "waiting", {
          waitsFor: [`X-${LONG}`, LONG],
        }),
        ...many("long", 1200, "done"),
      ]),
    ],
    { paused: LONG_WORDS, ...leadsTo("middle", ["long"]) },
  ),
  planOf(
    2,
    LONG_WORDS,
    [
      groupOf("next", LONG_WORDS, [
        named("X-next", LONG_WORDS, "running", {
          task: { id: "t-next", status: "waiting_gate" },
        }),
        named("X-after", LONG_WORDS, "waiting", {
          waitsFor: [`X-${LONG}`, LONG],
        }),
      ]),
    ],
    leadsTo("first", ["next"], "10.20.30"),
  ),
];

/** The server's answer for the frame's first factory. */
export const plansAnswer = (
  plans: PlansResponse["plans"],
  unread: PlansResponse["unread"] = [],
): ReadonlyMap<string, object> => {
  const answer: PlansResponse = {
    now: minutesAgo(0),
    factory: { id: FACTORY, name: NAME },
    plans,
    unread,
  };
  return new Map([[plansPath(FACTORY), answer]]);
};

const UNREAD = [
  { file: "03-tags.yaml", reason: "groups.0.tasks.2.key: expected string" },
];

/** What a browser keeps that has seen plans there. */
const SEEN = new Map([[`ofs-app-plans/${FACTORY}`, "true"]]);

export const PLANNED = plansAnswer(PLANS);
const AWAITED = { awaited: [plansPath(FACTORY)], kept: SEEN };

const at = "tasks?tab=plans";

/** States of the Tasks page. */
export const PLAN_STATES: readonly [string, PageState][] = [
  ["plans", { name: "The plans", at, answers: PLANNED }],
  ["plans-none", { name: "No plan yet", at, answers: plansAnswer([]) }],
  [
    "plans-unread",
    {
      name: "A plan file that cannot be read",
      at,
      answers: plansAnswer(PLANS.toSpliced(2, 1), UNREAD),
    },
  ],
  [
    "plans-long-names",
    { name: "The plans, long names", at, answers: plansAnswer(LONG_NAMES) },
  ],
  ["plans-loading", { name: "The plans are not here yet", at, ...AWAITED }],
];

const overview = madeUpOverview({
  factories: [madeUpCard(NAME, 0), madeUpCard("docs-site", 1)],
  registered: 2,
});

/** States of the Dashboard. */
export const PLAN_WAY_STATES: readonly [string, PageState][] = [
  ["plan", { name: "A factory with a plan", overview, answers: PLANNED }],
  [
    "plan-long-names",
    {
      name: "A plan with a long name",
      overview,
      answers: plansAnswer(LONG_NAMES),
    },
  ],
  [
    "plan-unread",
    {
      name: "A plan that cannot be read",
      overview,
      answers: plansAnswer([], UNREAD),
    },
  ],
  ["plan-loading", { name: "The plan is not here yet", overview, ...AWAITED }],
];
