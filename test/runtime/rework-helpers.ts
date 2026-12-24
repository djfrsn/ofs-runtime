/**
 * What the tests of new criteria at a gate share (`ofs answer --criteria` and its flags): a
 * factory implement -> review -> ship whose gate sends the task back, a task that waits at that
 * gate, and the commands that answer it.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { JsonObject } from "../../src/model/types.js";
import {
  logOf,
  registered,
  reviewResult,
  reviewRules,
} from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  present,
  taskIdFrom,
  useTemp,
  type CliRun,
} from "./helpers.js";

/** Kept until the file ends: the tests of the files that use this run beside each other. */
export const temp = useTemp("file");

export const OLD = "Given a name, then the greeting is formal.";
export const NEW = "Given a name, then the greeting is short.";
export const NEWER = "Given a name, then the greeting is loud.";
export const REWORK = "Formal was wrong: make it short.";

/** implement -> review -> ship, whose answer `rework` goes back to implement and `ship` ends. */
function writeShipFactory(
  dir: string,
  ship: JsonObject,
  x: JsonObject,
  more: JsonObject = {},
  request: JsonObject = {},
): void {
  const factory = {
    schemaVersion: "0.2.0",
    name: "review-test",
    repositories: [{ owner: "example-test", name: "app" }],
    workerDefaults: { model: "test-model" },
    "x-ofs": { risk: { default: "medium" }, request },
    blueprint: {
      worker: "foreman",
      start: { to: "implement" },
      stages: {
        implement: {
          worker: "implementer",
          prompt: "Make the change.",
          outputs: "A summary.",
          "x-ofs": x,
          to: "review",
        },
        review: {
          worker: "reviewer",
          prompt: "Review it.",
          "x-ofs": { review: true },
          to: [
            {
              stage: "implement",
              when: "Changes were requested.",
              "x-ofs": {
                when: { output: "verdict", equals: "changes_requested" },
              },
            },
            { stage: "ship", when: "Otherwise." },
          ],
        },
        ship: { worker: "foreman", prompt: "Write a note.", ...ship },
        ...more,
      },
    },
  };
  writeFileSync(join(dir, "factory.yaml"), stringify(factory));
}

export const SHIP: JsonObject = {
  gates: {
    ship: {
      prompt: "Ship it?",
      outputs: "ship or rework",
      "x-ofs": { answers: ["ship", "rework"] },
    },
  },
  to: [
    {
      stage: "implement",
      when: "Answered rework.",
      "x-ofs": { when: { gate: "ship", equals: "rework" } },
    },
    { stage: "end", when: "Otherwise." },
  ],
};

/** The same gate, asked by the worker in the middle of its turn. */
export const SHIP_ASKS: FakeRule = {
  kind: "stage",
  stage: "ship",
  reply: reply.needsGate("ship", "Ship?"),
};

/** Reviews answer the criteria their own prompt lists; the first `reject` of them find one unmet. */
function rules(reject: number, extra: FakeRule[]): FakeRule[] {
  let reviews = 0;
  return reviewRules({
    extra: [
      ...extra,
      {
        kind: "stage",
        stage: "review",
        reply: (turn) => {
          reviews += 1;
          const ids = [...turn.prompt.matchAll(/^- `(AC\d+)` /gm)].map((m) =>
            present(m[1], "a criterion's id"),
          );
          const finding = {
            file: "src/greet.js",
            line: 1,
            severity: "high",
            description: "not there",
          };
          const outputs = reviewResult(
            reviews <= reject ? [finding] : [],
            ids.length > 0 ? ids : ["request"],
          );
          return { result: { status: "done", outputs } };
        },
      },
      {
        kind: "stage",
        stage: "ship",
        reply: { result: { status: "done", outputs: { note: "ready" } } },
      },
    ],
  });
}

export interface Waiting {
  home: string;
  taskId: string;
  gateId: string;
  run: (args: string[], env?: NodeJS.ProcessEnv) => Promise<CliRun>;
  /** The prompts of the stage's turns so far, oldest first. */
  prompts: (stage: string) => string[];
}

export function criteriaFile(...texts: string[]): string {
  const file = join(temp("criteria"), "criteria.txt");
  writeFileSync(file, texts.map((text, i) => `${i + 1}. ${text}\n`).join(""));
  return file;
}

/** A task that waits at the first gate the factory opens. */
export async function waiting(
  spec: {
    given?: string[];
    ship?: JsonObject;
    implement?: JsonObject;
    /** More stages of the blueprint, by name. */
    stages?: JsonObject;
    /** The factory's `x-ofs.request`. */
    request?: JsonObject;
    reject?: number;
    extra?: FakeRule[];
    /** The role the foreman's worker declares (`x-role`); left out, it declares none. */
    foremanRole?: string;
    /** True for a machine that maps no role: every role resolves by the runtime's defaults. */
    unmapped?: boolean;
  } = {},
): Promise<Waiting> {
  const { foremanRole } = spec;
  const { home, repo, factory } = await registered(
    temp,
    spec.unmapped === true ? undefined : ANTHROPIC_ONLY,
    foremanRole === undefined ? {} : { foremanRole },
  );
  writeShipFactory(
    factory,
    spec.ship ?? SHIP,
    spec.implement ?? {},
    spec.stages,
    spec.request,
  );
  const drivers = fakeDrivers(rules(spec.reject ?? 0, spec.extra ?? []));
  const run: Waiting["run"] = (args, env = {}) =>
    cli(args, { home, cwd: repo, driverFactory: drivers.factory, env });
  const given = spec.given ?? [OLD];
  const flags =
    given.length === 0 ? [] : ["--criteria", criteriaFile(...given)];
  const started = await run(["run", "Add a greeting.", ...flags]);
  expect(started.code, started.err).toBe(0);
  return {
    home,
    taskId: taskIdFrom(started.out),
    gateId: gateIdFrom(started.out),
    run,
    prompts: (stage) =>
      drivers
        .calls()
        .filter((c) => c.kind === "stage" && c.meta.stage === stage)
        .map((c) => c.prompt),
  };
}

const Shown = z.looseObject({
  factory: z.object({ id: z.string() }),
  factoryDigest: z.string(),
  criteria: z.array(z.object({ id: z.string(), text: z.string() })).optional(),
  criteriaChange: z
    .object({ gate: z.string(), by: z.string(), at: z.string() })
    .optional(),
});

export const shown = async (w: Waiting) =>
  parseJson(Shown, (await w.run(["show", w.taskId, "--json"])).out);

/** `ofs answer <gate> rework --criteria <file with the texts>` and more arguments. */
export const rework = (gateId: string, texts: string[], ...more: string[]) => [
  "answer",
  gateId,
  "rework",
  "--criteria",
  criteriaFile(...texts),
  ...more,
];

/** Runs an answer that must be refused with `reason`, and checks that the log did not change. */
export async function refused(
  w: Waiting,
  args: string[],
  reason: string,
): Promise<void> {
  const before = await logOf(w.home, w.taskId);
  const answer = await w.run(["answer", w.gateId, ...args]);
  expect(answer.code).toBe(2);
  expect(answer.err).toContain(reason);
  expect(await logOf(w.home, w.taskId)).toEqual(before);
}
