/** Made-up answers of the server for the Inbox, one for each state. Every name is made up. */
import type { InboxGateView } from "../../../../src/ui/server/api-types.ts";
import type {
  HistoryGateView,
  InboxHistoryResponse,
} from "../../../../src/ui/server/api/inbox-history-types.ts";
import {
  madeUpCard,
  madeUpGate,
  madeUpId,
  madeUpOverview,
  minutesAgo,
} from "../../data/made-up.ts";
import { FROM_THE_LOG, MERGED, READY } from "../../data/made-up-pulls.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import { type Filters, NO_FILTERS } from "./filters.ts";
import { inboxPath, PAGE_SIZE } from "./reads.ts";

/** The first factory of the made-up server, whose gates every state lists. */
export const FACTORY = { id: madeUpId("storefront", 0), name: "storefront" };

const HOUR = 60;
const DAY = 24 * HOUR;

const open = (
  task: string,
  minutes: number,
  other: Partial<InboxGateView> = {},
): InboxGateView => ({
  ...madeUpGate(FACTORY, task, { openedAt: minutesAgo(minutes) }),
  startedBy: { kind: "manual" },
  request: "Made up",
  outputs: null,
  commits: [],
  evidence: { sheet: false, reason: "Made up" },
  ...other,
});

/** The two gates the made-up frame says are open (`shell/seed.ts`). */
export const OPEN: InboxGateView[] = [
  open("open0", 12, {
    name: "checkout-limits",
    ticket: "X-checkout",
    taskTitle: "Limit the items of one checkout",
    stage: "scoping",
    gate: "scope",
    question: "Is this the right scope for the change?",
    answers: ["approve", "reject"],
    answerCommands: ["ofs answer g-open0 approve", "ofs answer g-open0 reject"],
  }),
  open("open1", 3 * HOUR, {
    name: "gift-message",
    taskTitle: "Let a buyer add a gift message",
    stage: "implement",
    gate: "ship",
    question: "Ship this change to the storefront?",
    startedBy: { kind: "trigger", automation: "issues", key: "412" },
    pull: READY,
  }),
];

const person = (via: "cli" | "control-room" = "cli") =>
  ({ kind: "person", name: "alex", via }) as const;
const bot = { kind: "delegate", name: "triage-bot", via: "cli" } as const;

/** What an older log, or an older server, does not say of an answer. */
type Unsaid =
  | "choice"
  | "by"
  | "channel"
  | "interactive"
  | "actor"
  | "name"
  | "direction"
  | "createdBy";

export const answered = (
  task: string,
  minutes: number,
  other: Partial<HistoryGateView> = {},
  unsaid: readonly Unsaid[] = [],
): HistoryGateView => {
  const gate: HistoryGateView = {
    factory: FACTORY,
    id: `g-${task}`,
    taskId: `t-${task}`,
    name: task,
    taskTitle: "Made up",
    stage: "implement",
    gate: "ship",
    question: "Ship this change to the storefront?",
    answers: ["approve", "reject"],
    expectedOutputs: "",
    openedAt: minutesAgo(minutes + 12),
    answeredAt: minutesAgo(minutes),
    choice: "approve",
    text: "approve",
    by: "human",
    channel: "cli",
    interactive: true,
    actor: person(),
    who: person(),
    startedBy: { kind: "manual", by: person() },
    direction: "on",
    createdBy: person(),
    ...other,
  };
  for (const key of unsaid) delete gate[key];
  return gate;
};

/** One answer of each kind the history tells apart, newest first. */
const EACH: HistoryGateView[] = [
  answered("cart-badge", HOUR, {
    stage: "scoping",
    gate: "scope",
    question: "Is this the right scope for the change?",
    actor: person("control-room"),
    who: person("control-room"),
  }),
  answered("coupon-codes", HOUR + 20, {
    ticket: "SHOP-31",
    stage: "scoping",
    gate: "scope",
    question: "Is this the right scope for the change?",
    text: "The issue has the label ready-to-build.",
    by: "delegate",
    delegate: "triage-bot",
    interactive: false,
    actor: bot,
    who: bot,
    startedBy: { kind: "trigger", automation: "issues", key: "31" },
  }),
  answered("address-form", 2 * HOUR, {
    stage: "spec",
    gate: "spec-review",
    question: "Is the spec ready to build?",
    choice: "reject",
    direction: "back",
    text: "Name the currency in the message a buyer sees.",
  }),
  answered("order-export", 3 * HOUR, {
    pull: MERGED,
    interactive: false,
    who: { kind: "script", name: "alex", via: "cli" },
    startedBy: {
      kind: "manual",
      by: { kind: "agent", name: "agent", via: "mcp" },
    },
    createdBy: { kind: "agent", name: "agent", via: "mcp" },
  }),
  answered("stock-alerts", 5 * HOUR, {
    pull: FROM_THE_LOG,
    stage: "spec",
    gate: "spec-review",
    question: "Is the spec ready to build?",
    text: "Round in the pricing module, nowhere else.",
  }),
  answered("price-rounding", DAY + 2 * HOUR, {
    by: "benchmark",
    interactive: false,
    actor: { kind: "runtime", name: "runtime", via: "runtime" },
    who: { kind: "runtime", name: "runtime", via: "runtime" },
  }),
  answered("wishlist", 4 * DAY, {
    stage: "scoping",
    gate: "scope",
    actor: { kind: "agent", name: "agent", via: "mcp" },
    who: { kind: "agent", name: "agent", via: "mcp" },
  }),
  answered(
    "returns-label",
    6 * DAY,
    { who: { kind: "unconfirmed", name: "human" } },
    ["actor", "interactive"],
  ),
  answered(
    "search-synonyms",
    50 * DAY,
    {
      stage: "spec",
      gate: "spec-review",
      text: "Go on.",
      who: { kind: "unrecorded" },
    },
    [
      "choice",
      "by",
      "channel",
      "interactive",
      "actor",
      "direction",
      "createdBy",
    ],
  ),
];

/** As many answered gates as `count`, the first ones of each kind, newest first. */
const history = (count: number): HistoryGateView[] => [
  ...EACH.slice(0, count),
  ...Array.from({ length: Math.max(0, count - EACH.length) }, (_, at) =>
    answered(`task-${at + EACH.length + 1}`, (51 + at) * DAY),
  ),
];

const asked = (filters: Partial<Filters>) => ({ ...NO_FILTERS, ...filters });

/** The answers to every page of a list of answered gates, as the server cuts it. */
export function pagesOf(
  filters: Partial<Filters>,
  gates: readonly HistoryGateView[],
  other: Partial<InboxHistoryResponse> = {},
): [string, InboxHistoryResponse][] {
  const starts = Array.from(
    { length: Math.max(1, Math.ceil(gates.length / PAGE_SIZE)) },
    (_, at) => at * PAGE_SIZE,
  );
  return starts.map((offset) => {
    const end = offset + PAGE_SIZE;
    const answer: InboxHistoryResponse = {
      now: minutesAgo(0),
      open: OPEN,
      answered: gates.slice(offset, end),
      answeredTotal: gates.length,
      answeredGates: ["scope", "ship", "spec-review"],
      answeredStarts: ["issues"],
      ...other,
    };
    if (end < gates.length) answer.answeredNext = end;
    return [inboxPath(FACTORY.id, asked(filters), offset), answer];
  });
}

/** Forty-four answered gates, as the design has them: three pages. */
export const MANY = history(44);

export const WAITING = new Map(pagesOf({}, MANY));

export const NOTHING_WAITING = new Map(pagesOf({}, MANY, { open: [] }));

/** The frame of a state in which nothing waits. */
export const NOTHING_WAITING_OVERVIEW = madeUpOverview({
  factories: ["storefront", "docs-site", "release-train"].map((name, at) =>
    madeUpCard(name, at),
  ),
});

export const NONE_ANSWERED = new Map(pagesOf({}, []));

export const NONE_EVER = new Map(pagesOf({ range: "all" }, []));

export const NO_MATCH = new Map(pagesOf({ by: "delegate", gate: "ship" }, []));

/** Both open gates are of other gates than the one the address names. */
export const NO_MATCH_OPEN = new Map(
  pagesOf(
    { gate: "spec-review" },
    MANY.filter(({ gate }) => gate === "spec-review"),
  ),
);

const MARKUP =
  '<img src=x onerror="alert(1)"> **not bold** [a link](https://example.com)\n<script>alert(2)</script>';

export const LONG_TEXT = new Map(
  pagesOf(
    {},
    [
      answered("long", HOUR, {
        name: `gift-message-${UNBROKEN}`,
        gate: `ship-${UNBROKEN}`,
        choice: `approve-${UNBROKEN}`,
        text: `${LONG} ${LONG} ${LONG} ${LONG}`,
        who: { kind: "delegate", name: `triage-bot-${UNBROKEN}` },
        startedBy: { kind: "trigger", automation: UNBROKEN, key: "1" },
      }),
      answered("markup", 2 * HOUR, { text: MARKUP }),
      answered(
        "lines",
        3 * HOUR,
        { text: "One.\nTwo.\nThree.\nFour.\nFive, which is cut.\nSix." },
        ["choice"],
      ),
    ],
    {
      open: [
        open("long-open", 5, {
          name: `checkout-limits-${UNBROKEN}`,
          stage: `scoping-${UNBROKEN}`.slice(0, 48),
          question: `${LONG} ${MARKUP}`,
        }),
      ],
      answeredGates: [`ship-${UNBROKEN}`],
      answeredStarts: [UNBROKEN],
    },
  ),
);

/** An answer with only what an older server gives of an answered gate. */
function bare(task: string, minutes: number) {
  const {
    who: _,
    startedBy: __,
    name: ___,
    direction: ____,
    createdBy: _____,
    ...gate
  } = answered(task, minutes);
  return { ...gate, taskTitle: "Round the tax of an order" };
}

/** Not of the newest server's type: the page reads what is absent as absent. */
export const FIELDS_ABSENT = new Map<string, object>(
  pagesOf({}, []).map(
    ([path, { answeredGates: _, answeredStarts: __, ...answer }]) => [
      path,
      {
        ...answer,
        open: OPEN.map(({ startedBy: ___, name: ____, ...gate }) => gate),
        answered: [bare("bare-1", HOUR), bare("bare-2", DAY)],
        answeredTotal: 2,
      },
    ],
  ),
);
