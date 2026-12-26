/** Made-up answers of the server for the Dashboard, one for each state. Every name is made up. */
import type {
  FailedTaskView,
  FactoryCardView,
  FactoryRefView,
  HeldTaskView,
  OverviewResponse,
} from "../../../../src/ui/server/api-types.ts";
import {
  madeUpCard,
  madeUpCost,
  madeUpGate,
  madeUpHeadlines,
  madeUpId,
  madeUpNumbers,
  madeUpOverview,
  minutesAgo,
  nothingMerged,
} from "../../data/made-up.ts";
import { FAILED, FROM_THE_LOG, READY } from "../../data/made-up-pulls.ts";

const NAMES = [
  "storefront",
  "docs-site",
  "release-train",
  "search-service",
  "mobile-app",
  "design-kit",
];

const cardsOf = (count: number): FactoryCardView[] =>
  NAMES.slice(0, count).map((name, at) => madeUpCard(name, at));

/** An overview with these factories, and what is given besides. */
const withCards = (
  factories: FactoryCardView[],
  other: Partial<OverviewResponse> = {},
): OverviewResponse =>
  madeUpOverview({
    factories,
    registered: factories.length + (other.problems?.length ?? 0),
    ...other,
  });

const refOf = (at: number): FactoryRefView => {
  const place = at % 3;
  const name = NAMES[place] ?? "storefront";
  return { id: madeUpId(name, place), name };
};

const failedTask = (
  at: number,
  other: Partial<FailedTaskView> = {},
): FailedTaskView => ({
  factory: refOf(at),
  id: `t-fail${at}`,
  ticket: `X-search-${at}`,
  name: "search-index",
  title: "Build the search index at night",
  failureReason: "the check unit-tests failed 3 times",
  since: minutesAgo(at),
  stage: "security-check",
  startedBy: { kind: "manual" },
  ...other,
});

const heldTask = (
  at: number,
  other: Partial<HeldTaskView> = {},
): HeldTaskView => ({
  factory: refOf(at),
  id: `t-held${at}`,
  title: "Let a customer add a gift message",
  kind: "no-agent",
  message: "no agent is named that may do its next turn",
  since: minutesAgo(at),
  stage: "spec",
  startedBy: { kind: "manual" },
  ...other,
});

const openGate = (at: number) =>
  madeUpGate(refOf(at), `open${at}`, {
    ticket: `X-checkout-${at}`,
    name: "checkout-limits",
    openedAt: minutesAgo(at),
    startedBy: { kind: "trigger", automation: "issues", key: `#${at}` },
  });

export const NOTHING_WAITING = withCards(cardsOf(3));

/** One of each kind, each in a factory of its own, the held one the newest. */
export const ONE_OF_EACH = withCards(
  [
    madeUpCard("storefront", 0, {
      openGates: 1,
      counts: {
        queued: 1,
        running: 2,
        waiting_gate: 1,
        waiting_retry: 1,
        completed: 1204,
        failed: 0,
        cancelled: 3,
      },
      cost: {
        today: madeUpCost(1204.55, { notReported: 2 }),
        week: madeUpCost(null, { estimated: 5, estimatedUsd: 9.5 }),
      },
    }),
    madeUpCard("docs-site", 1, {
      repositories: ["example-org/docs-site", "example-org/docs-theme"],
      counts: {
        queued: 0,
        running: 0,
        waiting_gate: 0,
        waiting_retry: 0,
        completed: 7,
        failed: 1,
        cancelled: 0,
      },
      cost: {
        today: madeUpCost(null, { notReported: 1 }),
        week: madeUpCost(null, {
          estimated: 2,
          estimatedUsd: 2,
          notReported: 1,
        }),
      },
    }),
    madeUpCard("release-train", 2),
  ],
  {
    gates: [{ ...openGate(60), pull: READY }],
    failed: [failedTask(31, { pull: FAILED })],
    held: [heldTask(5, { pull: FROM_THE_LOG })],
  },
);

/** Fifty: gates, failed and held tasks in turn, over three factories. */
export const MANY_WAITING = withCards(
  cardsOf(3).map((card, at) => ({
    ...card,
    openGates: at === 0 ? 17 : 0,
    counts: {
      ...card.counts,
      waiting_gate: at === 0 ? 17 : 0,
      failed: at === 1 ? 17 : 0,
    },
  })),
  {
    gates: Array.from({ length: 17 }, (_, at) => openGate(at * 3)),
    failed: Array.from({ length: 17 }, (_, at) => failedTask(at * 3 + 1)),
    held: Array.from({ length: 16 }, (_, at) => heldTask(at * 3 + 2)),
  },
);

export const NO_FACTORY = withCards([]);
export const ONE_FACTORY = withCards(cardsOf(1));

/** One factory, and a row of each kind of its own in the Inbox. */
export const ONE_FACTORY_WAITS = withCards(cardsOf(1), {
  gates: [openGate(60)],
  failed: [failedTask(30)],
  held: [heldTask(6)],
});

/** Of three factories the last has merged nothing in 30 days. */
export const ONE_MERGED_NONE = madeUpHeadlines(NOTHING_WAITING, (at) =>
  at === 2 ? nothingMerged() : madeUpNumbers(9 - at),
);

/** No factory has. */
export const NONE_MERGED = madeUpHeadlines(NOTHING_WAITING, nothingMerged);

export const SIX_FACTORIES = withCards(cardsOf(6));

const DAY = 24 * 60;

export const CANNOT_RUN = withCards([
  madeUpCard("storefront", 0, {
    thingsToFix: 2,
    lastTaskAt: minutesAgo(6 * DAY),
  }),
  // The server knows of no task that was created in it.
  madeUpCard("docs-site", 1, { thingsToFix: 1 }),
]);

const lacking = (name: string, at: number, roles: string[]) => ({
  factory: { id: madeUpId(name, at), name },
  diagnostics: [],
  readiness: {
    canRun: false,
    unmappedRoles: roles.map((role) => ({ role, workers: ["writer"] })),
    missingAdapters: [],
    missingCheckouts: [
      { repository: `example-org/${name}`, reason: "unmapped" },
    ],
    other: [],
  },
});

/** What each of the two factories lacks, and a control room a person started. */
export const WHAT_THEY_LACK = new Map<string, object>([
  [
    `/api/factory/${madeUpId("storefront", 0)}`,
    lacking("storefront", 0, ["editor"]),
  ],
  [`/api/factory/${madeUpId("docs-site", 1)}`, lacking("docs-site", 1, [])],
  [
    "/api/session",
    {
      acts: { kind: "person", name: "sam" },
      start: { may: true },
      token: "made-up",
    },
  ],
]);

/** What the server says of a folder that is no clone. */
export const NOT_A_CHECKOUT = {
  error: "~/code/elsewhere is not a git work tree",
  command: "ofs checkout example-org/docs-site '~/code/elsewhere'",
};

/** The server does not say whether a factory can run whose files do not validate. */
const { thingsToFix: _, ...BROKEN } = madeUpCard("storefront", 0, {
  fileErrors: 2,
  lastTaskAt: minutesAgo(2 * DAY),
});

export const FILES_DO_NOT_VALIDATE = withCards([
  BROKEN,
  madeUpCard("docs-site", 1),
]);

export const CANNOT_BE_SHOWN = withCards(cardsOf(1), {
  problems: [
    {
      id: madeUpId("docs-site", 1),
      name: "docs-site",
      kind: "schema",
      message:
        "its state was written by a newer version of the runtime; update this one to show it",
    },
  ],
});

export const RUNNER_NOT_RUNNING = withCards(
  cardsOf(2).map((card) => ({
    ...card,
    listed: {
      waiting: [],
      answered: [],
      running: [],
      paused: ["t-paused1", "t-paused2"],
      retrying: [],
      limits: [],
      queued: card.counts.queued,
      blocked: 0,
      held: 0,
      failed: 0,
    },
  })),
  {
    machine: { slotsUsed: 0, limit: 4, runtimeAlive: false },
    queued: 12,
  },
);

const LONG_NAME =
  "storefront-checkout-and-payments-for-every-region-and-every-currency-with-a-name-that-does-not-fit";
const LONG_REF = { id: madeUpId(LONG_NAME, 0), name: LONG_NAME };

export const LONG_NAMES = withCards(
  // Two checkouts of one factory have one name.
  [madeUpCard(LONG_NAME, 0, { openGates: 1 }), madeUpCard(LONG_NAME, 1)],
  {
    gates: [
      madeUpGate(LONG_REF, "long", {
        name: `rewrite-${LONG_NAME}`,
        ticket: `X-${LONG_NAME}`,
        question: `Ship the change to ${LONG_NAME}, although it changes how every customer pays?`,
      }),
    ],
    failed: [
      failedTask(4, {
        factory: LONG_REF,
        failureReason: `no checkout of ${LONG_NAME}`,
        stage: `check-${LONG_NAME}`,
      }),
    ],
  },
);

/** From a server of the version before the fields that are optional. */
export const FIELDS_ABSENT = ((): OverviewResponse => {
  const { held: _held, ...rest } = withCards(
    cardsOf(1).map(
      ({
        completedWeek: _week,
        thingsToFix: _fix,
        fileErrors: _err,
        ...card
      }) => card,
    ),
    // Neither how a task was started nor the stage it failed at.
    {
      gates: [openGate(9)].map(({ startedBy: _by, ...gate }) => gate),
      failed: [failedTask(12)].map(
        ({ startedBy: _by, stage: _stage, ...task }) => task,
      ),
    },
  );
  return rest;
})();
