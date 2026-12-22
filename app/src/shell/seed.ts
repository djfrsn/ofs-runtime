/**
 * A made-up server for the shell, in each state it can be in: what the workbench
 * (`/workbench/shell?state=<id>`), the unit tests and the browser tests draw. Every name in it is
 * made up. It answers as the server's API does, so the shell under it is the one people use. The
 * states of a page, and its answers, are in the page's folder and come here by `pages/benches.ts`;
 * each is at `<page>/<state>`.
 */
import type { OverviewResponse } from "../../../src/ui/server/api-types.ts";
import type { OpenStream } from "../data/live.ts";
import {
  madeUpCard,
  madeUpGate,
  madeUpOverview,
  minutesAgo,
} from "../data/made-up.ts";
import type { Ask } from "../data/reads.ts";
import type { PageBench, PageState } from "../pages/bench.ts";
import * as benches from "../pages/benches.ts";
import type { PluginPage } from "./navigation.ts";
import type { Addresses, Services } from "./services.ts";

interface Seed {
  readonly factories: readonly string[];
  /** How many gates of the first factory are open, and how many of its proposals. */
  readonly gates: number;
  readonly proposals: number;
  readonly runtimeAlive: boolean;
  readonly stream: "live" | "paused" | "never";
  /** How many gates open just after the page has been drawn. */
  readonly opening: number;
  readonly rail: boolean;
  readonly actor: string | undefined;
  /** The names of the address after the factory's. */
  readonly at: string;
  readonly answers: "yes" | "not yet" | "no";
  readonly pluginPages: readonly PluginPage[];
  /** The state of a page: what the server says of it. */
  readonly page?: PageState;
}

const PLAIN: Seed = {
  factories: ["storefront", "docs-site", "release-train"],
  gates: 2,
  proposals: 1,
  runtimeAlive: true,
  stream: "live",
  opening: 0,
  rail: false,
  actor: "release-desk",
  at: "inbox",
  answers: "yes",
  pluginPages: [],
};

const LONG_NAME =
  "storefront-checkout-and-payments-for-every-region-and-every-currency-with-a-name-that-does-not-fit";

/** A state: its name, and how it differs from the plain one. */
type Difference = Partial<Seed> & { readonly name: string };

/** The states of the frame, by the id in the address. */
export const SEEDS: ReadonlyMap<string, Difference> = new Map([
  ["runner-alive", { name: "Runner alive" }],
  ["runner-not-alive", { name: "Runner not alive", runtimeAlive: false }],
  ["live", { name: "Live" }],
  ["paused", { name: "Paused and retrying", stream: "paused" }],
  ["never-connected", { name: "Never connected", stream: "never" }],
  ["no-factory", { name: "No factory", factories: [] }],
  ["one-factory", { name: "One factory", factories: ["storefront"] }],
  [
    "many-factories",
    {
      name: "Many factories",
      factories: Array.from({ length: 24 }, (_, at) => `factory-${at + 1}`),
    },
  ],
  [
    "long-name",
    {
      name: "A factory with a very long name",
      factories: [LONG_NAME, "docs-site"],
    },
  ],
  ["counts-0", { name: "Counts of 0", gates: 0, proposals: 0 }],
  ["counts-1", { name: "Counts of 1", gates: 1, proposals: 1 }],
  ["counts-over-99", { name: "Counts over 99", gates: 132, proposals: 100 }],
  ["gate-opens", { name: "A gate opens", opening: 1 }],
  ["gates-open", { name: "Several gates open at once", opening: 3 }],
  ["rail", { name: "Collapsed to a rail", rail: true }],
  ["actor", { name: "With the name of the actor" }],
  ["no-actor", { name: "Without the name of the actor", actor: undefined }],
  ["not-found", { name: "An address with no page", at: "no-such-page" }],
  [
    "plugin-page",
    {
      name: "With the page of a plugin",
      at: "views/example.qa/quality",
      pluginPages: [{ id: "example.qa/quality", title: "Quality" }],
    },
  ],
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
  return { name, at, page, answers, stream };
}

const TASKS = ["checkout-limits", "search-index", "gift-message"];

/** The API has no name of who is at the page yet; the frame is ready for one (`data/reads.ts`). */
type Overview = OverviewResponse & { readonly actor?: { name: string } };

function overviewOf(seed: Seed): Overview {
  const factories = seed.factories.map((name, at) =>
    madeUpCard(name, at, { openGates: at === 0 ? seed.gates : 0 }),
  );
  const [first] = factories;
  const overview = madeUpOverview({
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
    registered: factories.length,
  });
  return seed.actor === undefined
    ? overview
    : { ...overview, actor: { name: seed.actor } };
}

/** Addresses that are kept here and not in the browser's history. */
function keptAddresses(first: string): Addresses {
  let address = first;
  const listeners = new Set<() => void>();
  const change = (next: string) => {
    address = next;
    for (const listener of listeners) listener();
  };
  return {
    current: () => address,
    go: change,
    replace: change,
    leave: change,
    follow: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** A stream that opens and fails as it is told. */
class SeededStream extends EventTarget {
  /** Connecting, as an `EventSource` is while it retries by itself. */
  readonly readyState = 0;
  readonly #closed: (stream: SeededStream) => void;

  constructor(closed: (stream: SeededStream) => void) {
    super();
    this.#closed = closed;
  }

  say(type: string, data?: string): void {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }

  close(): void {
    this.#closed(this);
  }
}

export interface SeededServer {
  /** Of the state. */
  readonly name: string;
  readonly services: Services;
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
  pages: Readonly<Record<string, PageBench>> = benches,
): SeededServer | undefined {
  const state = differenceOf(id, pages);
  if (state === undefined) return undefined;
  const seed: Seed = { ...PLAIN, ...state };
  let overview: Overview = seed.page?.overview ?? overviewOf(seed);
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

  const ask: Ask = async (path) => {
    if (seed.answers === "not yet") return new Promise(() => {});
    if (seed.answers === "no") throw new Error("the made-up server is off");
    const answer = seed.page?.answers?.get(path);
    if (answer !== undefined) return new Response(JSON.stringify(answer));
    const { pathname } = new URL(path, "http://seed.invalid");
    if (pathname === "/api/overview") {
      if (toOpen > 0) setTimeout(openGates, OPENS_AFTER_MS, toOpen);
      toOpen = 0;
      return new Response(JSON.stringify(overview));
    }
    if (pathname === "/api/improve") {
      const proposals = Array.from({ length: seed.proposals }, () => ({
        state: "open",
      }));
      return new Response(JSON.stringify({ proposals }));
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

  const kept = new Map([["ofs-app-rail", String(seed.rail)]]);
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };

  return {
    name: state.name,
    services: {
      ask,
      openStream,
      openStorage: () => storage,
      addresses: keptAddresses(first ? `/${first.id}/${seed.at}` : "/"),
      now: () => new Date(2026, 0, 15, 10, 42),
      pluginPages: seed.pluginPages,
    },
    openGates,
    breakStream: () => sayAll("error"),
    returnStream: () => sayAll("hello"),
  };
}
