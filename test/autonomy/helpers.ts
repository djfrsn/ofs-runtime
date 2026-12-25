/**
 * A factory whose `ship` gate has a policy (`x-ofs.autonomy`), registered in a scratch home, and
 * the scripted agents its tasks run on: an implementer, a reviewer and the judge.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { stringify } from "yaml";
import type { AutonomyPayloadMap } from "../../src/autonomy/types.js";
import type { EventOf, EventType, OfsEvent } from "../../src/exec/events.js";
import {
  reply,
  type FakeReply,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import type { JsonObject, TurnRequest } from "../../src/model/types.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  makeRepo,
  taskIdFrom,
  type CliRun,
} from "../runtime/helpers.js";
import { reviewResult } from "../review/helpers.js";

/** Text only the agents' turns, outputs and findings hold: the judge must never see it. */
export const AGENT_WORDS = "AGENT-WORDS-4c1e";
export const REQUEST = "Add a greeting to the app.";
export const POLICY = "Send the change to a person when it touches money.";

const MODEL = "cheap-judge";

const LABELS = [
  { value: "no-person", score: 1 },
  { value: "person", score: 0 },
];

/** The policy of the example in docs/autonomy.md, without the fact that needs a proof plan. */
export const AUTONOMY: JsonObject = {
  mode: "shadow",
  require: ["checks-passed-first-run", "review-approved", "no-rework"],
  never: [
    { paths: ["migrations/**"] },
    { dependencyChange: true },
    { minDiffLines: 800 },
  ],
  judge: "no-person-needed",
  votes: 3,
};

interface AutonomySpec {
  /** `x-ofs.autonomy` of the gate; null for a gate without a policy. */
  autonomy?: JsonObject | null;
  /** The Markdown body of the scorer. */
  policy?: string;
  /** `scorerDefaults` of the factory; the scorer then names no model of its own. */
  scorerDefaults?: JsonObject;
  /** `ship` leads to a stage `land` that may lead back to the gate, and `rework` to a stage `repair`. */
  landing?: boolean;
}

/** The stages after the gate of a factory with a landing. */
const LANDING_STAGES: JsonObject = {
  repair: {
    worker: "implementer",
    prompt: "Repair the change.",
    outputs: "A summary.",
    to: "review",
  },
  land: {
    worker: "implementer",
    prompt: "Land the change.",
    outputs: "landed: yes or no.",
    to: [
      {
        stage: "review",
        when: "The landing failed.",
        "x-ofs": { when: { output: "landed", equals: "no" } },
      },
      { stage: "end", when: "It landed." },
    ],
  },
};

function writeAutonomyFactory(dir: string, spec: AutonomySpec = {}): string {
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  const autonomy = spec.autonomy === undefined ? AUTONOMY : spec.autonomy;
  const gate: JsonObject = { answers: ["ship", "rework"], rework: ["rework"] };
  if (autonomy !== null) gate["autonomy"] = autonomy;
  write(
    "factory.yaml",
    stringify({
      schemaVersion: "0.2.0",
      name: "autonomy-test",
      repositories: [{ owner: "example-test", name: "app" }],
      workerDefaults: { model: "test-model" },
      "x-ofs": { risk: { default: "medium" } },
      ...(spec.scorerDefaults && { scorerDefaults: spec.scorerDefaults }),
      blueprint: {
        worker: "foreman",
        start: { to: "implement" },
        stages: {
          implement: {
            worker: "implementer",
            prompt: "Make the change.",
            outputs: "A summary.",
            "x-ofs": {
              checks: [{ name: "no-marker", run: "test ! -f broken.txt" }],
            },
            to: "review",
          },
          review: {
            worker: "reviewer",
            prompt: "Review the change.",
            "x-ofs": { review: true },
            gates: {
              ship: {
                prompt: "Ship the change?",
                outputs: "ship or rework",
                "x-ofs": gate,
              },
            },
            to: [
              {
                stage: spec.landing === true ? "repair" : "implement",
                when: "The person asked for changes.",
                "x-ofs": { when: { gate: "ship", equals: "rework" } },
              },
              {
                stage: spec.landing === true ? "land" : "end",
                when: "The person shipped it.",
              },
            ],
          },
          ...(spec.landing === true ? LANDING_STAGES : undefined),
        },
      },
    }),
  );
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou run the factory.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Implements.\nx-role: worker\n---\nYou implement.\n",
  );
  write(
    "workers/reviewer/worker.md",
    "---\ndescription: Reviews.\nx-role: reviewer\n---\nYou review.\n",
  );
  const own: JsonObject =
    spec.scorerDefaults === undefined ? { model: MODEL } : {};
  writePolicy(dir, spec.policy ?? POLICY, own);
  return dir;
}

/** Writes the scorer that holds the policy. */
export function writePolicy(
  dir: string,
  body: string,
  own: JsonObject = { model: MODEL },
): void {
  const file = join(dir, "scorers/no-person-needed/scorer.md");
  mkdirSync(dirname(file), { recursive: true });
  const data = {
    name: "No person needed",
    description: "Says whether a change may go on without a person.",
    scopeMode: "task",
    labels: LABELS,
    passingScore: 1,
    samplingRate: 0,
    ...own,
  };
  writeFileSync(file, `---\n${stringify(data)}---\n${body}\n`);
}

/** A scratch home with the factory registered and its repository checked out. */
export interface Setup {
  home: string;
  factory: string;
  repo: string;
}

export async function setUp(
  temp: (prefix: string) => string,
  spec: AutonomySpec = {},
): Promise<Setup> {
  const home = temp("home");
  const factory = writeAutonomyFactory(temp("factory"), spec);
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example-test/app.git",
  );
  const registered = await cli(
    ["register", factory, "--checkout", `example-test/app=${repo}`],
    { home },
  );
  expect(registered.code, registered.err + registered.out).toBe(0);
  return { home, factory, repo };
}

/** One vote of the scripted judge: a label, or a whole reply. */
export type ScriptedVote = "no-person" | "person" | FakeReply | Error;

export interface AgentScript {
  /** Files the implementer writes. */
  files?: Record<string, string>;
  /** The judge's answers in the order they are asked for; the last one repeats. */
  votes?: ScriptedVote[];
  /** Rules tried before the usual ones. */
  extra?: FakeRule[];
}

export interface Agents {
  driver: ReturnType<typeof fakeDrivers>;
  /** The judge's turns so far. */
  judged: () => TurnRequest[];
}

/** The scripted agents of the factory; their words all hold `AGENT_WORDS`. */
export function agents(script: AgentScript = {}): Agents {
  const votes = [...(script.votes ?? ["no-person"])];
  const nextVote = (): FakeReply => {
    const vote = votes.length > 1 ? votes.shift() : votes[0];
    if (vote instanceof Error) throw vote;
    if (vote === undefined) throw new Error("no vote is scripted");
    return vote === "person" || vote === "no-person"
      ? { result: { label: vote, reason: `scripted ${vote}` } }
      : vote;
  };
  const driver = fakeDrivers([
    ...(script.extra ?? []),
    {
      kind: "stage",
      stage: "implement",
      reply: (turn) =>
        reply.done(
          { summary: AGENT_WORDS },
          {
            text: AGENT_WORDS,
            files: script.files ?? {
              "src/greet.js": `export const greet = ${turn.meta.visit ?? 0};\n`,
            },
          },
        ),
    },
    {
      kind: "stage",
      stage: "review",
      reply: {
        text: AGENT_WORDS,
        result: {
          status: "done",
          outputs: reviewResult([
            {
              file: "src/greet.js",
              line: 1,
              severity: "low",
              description: AGENT_WORDS,
              blocks: "none",
            },
          ]),
        },
      },
    },
    { kind: "judge", reply: nextVote },
  ]);
  return {
    driver,
    judged: () => driver.calls().filter((turn) => turn.kind === "judge"),
  };
}

/** Runs one task to its `ship` gate. */
export async function runToGate(
  { home, factory }: Setup,
  by: Agents,
): Promise<{ taskId: string; gateId: string; run: CliRun }> {
  const run = await cli(["run", REQUEST, "--factory", factory], {
    home,
    driverFactory: by.driver.factory,
  });
  expect(run.code, run.err + run.out).toBe(0);
  return { taskId: taskIdFrom(run.out), gateId: gateIdFrom(run.out), run };
}

export async function logEvents(
  home: string,
  taskId: string,
): Promise<OfsEvent[]> {
  const log = await cli(["log", taskId, "--json"], { home });
  return log.out
    .trim()
    .split("\n")
    .map((line): OfsEvent => JSON.parse(line));
}

export function ofType<T extends EventType>(
  events: readonly OfsEvent[],
  type: T,
): Array<EventOf<T>> {
  return events.filter((e): e is EventOf<T> => e.type === type);
}

/** The one assessment of a task's log. */
export async function assessedIn(
  home: string,
  taskId: string,
): Promise<AutonomyPayloadMap["autonomy.assessed"]> {
  const found = ofType(await logEvents(home, taskId), "autonomy.assessed");
  expect(found).toHaveLength(1);
  const [assessed] = found;
  if (assessed === undefined) throw new Error("no assessment");
  return assessed.payload;
}
