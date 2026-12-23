/**
 * The states of the first-run pages over a made-up server, each at `/workbench/setup?state=<id>`.
 * Every name here is made up. An act the state's server takes changes what it answers after, as
 * the real one does: a factory that is registered is there, a repository that is mapped has its
 * checkout.
 */
import {
  RUNNER_ACT_PATH,
  RUNNER_PATH,
  type Session,
} from "../../../src/app/act.ts";
import {
  CHECKOUT_PATH,
  type CheckedOut,
  CheckoutBody,
  REGISTER_PATH,
  type Registered,
  type SetupRefused,
} from "../../../src/app/setup.ts";
import type { Send } from "../data/acts.ts";
import { madeUpCard, madeUpOverview } from "../data/made-up.ts";
import type { Ask } from "../data/reads.ts";
import type { Addresses, Services } from "../shell/services.ts";
import { SETUP, stepAddress } from "./address.ts";
import type { Factory, Machine } from "./reads.ts";

const ID = "storefront-1a2b3c4d";
const NAME = "storefront";
const WEB = "example/storefront";
const API = "example/checkout-api";

const PERSON: Session = {
  acts: { kind: "person", name: "sam" },
  start: { may: true },
  token: "made-up",
};
const AGENT: Session = {
  acts: {
    kind: "none",
    reason:
      "This control room was started by an agent, so it does no person's act.",
  },
};
const DELEGATE: Session = { acts: { kind: "delegate", name: "night-shift" } };

const agent = (
  type: string,
  program: boolean,
  setUp: boolean,
  chosen = false,
) => ({
  type,
  program,
  chosen,
  setUp,
});

const MACHINE: Machine = {
  config: "ok",
  runtime: { version: "0.2.8", home: "default" },
  runner: { alive: false },
  harness: { type: "claude-code", source: "default", usable: true },
  agents: [
    agent("claude-code", true, true, true),
    agent("codex", true, false),
    agent("opencode", false, false),
  ],
  roles: [
    { role: "implementer", adapter: "claude-code", model: "opus" },
    { role: "reviewer", adapter: "claude-code", model: "sonnet" },
  ],
  factories: [],
};

const RUNNING: Machine = { ...MACHINE, runner: { alive: true, pid: 4821 } };

const NO_AGENT: Machine = {
  ...MACHINE,
  harness: { type: "claude-code", source: "default", usable: false },
  agents: [
    agent("claude-code", false, false, true),
    agent("codex", false, false),
    agent("opencode", false, false),
  ],
};

const edge = (to: string) => ({ to });
const leaf = (
  name: string,
  scope: string,
  to: string[],
  gates: string[] = [],
) => ({
  name,
  scope,
  kind: "leaf" as const,
  worker: scope === "root" ? "foreman" : "implementer",
  gates: gates.map((gate) => ({ name: gate })),
  to: to.map(edge),
});

const BLUEPRINT: NonNullable<Factory["blueprint"]> = {
  scopes: [
    {
      name: "root",
      worker: "foreman",
      start: [edge("plan")],
      stages: ["plan", "build", "report"],
      depth: 0,
    },
    {
      name: "build",
      worker: "implementer",
      start: [edge("implement")],
      stages: ["implement", "review"],
      depth: 1,
    },
  ],
  stages: [
    leaf("plan", "root", ["build", "plan"], ["plan_approval"]),
    { ...leaf("build", "root", ["report", "plan"]), kind: "scope" },
    leaf("implement", "build", ["review"]),
    leaf("review", "build", ["implement", "END"], ["risky_change"]),
    leaf("report", "root", ["END"]),
  ],
};

const lacks = (...repositories: string[]): Factory => ({
  factory: {
    id: ID,
    name: NAME,
    description: "Plans, implements and reviews small changes to the shop.",
  },
  blueprint: BLUEPRINT,
  diagnostics: [],
  readiness: {
    canRun: repositories.length === 0,
    unmappedRoles: [],
    missingAdapters: [],
    missingCheckouts: repositories.map((repository) => ({
      repository: `github:${repository}`,
      reason: "unmapped",
    })),
    other: [],
  },
});

const INVALID: Factory = {
  ...lacks(WEB),
  blueprint: undefined,
  diagnostics: [
    { severity: "error", message: "workers/reviewer.md: no such file" },
    { severity: "error", message: "stage review: unknown worker reviewer" },
  ],
  readiness: {
    ...lacks(WEB).readiness,
    unmappedRoles: [{ role: "editor", workers: ["writer"] }],
    missingAdapters: [{ adapter: "codex", workers: ["reviewer"] }],
  },
};

const LONG =
  "a-factory-with-a-name-that-is-much-longer-than-any-name-should-be";
const LONG_FACTORY: Factory = {
  ...lacks(`example/${LONG}`),
  factory: { id: ID, name: LONG, description: `${LONG} `.repeat(6).trim() },
};

const REGISTERED: Registered = {
  factory: { id: ID, name: NAME },
  created: true,
  repositories: [
    { repository: `github:${WEB}`, mapped: false },
    { repository: `github:${API}`, mapped: false },
  ],
  notes: [],
};

const NOT_A_FACTORY: SetupRefused = {
  error: "~/code/storefront is not a factory: it has no factory.yaml",
  command: "ofs register '~/code/storefront'",
};

const DOES_NOT_VALIDATE: SetupRefused = {
  error: "the factory at ~/code/storefront/factory does not validate",
  command: "ofs register '~/code/storefront/factory'",
  problems: [
    "factory.yaml: stage review names the worker reviewer, which has no file",
    "workers/implementer.md: the front matter has no role",
  ],
};

const NOT_A_CHECKOUT: SetupRefused = {
  error: "~/code/elsewhere is not a git work tree",
  command: `ofs checkout github:${WEB} '~/code/elsewhere'`,
};

export interface SetupState {
  readonly name: string;
  readonly at: string;
  readonly session?: Session;
  readonly machine?: Machine;
  /** No factory is registered without it. */
  readonly factory?: Factory;
  /** What registering answers: the factory, or a refusal with its status. */
  readonly register?: Registered | { status: number; says: SetupRefused };
  readonly checkout?: { status: number; says: SetupRefused };
  /** What starting the runner answers when the server refuses it. */
  readonly runner?: { status: number; says: SetupRefused };
  readonly server?: "not yet" | "no";
}

const REPOSITORIES = stepAddress(ID, "repositories");
const READY = stepAddress(ID, "ready");

export const STATES: ReadonlyMap<string, SetupState> = new Map([
  [
    "empty",
    { name: "A machine with no factory", at: SETUP, register: REGISTERED },
  ],
  ["no-agent", { name: "No agent is installed", at: SETUP, machine: NO_AGENT }],
  [
    "started-by-agent",
    { name: "Started by an agent", at: SETUP, session: AGENT },
  ],
  ["delegate", { name: "Acting as a delegate", at: SETUP, session: DELEGATE }],
  [
    "not-a-factory",
    {
      name: "A folder that is no factory",
      at: SETUP,
      register: { status: 422, says: NOT_A_FACTORY },
    },
  ],
  [
    "does-not-validate",
    {
      name: "A factory whose files do not validate",
      at: SETUP,
      register: { status: 422, says: DOES_NOT_VALIDATE },
    },
  ],
  [
    "one-more",
    { name: "A machine that has a factory", at: SETUP, factory: lacks() },
  ],
  [
    "no-checkout",
    {
      name: "No repository has a checkout",
      at: REPOSITORIES,
      factory: lacks(WEB, API),
    },
  ],
  [
    "one-checkout",
    {
      name: "One of two has a checkout",
      at: REPOSITORIES,
      factory: lacks(API),
    },
  ],
  [
    "all-checkouts",
    {
      name: "Every repository has a checkout",
      at: REPOSITORIES,
      factory: lacks(),
    },
  ],
  [
    "not-a-checkout",
    {
      name: "A folder that is no checkout",
      at: REPOSITORIES,
      factory: lacks(WEB, API),
      checkout: { status: 422, says: NOT_A_CHECKOUT },
    },
  ],
  [
    "long-names",
    { name: "Long names", at: REPOSITORIES, factory: LONG_FACTORY },
  ],
  [
    "blueprint",
    {
      name: "The blueprint",
      at: stepAddress(ID, "blueprint"),
      factory: lacks(),
    },
  ],
  [
    "no-blueprint",
    {
      name: "Files that do not validate",
      at: stepAddress(ID, "blueprint"),
      factory: INVALID,
    },
  ],
  ["not-ready", { name: "Not ready", at: READY, factory: lacks(WEB) }],
  ["much-to-fix", { name: "Much to fix", at: READY, factory: INVALID }],
  ["ready", { name: "Ready, no runner", at: READY, factory: lacks() }],
  [
    "ready-delegate",
    {
      name: "Ready, no runner, as a delegate",
      at: READY,
      factory: lacks(),
      session: DELEGATE,
    },
  ],
  [
    "runner-refused",
    {
      name: "Ready, and the runner's start is refused",
      at: READY,
      factory: lacks(),
      runner: {
        status: 409,
        says: {
          error: "Another runner holds this machine.",
          command: "ofs status",
        },
      },
    },
  ],
  [
    "running",
    {
      name: "Ready, runner alive",
      at: READY,
      factory: lacks(),
      machine: RUNNING,
    },
  ],
  [
    "loading",
    { name: "Loading", at: READY, factory: lacks(), server: "not yet" },
  ],
  [
    "unavailable",
    { name: "Unavailable", at: READY, factory: lacks(), server: "no" },
  ],
  ["no-such-factory", { name: "A factory that is not registered", at: READY }],
  [
    "no-such-step",
    { name: "An address that is no step", at: `${SETUP}/${ID}/elsewhere` },
  ],
]);

/** A stream that never says anything: these pages follow none. */
class SilentStream extends EventTarget {
  readonly readyState = 0;
  close(): void {}
}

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

const json = <Body>(body: Body, status = 200) =>
  new Response(JSON.stringify(body), { status });

export interface SeededSetup {
  readonly name: string;
  readonly services: Services;
  /** Every act the page sent: its path and its body. */
  readonly sent: [path: string, body: unknown][];
}

export function seededSetup(id: string): SeededSetup | undefined {
  const state = STATES.get(id);
  if (state === undefined) return undefined;
  let factory = state.factory;
  let machine = state.machine ?? MACHINE;
  const sent: [string, unknown][] = [];
  const names = () =>
    factory?.factory.name === LONG ? [`example/${LONG}`] : [WEB, API];

  const ask: Ask = async (path) => {
    if (state.server === "not yet") return new Promise(() => {});
    if (state.server === "no") throw new Error("the made-up server is off");
    if (path === "/api/session") return json(state.session ?? PERSON);
    if (path === "/api/doctor") return json(machine);
    if (path === RUNNER_PATH)
      return json({
        now: "2026-01-15T12:00:00Z",
        ...machine.runner,
        running: 0,
        serves: false,
      });
    if (path === "/api/overview")
      return json(
        madeUpOverview({
          machine: {
            slotsUsed: 0,
            limit: 4,
            runtimeAlive: machine.runner.alive,
          },
          queued: 0,
          factories:
            factory === undefined
              ? []
              : [
                  madeUpCard(NAME, 0, {
                    id: ID,
                    name: factory.factory.name,
                    repositories: names(),
                  }),
                ],
        }),
      );
    if (factory !== undefined && path === `/api/factory/${ID}`)
      return json(factory);
    return json({ error: "there is no such thing" }, 404);
  };

  const send: Send = async (path, _token, body) => {
    sent.push([path, body]);
    if (path === `${RUNNER_ACT_PATH}/start`) {
      if (state.runner !== undefined)
        return json(state.runner.says, state.runner.status);
      machine = RUNNING;
      return json({ act: "start", outcome: "started", pid: 4821 });
    }
    if (path === REGISTER_PATH) {
      const { register } = state;
      if (register === undefined) return json({ error: "refused" }, 500);
      if ("status" in register) return json(register.says, register.status);
      factory = lacks(WEB, API);
      return json(register);
    }
    if (path === CHECKOUT_PATH && factory !== undefined) {
      if (state.checkout !== undefined)
        return json(state.checkout.says, state.checkout.status);
      const { repository } = CheckoutBody.parse(body);
      const left = factory.readiness.missingCheckouts.filter(
        (one) => one.repository !== repository,
      );
      factory = {
        ...factory,
        readiness: {
          ...factory.readiness,
          missingCheckouts: left,
          canRun: left.length === 0,
        },
      };
      return json({ repository, notes: [] } satisfies CheckedOut);
    }
    return json({ error: "there is no such act" }, 404);
  };

  const kept = new Map<string, string>();
  const storage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  return {
    name: state.name,
    sent,
    services: {
      ask,
      send,
      openStream: () => new SilentStream(),
      openStorage: () => storage,
      openSession: () => storage,
      addresses: keptAddresses(state.at),
      now: () => new Date("2026-01-15T12:00:00Z"),
      pluginPages: [],
    },
  };
}
