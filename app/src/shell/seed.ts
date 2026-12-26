/**
 * A made-up server for the shell, in each state it can be in: what the workbench
 * (`/workbench/shell?state=<id>`), the unit tests and the browser tests draw. Every name in it is
 * made up. It answers as the server's API does, so the shell under it is the one people use. The
 * states of a page, and its answers, are in the page's folder and come here by `pages/benches.ts`, which finds them;
 * each is at `<page>/<state>`.
 */
import { z } from "zod";
import { RUNNER_PATH } from "../../../src/app/act.ts";
import type { OverviewResponse } from "../../../src/ui/server/api-types.ts";
import type { RunnerResponse } from "../../../src/ui/server/api/runner-types.ts";
import type { Send } from "../data/acts.ts";
import type { OpenStream } from "../data/live.ts";
import {
  madeUpCard,
  madeUpGate,
  madeUpId,
  madeUpOverview,
  minutesAgo,
} from "../data/made-up.ts";
import type { Ask } from "../data/reads.ts";
import { type PageBench, type PageState, PlainText } from "../pages/bench.ts";
import { BENCHES } from "../pages/benches.ts";
import { isExperimental, switchExperimental } from "./experimental.ts";
import type { PluginPage } from "./navigation.ts";
import { keptAddresses } from "./kept-addresses.ts";
import type { Allowed, Notice } from "./notices.ts";
import { keeping, SeededStream } from "./seed-browser.ts";
import type { SeedNumbers } from "./seed-headlines.ts";
import { headlinesIn, NUMBER_STATES } from "./seed-headlines.ts";
import type { Services } from "./services.ts";

/** A factory of a state: its name, with what differs from one that is ready. */
interface SeedFactory {
  readonly name: string;
  /** Null for a folder outside git. */
  readonly branch?: string | null;
  readonly errors?: number;
  readonly canRun?: boolean;
  /** Its state cannot be read: it is among the overview's problems. */
  readonly hidden?: boolean;
}

/** Factories that are ready, by name. */
const ready = (...names: readonly string[]): SeedFactory[] =>
  names.map((name) => ({ name }));

const Report = z.object({
  proposals: z.array(z.object({ state: z.string() })),
});

interface Seed {
  readonly factories: readonly SeedFactory[];
  /** How many gates of the first factory are open, and how many of its proposals. */
  readonly gates: number;
  readonly proposals: number;
  readonly runtimeAlive: boolean;
  /** What the server says of the runner beside that; without it the server is an older one. */
  readonly runner?: RunnerResponse;
  readonly stream: "live" | "paused" | "never";
  /** How many gates open just after the page has been drawn. */
  readonly opening: number;
  readonly rail: boolean;
  readonly actor: string;
  /** The tasks that changed last, newest first: the name of each. */
  readonly recent: readonly string[];
  /** The names of the address after the factory's. */
  readonly at: string;
  readonly answers: "yes" | "not yet" | "no";
  /** Whether the server has the routes of the frame; an older one has not. */
  readonly frame: boolean;
  readonly pluginPages: readonly PluginPage[];
  /** Whether this browser has the experimental features switched on. */
  readonly experimental: boolean;
  /** What it says of the numbers of 30 days, where that is not each factory's plain ones. */
  readonly numbers?: SeedNumbers;
  /** The state of a page: what the server says of it. */
  readonly page?: PageState;
}

const PLAIN: Seed = {
  factories: ready("storefront", "docs-site", "release-train"),
  gates: 2,
  proposals: 1,
  runtimeAlive: true,
  stream: "live",
  opening: 0,
  rail: false,
  actor: "release-desk",
  recent: ["checkout-limits", "search-index", "gift-message", "tax-rounding"],
  at: "tasks",
  answers: "yes",
  frame: true,
  pluginPages: [],
  experimental: false,
};

const LONG_NAME =
  "storefront-checkout-and-payments-for-every-region-and-every-currency-with-a-name-that-does-not-fit";

/** A factory in each state the sidebar tells apart. */
const PROBLEMS: readonly SeedFactory[] = [
  { name: "storefront" },
  { name: "docs-site", canRun: false },
  { name: "release-train", errors: 2, canRun: false },
  { name: "billing", errors: 1, canRun: false },
  { name: "support-desk", hidden: true },
  { name: "scratch", branch: null },
];

/** The clock of the made-up server, and that many minutes before it. */
const NOW = new Date(2026, 0, 15, 10, 42);
const before = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000).toISOString();

/** A runner that runs no task. */
const RUNNER: RunnerResponse = {
  now: NOW.toISOString(),
  home: ".ofs",
  alive: true,
  pid: 48213,
  startedAt: before(120),
  running: 0,
  limit: 4,
  serves: false,
};

/** A state: its name, and how it differs from the plain one. */
type Difference = Partial<Seed> & { readonly name: string };

/** The states of the frame, by the id in the address. */
export const SEEDS: ReadonlyMap<string, Difference> = new Map<
  string,
  Difference
>([
  ["runner-alive", { name: "Runner online" }],
  ["runner-not-alive", { name: "Runner offline", runtimeAlive: false }],
  [
    "runner-works",
    {
      name: "Runner online: a task did something 3 minutes ago",
      runner: { ...RUNNER, running: 2, lastActivity: before(3) },
    },
  ],
  ["runner-rests", { name: "Runner online: it runs no task", runner: RUNNER }],
  ["live", { name: "Live" }],
  ["paused", { name: "Paused and retrying", stream: "paused" }],
  ["never-connected", { name: "Never connected", stream: "never" }],
  ["dashboard", { name: "At the Dashboard", at: "dashboard" }],
  ["no-factory", { name: "No factory", factories: [], recent: [] }],
  ["one-factory", { name: "One factory", factories: ready("storefront") }],
  [
    "six-factories",
    {
      name: "Six factories",
      factories: ready(
        "storefront",
        "docs-site",
        "release-train",
        "billing",
        "support-desk",
        "data-pipeline",
      ),
    },
  ],
  [
    "many-factories",
    {
      name: "Many factories",
      factories: Array.from({ length: 24 }, (_, at) => ({
        name: `factory-${at + 1}`,
      })),
    },
  ],
  ["problem-states", { name: "A factory in each state", factories: PROBLEMS }],
  [
    "long-name",
    {
      name: "Long names",
      factories: [
        { name: LONG_NAME, branch: `feature/${LONG_NAME}` },
        { name: `docs-site-${LONG_NAME}`, canRun: false },
      ],
      actor: `release-desk-${LONG_NAME}`,
      recent: [`checkout-limits-${LONG_NAME}`, "search-index"],
      pluginPages: [
        { id: "example.qa/quality", title: `Quality ${LONG_NAME}` },
      ],
    },
  ],
  ["nothing-recent", { name: "Nothing recent", recent: [] }],
  [
    "counts-0",
    { name: "Counts of 0", gates: 0, proposals: 0, experimental: true },
  ],
  [
    "counts-1",
    { name: "Counts of 1", gates: 1, proposals: 1, experimental: true },
  ],
  [
    "counts-over-99",
    { name: "Counts over 99", gates: 132, proposals: 100, experimental: true },
  ],
  ["gate-opens", { name: "A gate opens", opening: 1 }],
  ["gates-open", { name: "Several gates open at once", opening: 3 }],
  ["rail", { name: "Collapsed to a rail", rail: true, factories: PROBLEMS }],
  ["actor", { name: "With the name of the actor" }],
  [
    "no-actor",
    { name: "A server that does not say who is here", frame: false },
  ],
  ["not-found", { name: "An address with no page", at: "no-such-page" }],
  [
    "plugin-page",
    {
      name: "With the page of a plugin",
      at: "views/example.qa/quality",
      pluginPages: [{ id: "example.qa/quality", title: "Quality" }],
    },
  ],
  [
    "plugin-view",
    {
      name: "A factory with a plugin's view",
      pluginPages: [{ id: "example.qa/qa-cycles", title: "QA cycles" }],
    },
  ],
  [
    "experimental",
    { name: "Experimental features switched on", experimental: true },
  ],
  [
    "switched-off",
    { name: "An experimental page, switched off", at: "scorers" },
  ],
  ...NUMBER_STATES,
  ["loading", { name: "Not answered yet", answers: "not yet" }],
  [
    "unavailable",
    { name: "The server does not answer", answers: "no", stream: "never" },
  ],
]);

/** The id of a page's state in the address. */
export const pageStateId = (page: string, state: string) => `${page}/${state}`;

/** The state of the frame with that id, or of a page: the frame's plain one with the page's answers. */
function differenceOf(
  id: string,
  pages: Readonly<Record<string, PageBench>>,
): Difference | undefined {
  const [of = "", state = ""] = id.split("/");
  const page = Object.hasOwn(pages, of) ? pages[of]?.get(state) : undefined;
  if (page === undefined) return SEEDS.get(id);
  const { name, at = of, server: answers = "yes" } = page;
  const stream = answers === "no" ? "never" : "live";
  // A page of an experimental feature is there only while those are switched on.
  const experimental = page.experimental ?? isExperimental(of);
  return { name, at, page, answers, stream, experimental };
}

const TASKS = ["checkout-limits", "search-index", "gift-message"];

/** How long before the server's clock each recent task changed, in minutes. */
const AGES = [12, 18, 60 * 5, 60 * 49];
const STATUSES = ["waiting_gate", "running", "failed", "completed"];

/** The whole answer of `/api/overview`, as the Dashboard reads it too. */
function overviewOf(seed: Seed): OverviewResponse {
  const all = seed.factories.map((factory, at) => ({
    hidden: factory.hidden === true,
    card: madeUpCard(factory.name, at, {
      openGates: at === 0 ? seed.gates : 0,
    }),
  }));
  const factories = all.filter(({ hidden }) => !hidden).map(({ card }) => card);
  const [first] = factories;
  return madeUpOverview({
    machine: { slotsUsed: 2, limit: 4, runtimeAlive: seed.runtimeAlive },
    gates:
      first === undefined
        ? []
        : Array.from({ length: seed.gates }, (_, at) =>
            madeUpGate(first, `open${at}`, {
              taskTitle: `Task ${at + 1}`,
              openedAt: minutesAgo(at + 1),
            }),
          ),
    factories,
    problems: all
      .filter(({ hidden }) => hidden)
      .map(({ card }) => ({
        id: card.id,
        name: card.name,
        kind: "error" as const,
        message: "Made up",
      })),
    registered: all.length,
  });
}

/** `/api/frame` of a state: its tasks are of its factories in turn. */
function frameOf(seed: Seed, overview: OverviewResponse) {
  const { factories } = overview;
  return {
    now: NOW.toISOString(),
    version: "0.0.0-made-up",
    actor: { name: seed.actor },
    recent: seed.recent.flatMap((name, at) => {
      const factory = factories[at % Math.max(factories.length, 1)];
      const age = (AGES[at] ?? 0) * 60_000;
      if (factory === undefined) return [];
      return {
        factory: { id: factory.id, name: factory.name },
        id: `t-recent${at}`,
        name,
        title: "Made up",
        status: STATUSES[at % STATUSES.length],
        changedAt: new Date(NOW.getTime() - age).toISOString(),
      };
    }),
  };
}

/**
 * `/api/frame/factories` of a state. In the state of a page the sidebar says of each factory what
 * the page's own answer says of it.
 */
const statesOf = (seed: Seed) => ({
  factories:
    seed.page?.overview?.factories.map((card) => ({
      id: card.id,
      branch: "main",
      errors: card.fileErrors ?? 0,
      canRun: (card.thingsToFix ?? 0) === 0 && (card.fileErrors ?? 0) === 0,
    })) ??
    seed.factories.map((factory, at) => ({
      id: madeUpId(factory.name, at),
      ...(factory.branch !== null && { branch: factory.branch ?? "main" }),
      errors: factory.errors ?? 0,
      canRun: factory.canRun ?? true,
    })),
});

/** What it answers of the frame and of every factory's numbers; undefined for any other path. */
function alwaysOf(seed: Seed, overview: OverviewResponse, path: string) {
  if (path === RUNNER_PATH) return seed.runner;
  if (path === "/api/headlines") return headlinesIn(seed.numbers, overview);
  if (!seed.frame) return undefined;
  if (path === "/api/frame") return frameOf(seed, overview);
  return path === "/api/frame/factories" ? statesOf(seed) : undefined;
}

export interface SeededServer {
  /** Of the state. */
  readonly name: string;
  readonly services: Services;
  /** The acts that were sent to it, oldest first: the path and the body of each. */
  readonly sent: readonly (readonly [path: string, body: unknown])[];
  /** What the system was asked to say, oldest first. */
  readonly said: readonly Notice[];
  /** That many gates of the first factory open, and the stream tells of each. */
  readonly openGates: (count: number) => void;
  readonly breakStream: () => void;
  readonly returnStream: () => void;
}

/** After the page is drawn, so what comes is seen to come. */
const OPENS_AFTER_MS = 400;

export function seededServer(
  id: string,
  /** The states of the pages that are built, unless a test gives others. */
  pages: Readonly<Record<string, PageBench>> = BENCHES,
): SeededServer | undefined {
  const state = differenceOf(id, pages);
  if (state === undefined) return undefined;
  const seed: Seed = { ...PLAIN, ...state };
  let overview: OverviewResponse = seed.page?.overview ?? overviewOf(seed);
  let toOpen = seed.opening;
  const first = overview.factories[0];
  const streams = new Set<SeededStream>();
  const sayAll = (type: string, data?: string) => {
    for (const stream of streams) stream.say(type, data);
  };

  function openGates(count: number): void {
    if (first === undefined) return;
    const opened = Array.from({ length: count }, (_, at) => {
      const number = overview.gates.length + at;
      const name = TASKS[at % TASKS.length] ?? "gift-message";
      return madeUpGate(first, `new${number}`, { name });
    });
    overview = {
      ...overview,
      gates: [...overview.gates, ...opened],
      factories: overview.factories.map((one) =>
        one.id === first.id
          ? { ...one, openGates: one.openGates + count }
          : one,
      ),
    };
    for (const { taskId } of opened)
      sayAll(
        "append",
        JSON.stringify({ factoryId: first.id, taskId, type: "gate.opened" }),
      );
  }

  const sent: [path: string, body: unknown][] = [];
  /** What an act it took changed: the answers it gives since. */
  let since: ReadonlyMap<string, object> = new Map();
  const send: Send = async (path, _token, body) => {
    sent.push([path, body]);
    const act = seed.page?.act;
    if (act === undefined) return new Response("{}", { status: 404 });
    if (act.status === "never") return new Promise(() => {});
    if (act.after !== undefined && first !== undefined) {
      since = act.after.answers;
      const event = { factoryId: first.id, taskId: act.after.task };
      sayAll("append", JSON.stringify({ ...event, type: "gate.answered" }));
    }
    return new Response(JSON.stringify(act.says ?? {}), { status: act.status });
  };

  const ask: Ask = async (path) => {
    if (seed.answers === "not yet") return new Promise(() => {});
    if (seed.answers === "no") throw new Error("the made-up server is off");
    const given = (at: string) => since.get(at) ?? seed.page?.answers?.get(at);
    const answer = given(path);
    if (answer instanceof PlainText) return new Response(answer.text);
    if (answer !== undefined) return new Response(JSON.stringify(answer));
    const { pathname, search } = new URL(path, "http://seed.invalid");
    if (seed.page?.awaited?.includes(pathname)) return new Promise(() => {});
    if (pathname === "/api/overview") {
      if (toOpen > 0) setTimeout(openGates, OPENS_AFTER_MS, toOpen);
      toOpen = 0;
      return new Response(JSON.stringify(overview));
    }
    const always = await alwaysOf(seed, overview, pathname);
    if (always !== undefined) return new Response(JSON.stringify(always));
    if (pathname === "/api/frame/proposals") {
      // In the state of a page, as many as the page's own report lists.
      const listed = Report.safeParse(given(`/api/improve${search}`)).data;
      const open =
        listed?.proposals.filter((one) => one.state === "open").length ??
        seed.proposals;
      return new Response(JSON.stringify({ open }));
    }
    return new Response("{}", { status: 404 });
  };

  const openStream: OpenStream = () => {
    const stream = new SeededStream((closed) => streams.delete(closed));
    streams.add(stream);
    setTimeout(() => {
      if (seed.stream !== "never") stream.say("hello");
      if (seed.stream !== "live") stream.say("error");
    });
    return stream;
  };

  const storage = keeping(
    new Map([["ofs-app-rail", String(seed.rail)], ...(seed.page?.kept ?? [])]),
  );
  if (seed.experimental) switchExperimental(() => storage, true);
  const session = keeping(new Map());
  const said: Notice[] = [];
  // The reader has not been asked yet, and answers as the state says.
  let allowed: Allowed = seed.page?.notices?.before ?? "default";

  return {
    name: state.name,
    sent,
    said,
    services: {
      ask,
      send,
      openStream,
      openStorage: () => storage,
      openSession: () => session,
      addresses: keptAddresses(first ? `/${first.id}/${seed.at}` : "/"),
      notices: {
        allowed: () => allowed,
        ask: async () => {
          if (allowed === "default")
            allowed = seed.page?.notices?.answer ?? "granted";
          return allowed;
        },
        show: (notice) => void said.push(notice),
      },
      now: () => NOW,
      pluginPages: seed.pluginPages,
    },
    openGates,
    breakStream: () => sayAll("error"),
    returnStream: () => sayAll("hello"),
  };
}
