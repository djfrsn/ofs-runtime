/**
 * The setup of the review-loop tests (docs/review-loop.md): `examples/review-loop-factory` with
 * the scripted agent, a fake `gh` and a local bare repository as the remote. No test reaches the
 * network, the real GitHub CLI or a model.
 *
 * The fake `gh` answers the two calls of the wait by the field list each asks for, which is at a
 * fixed place in the command line (`pr view <url> --json <fields> --jq <program>`): the first call
 * says whether the pull request is open and what its review decision is, the second writes the
 * stage's outputs file. A one-shot reply (`once`) is how a test says "no review yet, and a review
 * on the next run".
 */
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { isObject } from "../../src/load/json.js";
import type { JsonObject, TurnRequest } from "../../src/model/types.js";
import { cli, fakeDrivers } from "../runtime/helpers.js";
import type { useTemp } from "../runtime/helpers.js";
import { cloneCheckout, makeRemote, setupGh } from "./delivery.js";
import { createsPr, editsPr, noPrThen, type GhReply } from "./fake-gh.js";

export const EXAMPLE = fileURLToPath(
  new URL("../../examples/review-loop-factory", import.meta.url),
);
export const PR_URL = "https://github.com/example/demo-app/pull/7";
export const PR_NUMBER = 7;

/** The files the demo repository starts with; `npm test` is the factory's check. */
const SEED = {
  "README.md": "# demo app\n",
  "package.json": JSON.stringify(
    { name: "demo-app", private: true, scripts: { test: "git --version" } },
    null,
    2,
  ),
};

/** What `implement` writes: a greeting with the empty name the reviewers will ask about. */
const GREETING = "export const greet = (name) => `Hello, ${name}!`;\n";

/** What `fix` writes: the empty name handled, and the red/green test of the approved plan. */
const FIXED = {
  "greet.mjs":
    "export const greet = (name) => `Hello, ${name === '' ? 'there' : name}!`;\n",
  "greet.test.mjs": `import { strict as assert } from "node:assert";
import { test } from "node:test";
import { greet } from "./greet.mjs";

test("the empty name gets a greeting of its own", () => {
  assert.equal(greet(""), "Hello, there!");
});
`,
};

/**
 * The plan the planner writes: what the fix is, and the validation level of each criterion as an
 * `x-proof` record — a red/green test for the behaviour, a person for the wording.
 */
export const FIX_PLAN: JsonObject = {
  criteria: [
    {
      id: "c1",
      text: "greet('') greets the reader instead of nobody",
      proof: {
        type: "test",
        run: "node --test greet.test.mjs",
        files: ["greet.test.mjs"],
      },
    },
    {
      id: "c2",
      text: "the new message reads well",
      proof: {
        type: "human",
        instructions: "Read the new message in the diff.",
      },
    },
  ],
};

/** The scripted agent of the whole loop: implement, deliver, plan the fix, make the fix. */
export function reviewLoopRules(plan: JsonObject = FIX_PLAN): FakeRule[] {
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: "added a greeting" },
        { files: { "greet.mjs": GREETING } },
      ),
    },
    {
      kind: "stage",
      stage: "deliver",
      reply: reply.done({
        title: "Add the greeting",
        summary: "Adds greet() and its test.",
        approach: "Start at greet.mjs: one function, called from nowhere else.",
        keyFunctions: [
          { path: "greet.mjs", name: "greet", why: "returns the greeting" },
        ],
      }),
    },
    {
      kind: "stage",
      stage: "plan_fix",
      reply: reply.done({
        plan: "Give the empty name a greeting of its own and test it.",
        "x-proof": plan,
      }),
    },
    {
      kind: "stage",
      stage: "fix",
      reply: reply.done(
        {
          summary: "the empty name is greeted",
          // The fix stage's own claims about the level its work was checked at and about its
          // results: the runtime records both as ignored and proves the approved plan instead.
          "x-proof": {
            criteria: [
              { id: "c1", text: "a person reads it", proof: { type: "human" } },
            ],
          },
          "x-proof-results": { c1: "passed" },
        },
        { files: FIXED },
      ),
    },
  ];
}

/** The review state of the pull request, as the wait's first `gh` call reads it. */
export function reviewState(
  status: "OPEN NONE" | "OPEN APPROVED" | "OPEN CHANGES_REQUESTED" | string,
  options: { once?: boolean } = {},
): GhReply {
  const r: GhReply = {
    match: ["pr", "view", PR_URL, "--json", "state,reviewDecision"],
    stdout: `${status}\n`,
  };
  return options.once === true ? { ...r, once: true } : r;
}

/** The outputs the wait's second `gh` call writes: the state and the review comments. */
export function reviewOutputs(
  state: "approved" | "changes_requested",
  comments: string,
  options: { once?: boolean } = {},
): GhReply {
  const r: GhReply = {
    match: ["pr", "view", PR_URL, "--json", "reviewDecision,reviews"],
    stdout: `${JSON.stringify({ state, comments })}\n`,
  };
  return options.once === true ? { ...r, once: true } : r;
}

/** What the reviewers asked for, as the fake `gh` reports it. */
export const COMMENTS =
  "octocat (CHANGES_REQUESTED): greet('') says Hello, ! — give the empty name a greeting of its own.";

/** The replies of one round of changes requested and then an approval. */
export function changesThenApproved(): GhReply[] {
  return [
    ...noPrThen(PR_NUMBER, PR_URL),
    createsPr(PR_URL),
    editsPr(PR_URL),
    reviewState("OPEN NONE", { once: true }),
    reviewState("OPEN CHANGES_REQUESTED", { once: true }),
    reviewState("OPEN APPROVED"),
    reviewOutputs("changes_requested", COMMENTS, { once: true }),
    reviewOutputs("approved", ""),
  ];
}

/**
 * A clock that moves two seconds with every reading, so the wait's five-minute interval is over
 * after a few dozen polls (the foreground wait reads the clock each poll) and nothing in a test
 * sleeps. A step of a task reads it a dozen times or so, well inside the lease it renews at every
 * commit, and the wait's own limits (576 runs over two days) are never approached.
 *
 * It moves with the readings and not with real time on purpose: a machine busy with the rest of
 * the suite would otherwise let hours of clock time pass while one command runs, and a task would
 * stop waiting at a retry limit for no reason of its own.
 */
export function movingClock() {
  let now = 1_700_000_000_000;
  return {
    now: () => {
      now += 2000;
      return now;
    },
    stop: () => {},
  };
}

export interface LoopSetup {
  home: string;
  factory: string;
  remote: string;
  checkout: string;
  gh: ReturnType<typeof setupGh>;
  clock: ReturnType<typeof movingClock>;
  /** Every turn the scripted agents were asked, in order. */
  turns: () => TurnRequest[];
  /** The options every `cli` call of the test runs with (the clock included). */
  opts: Parameters<typeof cli>[1];
}

export interface LoopOptions {
  /** The `gh` replies (default: changes requested once, then approved). */
  replies?: readonly GhReply[];
  /** The scripted agent's rules (default: `reviewLoopRules()`). */
  rules?: FakeRule[];
  /** `x-ofs.maxVisits` of the wait stage in the copy of the example (default: the example's 3). */
  maxVisits?: number;
}

/**
 * A home with the example registered, the remote, the checkout and the fake `gh`. The example is
 * copied, so a test may lower the wait's visit limit without changing the example itself.
 */
export async function setupLoop(
  temp: ReturnType<typeof useTemp>,
  options: LoopOptions = {},
): Promise<LoopSetup> {
  const home = temp("home");
  const factory = join(temp("factory"), "review-loop-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  if (options.maxVisits !== undefined) {
    const path = join(factory, "factory.yaml");
    const text = readFileSync(path, "utf8");
    writeFileSync(
      path,
      text.replace("maxVisits: 3", `maxVisits: ${options.maxVisits}`),
    );
  }
  const remote = makeRemote(temp("remote"), SEED);
  const checkout = cloneCheckout(temp("checkout"), remote);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(
    temp("gh"),
    home,
    options.replies ?? changesThenApproved(),
  );
  const drivers = fakeDrivers(options.rules ?? reviewLoopRules());
  const clock = movingClock();
  return {
    home,
    factory,
    remote,
    checkout,
    gh,
    clock,
    turns: drivers.calls,
    opts: {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env: gh.env,
      runtime: { now: clock.now, pollMs: 2 },
    },
  };
}

/** The events of one task of the factory. */
export function logOf(
  home: string,
  factory: string,
  taskId: string,
): OfsEvent[] {
  const store = Store.open(
    { name: "review-loop-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return store.events(taskId);
  } finally {
    store.close();
  }
}

/** The outputs the stage's latest visit ended with. */
export function outputsOf(
  events: readonly OfsEvent[],
  stage: string,
): JsonObject {
  const accepted = events.filter(
    (e) => e.type === "output.accepted" && e.stage === stage,
  );
  const last = accepted.at(-1);
  if (last?.type !== "output.accepted")
    throw new Error(`the test needs outputs of stage ${stage}`);
  const outputs = last.payload.outputs;
  if (!isObject(outputs))
    throw new Error(`outputs of stage ${stage} are not an object`);
  return outputs;
}
