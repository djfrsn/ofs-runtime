/**
 * Made-up answers of `/api/contributions` for the workbench and the tests: plugins in every state
 * of delivery, and a view in every state a place draws. Every name is made up.
 */
import type {
  ContributedPlugin,
  ContributedView,
  ContributionsResponse,
} from "../../../src/ui/server/api/contributions-types.ts";
import { minutesAgo } from "../data/made-up.ts";
import { UNBROKEN } from "../kit/samples.ts";
import { contributionsPath } from "./reads.ts";

const NOW = minutesAgo(0);

/** Markup a plugin may send as text: the page draws the characters, never the element. */
export const MARKUP = '<img src=x onerror="alert(1)"> <b>bold</b>';

const delivery = (
  state: "none" | "working" | "retrying" | "paused",
  more: Partial<NonNullable<ContributedPlugin["enabled"]>["delivery"]> = {},
) => ({ state, delivered: 0, failures: 0, ...more });

function plugin(
  id: string,
  name: string,
  enabled?: Partial<NonNullable<ContributedPlugin["enabled"]>>,
): ContributedPlugin {
  return {
    id,
    name,
    version: "0.1.0",
    source: "installed",
    asks: ["storage:own", "ui:contribute"],
    subscribes: [
      { type: "task.created", version: 1, experimental: false },
      { type: "task.ended", version: 1, experimental: false },
    ],
    credentials: [],
    missing: [],
    elsewhere: 0,
    ...(enabled !== undefined && {
      enabled: {
        since: minutesAgo(60 * 24 * 3),
        permissions: ["storage:own", "ui:contribute"],
        asksMore: false,
        delivery: delivery("working", {
          delivered: 41,
          lastAt: minutesAgo(4),
          lastMs: 180,
        }),
        declares: [],
        ...enabled,
      },
    }),
  };
}

const CHECKS = "example.checks";
const SLOW = "example.slow";
const missingToken = (id: string, name: string) => ({
  kind: "credential" as const,
  name,
  command: `ofs plugin set ${id} ${name} --from-env <variable> --factory storefront-00000001`,
});

const BROKEN = "example.broken";

export const PLUGINS: readonly ContributedPlugin[] = [
  plugin(BROKEN, "Broken view", {
    declares: [{ id: `${BROKEN}/panel`, attach: "factory", title: "Panel" }],
  }),
  plugin(CHECKS, "Checks", {
    declares: [
      { id: `${CHECKS}/health`, attach: "factory", title: "Health" },
      { id: `${CHECKS}/overview`, attach: "page", title: "Checks overview" },
      { id: `${CHECKS}/task`, attach: "task", title: "Checks" },
    ],
    delivery: delivery("working", {
      delivered: 41,
      lastAt: minutesAgo(4),
      lastMs: 180,
      skipped: {
        count: 2,
        last: {
          type: "task.completed",
          at: minutesAgo(30),
          reason: "a newer runtime wrote it",
        },
      },
    }),
  }),
  plugin("example.late", "Late", {
    delivery: delivery("retrying", {
      delivered: 12,
      failures: 2,
      lastAt: minutesAgo(120),
      retryAt: minutesAgo(-11),
    }),
  }),
  plugin("example.more", "Asks for more", { asksMore: true }),
  plugin("example.new", "New here", { delivery: delivery("none") }),
  plugin(SLOW, "Slow sync", {
    declares: [{ id: `${SLOW}/sync`, attach: "factory", title: "Sync" }],
    delivery: delivery("paused", {
      delivered: 18,
      failures: 5,
      lastAt: minutesAgo(60 * 26),
      pausedAt: minutesAgo(60 * 2),
    }),
  }),
  {
    ...plugin("example.token", "Needs a token", {}),
    credentials: ["token"],
    missing: [missingToken("example.token", "token")],
  },
  {
    ...plugin("example.quiet", "Quiet"),
    credentials: ["qa"],
    missing: [missingToken("example.quiet", "qa")],
    elsewhere: 1,
  },
  { ...plugin("example.linked", "Linked"), source: "linked" },
];

const body = (words: string): NonNullable<ContributedView["view"]> => ({
  id: "-",
  attach: "factory",
  title: "-",
  components: 0,
  body: [{ type: "text", text: words }],
});

function view(
  id: string,
  attach: ContributedView["attach"],
  title: string,
  more: Partial<ContributedView> & { words?: string; word?: string } = {},
): ContributedView {
  const { words, word, ...rest } = more;
  const [of = ""] = id.split("/");
  const drawn = body(words ?? `What ${of} says here.`);
  return {
    plugin: of,
    id,
    attach,
    title,
    state: "fresh",
    at: minutesAgo(4),
    view: {
      ...drawn,
      id,
      attach,
      title,
      ...(word !== undefined && {
        summary: {
          status: { tone: "good", word },
          statistics: [{ label: "Checks", value: 12 }],
        },
      }),
    },
    ...rest,
  };
}

const unavailable = (id: string, title: string): ContributedView => ({
  plugin: id.split("/")[0] ?? "",
  id,
  attach: "factory",
  title,
  state: "unavailable",
});

const refused = (
  id: string,
  attach: ContributedView["attach"],
): ContributedView => ({
  plugin: BROKEN,
  id,
  attach,
  title: "Panel of a later version",
  state: "refused",
  at: minutesAgo(4),
  problems: [{ path: "body[0].colour", message: "is no field of the schema" }],
});

/** Views of a factory, one in each state a place draws. */
export const FACTORY_VIEWS: readonly ContributedView[] = [
  refused(`${BROKEN}/panel`, "factory"),
  view(`${CHECKS}/health`, "factory", "Health of the checks", {
    word: "Checks pass",
    words: `Text is drawn as written: ${MARKUP}`,
  }),
  unavailable(`${SLOW}/backlog`, "Backlog"),
  view(`${SLOW}/sync`, "factory", "Sync with the tracker", {
    state: "stale",
    at: minutesAgo(60 * 26),
  }),
];

const PAGE_VIEWS: readonly ContributedView[] = [
  view(`${CHECKS}/overview`, "page", "Checks overview"),
];

/** The task the made-up views and observations are of. */
export const TASK = "t-gate";

const TASK_VIEWS: readonly ContributedView[] = [
  view(`${CHECKS}/task`, "task", "Checks", {
    task: TASK,
    word: "Checks passed",
  }),
];

const OBSERVATIONS: ContributionsResponse["observations"] = [
  {
    plugin: CHECKS,
    gone: false,
    id: "o1",
    time: minutesAgo(30),
    kind: "check",
    status: "good",
    text: `The checks passed. ${MARKUP}`,
    link: { kind: "outside", url: "https://example.invalid/checks/1" },
  },
  {
    plugin: "example.gone",
    gone: true,
    id: "o2",
    time: minutesAgo(20),
    kind: "note",
    status: "warning",
    text: UNBROKEN,
  },
];

const answer = (
  factory: string,
  more: Partial<ContributionsResponse>,
): ContributionsResponse => ({
  version: 0,
  components: 0,
  now: NOW,
  factory,
  plugins: [],
  views: [],
  summaries: [],
  observations: [],
  kept: [],
  failed: [],
  left: { views: 0, observations: 0 },
  ...more,
});

const bare = ({ view: drawn, ...rest }: ContributedView): ContributedView =>
  drawn?.summary === undefined
    ? rest
    : { ...rest, view: { ...drawn, body: [] } };

/** Every answer the places of one factory ask for, by its address. */
export function madeUpContributions(
  factory: string,
  given: { readonly plugins?: readonly ContributedPlugin[] } = {},
): [string, ContributionsResponse][] {
  const plugins = [...(given.plugins ?? PLUGINS)];
  const any = plugins.some(({ enabled }) => enabled !== undefined);
  const factoryViews = any ? FACTORY_VIEWS : [];
  const pages = any ? PAGE_VIEWS : [];
  return [
    [
      contributionsPath(factory, { kind: "list" }),
      answer(factory, {
        plugins,
        views: [...factoryViews, ...pages].map(bare),
        kept: any ? [{ plugin: "example.gone", records: 4 }] : [],
        failed: any ? ["example.unread"] : [],
      }),
    ],
    [
      contributionsPath(factory, { kind: "bodies", of: "factory" }),
      answer(factory, { views: [...factoryViews] }),
    ],
    [
      contributionsPath(factory, { kind: "bodies", of: "page" }),
      answer(factory, { views: [...pages] }),
    ],
    [
      contributionsPath(factory, { kind: "task", task: TASK }),
      answer(factory, {
        views: any ? [...TASK_VIEWS] : [],
        observations: any ? OBSERVATIONS : [],
        left: { views: 0, observations: any ? 3 : 0 },
      }),
    ],
    [
      contributionsPath(factory, { kind: "summaries" }),
      answer(factory, {
        summaries: any
          ? [
              {
                plugin: CHECKS,
                id: `${CHECKS}/task`,
                task: TASK,
                status: { tone: "good", word: "Checks passed" },
                statistics: [{ label: "Checks", value: 12 }],
              },
            ]
          : [],
      }),
    ],
  ];
}
