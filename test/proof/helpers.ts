/**
 * Helpers for the proof tests: a throwaway git repository, a small factory (plan -> implement)
 * run by the fake agent in real git worktrees, and the task's events.
 */
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { Executor, type ExecutorOptions } from "../../src/exec/executor.js";
import {
  FakeAgent,
  reply,
  scriptTable,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { EffectiveFactory, JsonObject } from "../../src/model/types.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import {
  drive,
  makeFactory,
  type FactorySpec,
  type ScriptedAnswer,
  type StageSpec,
} from "../exec/helpers.js";

const GIT_IDENTITY = [
  "-c",
  "user.name=ofs-test",
  "-c",
  "user.email=ofs-test@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

export function gitIn(dir: string, ...args: string[]): string {
  return execFileSync("git", [...GIT_IDENTITY, ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
}

/** The temp home of the running test, and a maker of temp folders. */
interface ProofTemp {
  readonly home: string;
  dir: (prefix: string) => string;
}

/**
 * The stores the harnesses of the running test opened. They are closed before the temp folders
 * are removed: Windows cannot delete the state database while it is open.
 */
const openStores: Store[] = [];

/** A temp home (`OFS_HOME`) and temp folders, removed after each test. */
export function useProofTemp(): ProofTemp {
  const made: string[] = [];
  const state = { home: "", made };
  let previous: string | undefined;
  const dir = (prefix: string) => {
    const d = realpathSync.native(
      mkdtempSync(join(tmpdir(), `ofs-proof-${prefix}-`)),
    );
    state.made.push(d);
    return d;
  };
  beforeEach(() => {
    previous = process.env["OFS_HOME"];
    state.home = dir("home");
    process.env["OFS_HOME"] = state.home;
  });
  afterEach(() => {
    if (previous === undefined) delete process.env["OFS_HOME"];
    else process.env["OFS_HOME"] = previous;
    for (const store of openStores.splice(0)) store.close();
    for (const d of state.made.splice(0))
      rmSync(d, { recursive: true, force: true });
  });
  return {
    get home() {
      return state.home;
    },
    dir,
  };
}

/** A git repository with one commit holding `files`. */
export function makeRepo(dir: string, files: Record<string, string>): string {
  mkdirSync(dir, { recursive: true });
  gitIn(dir, "init", "-q", "-b", "main");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  gitIn(dir, "add", ".");
  gitIn(dir, "commit", "-q", "-m", "initial");
  return dir;
}

/** The base repository: `value.txt` holds 1; a test the task will add checks that it holds 2. */
export const BASE_FILES = {
  "value.txt": "1\n",
  "README.md": "# example\n",
} satisfies Record<string, string>;

/** What the implementer writes: value 2 and a red/green test for it. */
export const IMPLEMENTATION = {
  "value.txt": "2\n",
  "tests/value.test.sh": 'test "$(cat value.txt)" = "2"\n',
} satisfies Record<string, string | null>;

export interface ProofFactoryOptions {
  /** `x-ofs` of the factory. */
  x?: JsonObject;
  /** Extra `x-ofs` of the implement stage. */
  implementX?: JsonObject;
  /** `x-ofs.proofPlan` of the plan stage (default `{ gate: approve-plan }`). */
  proofPlan?: JsonObject;
  /** The plan gate's `x-ofs` (default answers approve, revise). */
  gateX?: JsonObject;
  /** Several repositories (default one: example-org/app). */
  repositories?: Array<{ owner: string; name: string }>;
}

/** foreman -> plan (proof plan, gate approve-plan) -> implement (evidence: collect) -> end. */
export function proofFactory(
  root: string,
  options: ProofFactoryOptions = {},
): EffectiveFactory {
  const stages = {
    plan: {
      worker: "planner",
      outputs: "The acceptance criteria and their proofs.",
      x: {
        proofPlan: options.proofPlan ?? { gate: "approve-plan" },
        maxAttempts: 1,
      },
      gates: {
        "approve-plan": {
          prompt: "Approve the proof plan?",
          outputs: "approve or revise",
          x: options.gateX ?? { answers: ["approve", "revise"] },
        },
      },
      to: "implement",
    },
    implement: {
      worker: "implementer",
      outputs: "A summary.",
      x: { evidence: "collect", maxAttempts: 0, ...options.implementX },
      to: "end",
    },
  } satisfies Record<string, StageSpec>;
  const spec: FactorySpec = {
    name: "proof-factory",
    root,
    workers: { foreman: { role: "foreman" }, planner: {}, implementer: {} },
    blueprint: { worker: "foreman", start: "plan", stages },
  };
  if (options.x) spec.x = options.x;
  const factory = makeFactory(spec);
  factory.repositories = options.repositories ?? [
    { owner: "example-org", name: "app" },
  ];
  return factory;
}

/** A one-repository proof task: the factory's settings, its base files, and what the agents do. */
interface ProofTaskOptions extends ProofFactoryOptions {
  base?: Record<string, string>;
  files?: Record<string, string | null>;
  extra?: FakeRule[];
  implementOutputs?: JsonObject;
  /** Options of the executor (for example the machine's `commands` rule). */
  executor?: Partial<ExecutorOptions>;
}

/**
 * The setup of a test file: for a plan, a repository with the base files, the proof factory, and
 * the fake agent's rules (the planner returns the plan, the implementer writes the files, after
 * the `extra` rules).
 */
export function proofTaskSetup(t: ProofTemp) {
  return (plan: JsonObject, options: ProofTaskOptions = {}): Harness => {
    const repo = makeRepo(
      join(t.dir("repo"), "app"),
      options.base ?? BASE_FILES,
    );
    const factory = proofFactory(t.dir("factory"), options);
    return harness(
      factory,
      { "example-org/app": repo },
      proofRules(
        plan,
        options.files ?? IMPLEMENTATION,
        options.extra ?? [],
        options.implementOutputs,
      ),
      options.executor ?? {},
    );
  };
}

/** Fake agent rules: the planner returns `plan`, the implementer writes `files`. */
export function proofRules(
  plan: JsonObject,
  files: Record<string, string | null> = IMPLEMENTATION,
  extra: FakeRule[] = [],
  implementOutputs: JsonObject = { summary: "done" },
): FakeRule[] {
  return [
    ...extra,
    { kind: "stage", stage: "plan", reply: reply.done({ "x-proof": plan }) },
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(implementOutputs, { files }),
    },
  ];
}

export interface Harness {
  store: Store;
  executor: Executor;
  agent: FakeAgent;
  factory: EffectiveFactory;
  repo: string;
}

/** An executor over git worktrees of `repo` (every repository of the factory maps to a checkout in `repos`). */
export function harness(
  factory: EffectiveFactory,
  repos: Record<string, string>,
  rules: FakeRule[],
  options: Partial<ExecutorOptions> = {},
): Harness {
  const [first] = Object.values(repos);
  if (first === undefined) throw new Error("harness needs a repository");
  const store = Store.open(factory);
  openStores.push(store);
  const agent = new FakeAgent(scriptTable(rules), { sessions: store.sessions });
  const workspaces = new GitWorktreeWorkspaces({
    checkoutFor: (r) => repos[`${r.owner}/${r.name}`],
  });
  const executor = new Executor({
    factory,
    store,
    driver: agent,
    workspaces,
    ...options,
  });
  return {
    store,
    executor,
    agent,
    factory,
    repo: first,
  };
}

/** Runs a new task to the end, answering the plan gate with `answer` (default approve). */
export async function runTask(
  h: Harness,
  request = "Make value.txt hold 2.",
  answers: ScriptedAnswer[] = [
    { gate: "approve-plan", choice: "approve", by: "person" },
  ],
) {
  const task = h.executor.createTask(request);
  const { outcome } = await drive(h.executor, task.id, answers);
  return { taskId: task.id, outcome, events: h.store.events(task.id) };
}

export function ofType<T extends OfsEvent["type"]>(
  events: OfsEvent[],
  type: T,
): Array<Extract<OfsEvent, { type: T }>> {
  return events.filter(
    (e): e is Extract<OfsEvent, { type: T }> => e.type === type,
  );
}

/** The evidence of each criterion, by id (the latest event). */
export function evidenceById(events: OfsEvent[]) {
  const out = new Map<
    string,
    Extract<OfsEvent, { type: "proof.evidence.collected" }>["payload"]
  >();
  for (const e of ofType(events, "proof.evidence.collected"))
    out.set(e.payload.criterion, e.payload);
  return out;
}
