/**
 * Made-up answers for a task that failed and looks finished: before a person says whether it is,
 * while they do, and after. Every name and every line of code is made up.
 */
import type { Refused, TaskAct } from "../../../../src/app/act.ts";
import type { NearMatchView } from "../../../../src/ui/server/api/near-match-types.ts";
import { madeUpCard, madeUpOverview, minutesAgo } from "../../data/made-up.ts";
import { madeUpMatches, matchCommit } from "../../data/made-up-matches.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import type { MadeUpAct, PageState } from "../bench.ts";
import { confirmCommand } from "./commands.ts";
import {
  ACCEPT_ONLY,
  ALL,
  commanding,
  DELEGATE,
  PERSON,
  taken,
} from "./seed-commands.ts";
import { FAILED, made, task, visit } from "./seed.ts";
import type { TaskDetailView } from "./seed-types.ts";

const DAY = 24 * 60;
const ENDED = 3 * DAY + 60;
const OVERVIEW = "/api/overview";

const SAM = {
  by: "human",
  actor: { kind: "person", name: "sam", via: "control-room" },
} as const;

const NEARLY: NearMatchView = {
  repo: "storefront",
  branch: "main",
  commit: matchCommit("7c03e9a1"),
  title: "Write the index beside the old one",
  committedAt: minutesAgo(3 * DAY + 20),
  matching: 41,
  total: 42,
  at: minutesAgo(3 * DAY),
  files: [
    {
      path: "src/search/index-job.ts",
      taskLines: 1,
      onlyTask: ["+const MAX_PAGES = 500;"],
      targetLines: 1,
      onlyTarget: ["+const MAX_PAGES = 400;"],
    },
    {
      path: "src/search/index-job.test.ts",
      only: "target",
      taskLines: 0,
      onlyTask: [],
      targetLines: 7,
      onlyTarget: [
        '+it("stops after the last page", () => {',
        "+  const job = startIndexJob({ pages: 401 });",
        "+  job.runToEnd();",
        "+  expect(job.pagesRead).toBe(400);",
        '+  expect(job.state).toBe("cut");',
        "+});",
        "+",
      ],
    },
  ],
  filesTotal: 2,
};

const PARTLY: NearMatchView = {
  ...NEARLY,
  commit: matchCommit("5e2b70c3"),
  title: "Drop a cart when its page closes",
  matching: 26,
  at: minutesAgo(DAY),
  files: [
    {
      path: "src/cart/cart-store.ts",
      taskLines: 16,
      onlyTask: [
        "+const IDLE_DAYS = 7;",
        "+setInterval(() => store.dropIdle(IDLE_DAYS), HOUR);",
        "+dropIdle(days: number) {",
        "+  for (const [id, cart] of this.carts) {",
        "+    if (cart.idleDays() > days) this.drop(id);",
        "+  }",
        "+}",
        "-// A cart is kept until its owner signs out.",
        "+idleDays(): number {",
        "+  return daysBetween(this.openedAt, now());",
        "+}",
        "+",
        "+export const idleCarts = (store: CartStore) =>",
        "+  [...store.carts.values()].filter(isIdle);",
        "+const isIdle = (cart: Cart) => cart.idleDays() > IDLE_DAYS;",
        "-export const ALL_CARTS = new Map<string, Cart>();",
      ],
      targetLines: 2,
      onlyTarget: ["+drop(id: string) {", "+  this.carts.delete(id);"],
    },
    {
      path: "src/cart/cart-page.ts",
      only: "target",
      taskLines: 0,
      onlyTask: [],
      targetLines: 1,
      onlyTarget: ["+onClose((cart) => store.drop(cart.id));"],
    },
    {
      path: "public/empty-cart.png",
      only: "target",
      taskLines: 0,
      onlyTask: [],
      targetLines: 0,
      onlyTarget: [],
    },
  ],
  filesTotal: 3,
};

/** As much as the runner keeps of a match, and more than it does. */
const LONGEST: NearMatchView = {
  ...NEARLY,
  repo: `example-org/${UNBROKEN}`,
  title: LONG,
  matching: 1204,
  total: 1932,
  files: [
    {
      path: `src/${UNBROKEN}/index.ts`,
      repo: "docs-site",
      taskLines: 640,
      onlyTask: Array.from(
        { length: 20 },
        (_, at) => `+${"  ".repeat(at)}const ${UNBROKEN}${at} = "${LONG}";`,
      ),
      targetLines: 3,
      onlyTarget: [`-<b>${LONG}</b>`, `+${UNBROKEN}`, "+"],
    },
    {
      path: "src/later.ts",
      taskLines: 88,
      onlyTask: [],
      targetLines: 0,
      onlyTarget: [],
    },
  ],
  filesTotal: 31,
};

const matchOf = ({
  title: _title,
  committedAt: _committedAt,
  files: _files,
  filesTotal: _filesTotal,
  ...match
}: NearMatchView) => match;

/** A task that ended three days ago and waits for a yes or a no on this commit. */
const looking = (
  id: string,
  nearMatch: NearMatchView,
  other: Partial<TaskDetailView> = {},
): TaskDetailView =>
  task(id, {
    ...FAILED,
    id,
    createdAt: minutesAgo(ENDED + 53),
    statusSince: minutesAgo(ENDED),
    finishedAt: minutesAgo(ENDED),
    durationMs: 53 * 60_000,
    stageVisits: [
      visit("plan", ENDED + 53, ENDED + 47),
      visit("implement", ENDED + 45, ENDED + 22),
      visit("unit-tests", ENDED + 22, ENDED),
    ],
    answeredGates: [],
    looksFinished: matchOf(nearMatch),
    nearMatch,
    ...other,
  });

const {
  nearMatch: _near,
  looksFinished: _looks,
  ...ASKED
} = looking("t-look1", NEARLY);

const step = { ...matchOf(NEARLY), kind: "found" } as const;

/** What the runtime writes with a yes (`answerNearMatch`). */
const NOTE =
  "near match confirmed by a person: the commit holds 41 of the 42 lines the task changed";

const yes = (name: string): TaskDetailView => ({
  ...ASKED,
  resolved: {
    ...SAM,
    actor: { ...SAM.actor, name },
    at: minutesAgo(0),
    commit: NEARLY.commit,
    repo: NEARLY.repo,
    note: NOTE,
  },
  confirmed: matchOf(NEARLY),
  nearMatchSteps: [step],
});

const NO: TaskDetailView = {
  ...ASKED,
  nearMatchSteps: [
    step,
    { ...matchOf(NEARLY), ...SAM, kind: "refused", at: minutesAgo(0) },
  ],
};

const overviewOf = (count: number, from = 0) =>
  madeUpOverview({
    factories: ["storefront", "docs-site"].map((name, at) =>
      madeUpCard(name, at),
    ),
    registered: 2,
    looksFinished: madeUpMatches(count, from),
  });

/** The act was taken, and the overview has one less to ask about. */
const answeredAs = (view: TaskDetailView, count: number): MadeUpAct => {
  const act = taken(view);
  return {
    ...act,
    after: {
      task: view.id,
      answers: new Map<string, object>([
        ...made(view).answers,
        [OVERVIEW, overviewOf(count, 1)],
      ]),
    },
  };
};

const FIRST = looking("t-look1", NEARLY);

const asking = (
  view: TaskDetailView,
  act: MadeUpAct,
  count = 1,
): Omit<PageState, "name"> => ({
  ...commanding(made(view), view, PERSON, ALL, act),
  overview: overviewOf(count),
});

const TOO_LATE: Refused = {
  error: `task ${FIRST.id} is resolved already`,
  command: confirmCommand(FIRST.id, NEARLY.commit),
};
const NOT_TAKEN: Refused = {
  error: "the command could not be given; it says why in a terminal",
  command: confirmCommand(FIRST.id, NEARLY.commit),
};

/** What an answer to the first of them sends. */
export const FIRST_YES = {
  act: "confirm",
  task: FIRST.id,
  commit: NEARLY.commit,
} as const satisfies TaskAct;

const { branch: _branch, ...UNNAMED } = {
  ...NEARLY,
  committedAt: minutesAgo(ENDED + 10),
};

const { failureReason: _reason, ...STOPPED } = looking("t-look1", UNNAMED, {
  status: "cancelled",
});

export const MATCH_STATES: readonly (readonly [string, PageState])[] = [
  [
    "looks-finished",
    {
      name: "Looks finished",
      ...asking(FIRST, answeredAs(yes("sam"), 1)),
    },
  ],
  [
    "looks-finished-partly",
    {
      name: "Looks finished: two thirds of it",
      ...asking(looking("t-look6", PARTLY), { status: "never" }),
    },
  ],
  [
    "looks-finished-several",
    {
      name: "Looks finished: one of six",
      ...asking(FIRST, answeredAs(yes("sam"), 6), 6),
    },
  ],
  [
    "looks-finished-refusing",
    {
      name: "Looks finished: a person says no",
      ...asking(FIRST, answeredAs(NO, 4), 4),
    },
  ],
  [
    "looks-finished-sending",
    {
      name: "Looks finished: an answer the server has not taken yet",
      ...asking(FIRST, { status: "never" }),
    },
  ],
  [
    "looks-finished-refused",
    {
      name: "Looks finished: an answer the server refuses",
      ...asking(FIRST, { status: 500, says: NOT_TAKEN }),
    },
  ],
  [
    "looks-finished-elsewhere",
    {
      name: "Looks finished: somebody answered first",
      ...asking(FIRST, {
        ...answeredAs(yes("release-desk"), 1),
        status: 409,
        says: TOO_LATE,
      }),
    },
  ],
  [
    "looks-finished-delegate",
    {
      name: "Looks finished: as a delegate",
      ...commanding(made(FIRST), FIRST, DELEGATE, ACCEPT_ONLY),
      overview: overviewOf(1),
    },
  ],
  [
    "looks-finished-cancelled",
    {
      name: "Looks finished: cancelled, on a branch the log does not name",
      ...made(STOPPED),
    },
  ],
  [
    "looks-finished-long",
    {
      name: "Looks finished: long text",
      ...made(looking("t-look1", LONGEST)),
    },
  ],
  ["confirmed", { name: "Failed, and confirmed", ...made(yes("sam")) }],
  ["not-finished", { name: "Failed, and not finished", ...made(NO) }],
];
