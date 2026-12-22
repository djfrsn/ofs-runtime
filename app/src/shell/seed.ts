/**
 * A made-up server for the shell, in each state it can be in: what the workbench
 * (`/workbench/shell?state=<id>`), the unit tests and the browser tests draw. Every name in it is
 * made up. It answers as the server's API does, so the shell under it is the one people use.
 */
import type { OpenStream } from "../data/live.ts";
import type { Ask, OverviewData } from "../data/reads.ts";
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

/** The states, by the id in the address: the name of each, and how it differs from the plain one. */
export const SEEDS: ReadonlyMap<
  string,
  Partial<Seed> & { readonly name: string }
> = new Map([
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

/** Factory ids end in eight hexadecimal digits, as the runtime makes them. */
const idOf = (name: string, at: number) =>
  `${name}-${(at + 1).toString(16).padStart(8, "0")}`;

const TASKS = ["checkout-limits", "search-index", "gift-message"];

function overviewOf(seed: Seed): OverviewData {
  const factories = seed.factories.map((name, at) => ({
    id: idOf(name, at),
    name,
    openGates: at === 0 ? seed.gates : 0,
  }));
  const [first] = factories;
  return {
    machine: { slotsUsed: 2, limit: 4, runtimeAlive: seed.runtimeAlive },
    gates:
      first === undefined
        ? []
        : Array.from({ length: seed.gates }, (_, at) => ({
            id: `g-open-${at}`,
            factory: { id: first.id, name: first.name },
            taskId: `t-open${at}`,
            taskTitle: `Task ${at + 1}`,
          })),
    factories,
    problems: [],
    ...(seed.actor !== undefined && { actor: { name: seed.actor } }),
  };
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
  readonly services: Services;
  /** That many gates of the first factory open, and the stream tells of each. */
  readonly openGates: (count: number) => void;
  readonly breakStream: () => void;
  readonly returnStream: () => void;
}

/** After the page is drawn, so what comes is seen to come. */
const OPENS_AFTER_MS = 400;

export function seededServer(id: string): SeededServer | undefined {
  const state = SEEDS.get(id);
  if (state === undefined) return undefined;
  const seed: Seed = { ...PLAIN, ...state };
  let overview = overviewOf(seed);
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
      return {
        id: `g-new-${number}`,
        factory: { id: first.id, name: first.name },
        taskId: `t-new${number}`,
        name: TASKS[at % TASKS.length],
        taskTitle: "Made up",
      };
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
