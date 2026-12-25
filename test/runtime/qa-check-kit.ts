/**
 * A registered factory that reviews a change, lands it and has the stage that checks it afterwards
 * (`x-ofs.checkMerged`, docs/review.md), for the tests of `ofs qa check` and of its loop. The
 * first review blocks and notes something, the second approves; the last stage says which commit
 * landed; a person answers a gate. Every agent is the scripted one.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { parse, stringify } from "yaml";
import type { EventOf, EventType } from "../../src/exec/events.js";
import {
  reply,
  type FakeReply,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject, TurnRequest } from "../../src/model/types.js";
import { registered, reviewResult, reviewRules } from "../review/helpers.js";
import { MIXED, type Roles } from "../review/machines.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
} from "./helpers.js";

/** What nothing of the first step may hold: the review, and what a person said at a gate. */
export const BLOCKED = "REVIEW-BLOCKED-41d7 the greeting has no name";
export const NOTED = "REVIEW-NOTED-9c02 the file has no comment";
export const GATE_TEXT = "GATE-TEXT-77aa looks right to me";
export const REQUEST = "Add a greet function.";
export const CRITERION = "Given a name, then the greeting holds it.";

/** The two answers of the second step. */
type Marks = { finding: number; review: string }[];
type Reviewed = { finding: number; verdict: string; shown: string }[];

export const FOUND = {
  what: "greet() says undefined without a name",
  severity: "high",
  category: "wrong-behaviour",
  how: "node -e 'greet()'",
  printed: "Hello, undefined!",
  before: "passes",
} satisfies JsonObject;

export const returns = (
  over: JsonObject = {},
  more: JsonObject = {},
): FakeReply =>
  reply.done({
    result: "returned",
    findings: [{ ...FOUND, ...over }],
    ...more,
  });

export const marks = (list: Marks, reviewed: Reviewed = []): FakeReply =>
  reply.done({ marks: list, reviewed });

/** Whether the turn is the second step: its prompt shows the review. */
export const isSecond = ({ prompt }: TurnRequest): boolean =>
  prompt.includes("What the reviewer blocked on");

/** A rule for the QA agent: what it answers before it sees the review, and after. */
export const checker = (
  first: FakeReply,
  second: FakeReply = marks([{ finding: 1, review: "silent" }]),
): FakeRule => ({
  kind: "stage",
  stage: "qa",
  reply: (turn) => (isSecond(turn) ? second : first),
});

/** Writes the stages `land` and `qa` into the factory of the review tests. */
function addStages(factory: string, withQa: boolean): void {
  const file = join(factory, "factory.yaml");
  const data = parse(readFileSync(file, "utf8"));
  const { stages } = data.blueprint;
  stages.review.to[1].stage = "land";
  stages.land = {
    worker: "foreman",
    prompt: "The runtime says which commit landed.",
    outputs: "The commit.",
    "x-ofs": {
      run: {
        shell: "sh",
        command:
          'printf \'{"result":"%s","commit":"%s"}\' "$LANDS" "$(git rev-parse HEAD)" > "$OFS_OUTPUTS_FILE"',
        env: { LANDS: "merged" },
      },
    },
    gates: {
      ship: {
        prompt: "Did it land?",
        outputs: "approve",
        "x-ofs": { answers: ["approve"] },
      },
    },
    to: "end",
  };
  if (withQa)
    stages.qa = {
      worker: "qa",
      prompt: "Use the merged change as its user would.",
      outputs: "What was found.",
      "x-ofs": { checkMerged: true },
      to: "end",
    };
  writeFileSync(file, stringify(data));
  const worker = join(factory, "workers/qa/worker.md");
  mkdirSync(dirname(worker), { recursive: true });
  writeFileSync(
    worker,
    "---\ndescription: Checks.\nx-role: qa\n---\nYou check merged changes.\n",
  );
}

interface Options {
  rules?: FakeRule[];
  roles?: Roles;
  /** Without the stage that checks. */
  withoutStage?: boolean;
  /** More files of the factory, by path. */
  files?: Record<string, string>;
  risk?: JsonObject;
  now?: () => number;
}

const finding = (description: string, blocks: string) => ({
  file: "src/greet.js",
  line: 1,
  severity: "medium",
  description,
  blocks,
});

export async function qaCheckHome(
  temp: (prefix: string) => string,
  options: Options = {},
) {
  const { home, repo, factory } = await registered(
    temp,
    options.roles ?? MIXED,
    {
      defaults: { maxAttempts: 2 },
      ...(options.risk !== undefined && { risk: options.risk }),
    },
  );
  addStages(factory, options.withoutStage !== true);
  for (const [path, text] of Object.entries(options.files ?? {})) {
    mkdirSync(dirname(join(factory, path)), { recursive: true });
    writeFileSync(join(factory, path), text);
  }
  const drivers = fakeDrivers([
    ...(options.rules ?? []),
    {
      kind: "stage",
      stage: "review",
      visit: 1,
      reply: reply.done(
        reviewResult(
          [finding(BLOCKED, "criterion"), finding(NOTED, "none")],
          ["AC1"],
        ),
      ),
    },
    { kind: "edge", stage: "review", visit: 1, reply: reply.edge(1) },
    ...reviewRules({ review: reviewResult([], ["AC1"]) }),
  ]);
  const run = (...args: string[]) =>
    cli(args, {
      home,
      cwd: repo,
      env: { OFS_ACTOR: "sam" },
      driverFactory: drivers.factory,
      runtime: {
        pollMs: 1,
        ...(options.now !== undefined && { now: options.now }),
      },
    });
  const ok = async (...args: string[]) => {
    const done = await run(...args);
    expect(done.code, done.out + done.err).toBe(0);
    return done.out;
  };
  const criteria = join(temp("criteria"), "criteria.md");
  writeFileSync(criteria, `1. ${CRITERION}\n`);
  const atGate = (...args: string[]) =>
    ok("run", REQUEST, "--criteria", criteria, ...args);
  const read = <T>(fn: (store: Store) => T): T => {
    const store = Store.open(
      { name: "review-test", root: factory },
      { env: personEnv({ OFS_HOME: home }) },
    );
    try {
      return fn(store);
    } finally {
      store.close();
    }
  };
  const eventsOf = <T extends EventType>(
    taskId: string,
    type: T,
  ): Array<EventOf<T>> => read((store) => store.eventsOf(taskId, [type]));
  return {
    home,
    repo,
    factory,
    run,
    ok,
    read,
    eventsOf,
    /** The turns the QA agent was given. */
    turns: () => drivers.calls().filter(({ meta }) => meta.stage === "qa"),
    /** Runs a task until its change landed, and stops at the gate after that. */
    atGate,
    /** Runs a task until its change landed, and a person said so. */
    finished: async (...args: string[]): Promise<string> => {
      const out = await atGate(...args);
      await ok("answer", gateIdFrom(out), "approve", "--text", GATE_TEXT);
      return taskIdFrom(out);
    },
    /** Starts a check of the task and runs it to its end; returns the QA task's id. */
    checked: async (named: string): Promise<string> => {
      const { task } = JSON.parse(await ok("qa", "check", named, "--json"));
      await ok("start", "--drain");
      return task;
    },
    /** The last record of each check of the task. */
    checks: async (taskId: string) =>
      JSON.parse(await ok("qa", taskId, "--json")).checks,
    tasks: () => read((store) => store.listTasks()),
  };
}
