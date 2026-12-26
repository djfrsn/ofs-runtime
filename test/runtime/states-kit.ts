/**
 * What the tests of a task's states share (docs/execution.md, "States of a task"): a factory
 * build -> check -> land over a repository with real commits, whose stages are summed up in the
 * states Tested, Merged and Done. A task of the kind `docs` goes from build to land.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import type { JsonObject } from "../../src/model/types.js";
import { updateConfig } from "../../src/registry/config.js";
import type { DelegateMapping } from "../../src/registry/delegates.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  cli,
  type CliRun,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  makeRepo,
  parseJson,
  personEnv,
  taskIdFrom,
  writeFactory,
} from "./helpers.js";

export const FACTORY = "states-test";

/** `land` as a part of a state: it is good when the task ends after it. */
export const LAND: JsonObject = { stage: "land", to: ["end"] };

const STATES: JsonObject[] = [
  {
    name: "Tested",
    stages: [
      { stage: "build", to: ["check", "land"] },
      { stage: "check", to: ["land"] },
    ],
  },
  { name: "Merged", stages: [LAND] },
  { name: "Done", marks: ["main-checks"], personMarks: ["tried"] },
];

const gate = (name: string, answers: string[]) => ({
  [name]: {
    prompt: "Go on?",
    outputs: answers.join(" or "),
    "x-ofs": { answers },
  },
});

const when = (stage: string, x: JsonObject) => ({
  stage,
  when: "As the runtime evaluates it.",
  "x-ofs": { when: x },
});

const otherwise = (stage: string) => ({ stage, when: "Otherwise." });

/** Writes the factory with these states; with an empty list its file does not speak of any. */
function writeStates(root: string, states: JsonObject[]): void {
  const factory = {
    schemaVersion: "0.2.0",
    name: FACTORY,
    repositories: [{ owner: "example-test", name: "app" }],
    workerDefaults: { model: "test-model" },
    ...(states.length > 0 && { "x-ofs": { states } }),
    blueprint: {
      worker: "foreman",
      start: { to: "build" },
      stages: {
        build: {
          worker: "implementer",
          prompt: "Build it.",
          outputs: "Its kind.",
          to: [
            when("check", { output: "kind", equals: "code" }),
            otherwise("land"),
          ],
        },
        check: {
          worker: "foreman",
          prompt: "Check it.",
          outputs: "A note.",
          gates: gate("checked", ["approve", "rework"]),
          to: [
            when("build", { gate: "checked", equals: "rework" }),
            otherwise("land"),
          ],
        },
        land: {
          worker: "foreman",
          prompt: "Land it.",
          outputs: "The commit.",
          gates: gate("landed", ["approve", "rework"]),
          to: [
            when("build", { gate: "landed", equals: "rework" }),
            otherwise("end"),
          ],
        },
      },
    },
  };
  writeFileSync(join(root, "factory.yaml"), stringify(factory));
}

const Event = z.looseObject({ type: z.string(), payload: z.looseObject({}) });
const Part = z.looseObject({ name: z.string(), is: z.string() });
const States = z.looseObject({
  reached: z.string().optional(),
  states: z.array(
    z.looseObject({
      name: z.string(),
      reached: z.boolean(),
      green: z.number(),
      of: z.number(),
      parts: z.array(Part),
    }),
  ),
});
const Shown = z.looseObject({ states: States.optional() });

export interface StatesHome {
  home: string;
  env: NodeJS.ProcessEnv;
  /** Makes the next commit on `main` of the repository; its full id. */
  commit: () => string;
  run: (args: string[], env?: NodeJS.ProcessEnv) => Promise<CliRun>;
  /** Starts a task of this kind; it runs to its first gate. */
  start: (
    kind: "code" | "docs",
    options?: string[],
  ) => Promise<{ id: string; gate: string }>;
  /** Answers the gate; the id of the next one, when the task stops at one. */
  answer: (gate: string, choice: "approve" | "rework") => Promise<string>;
  /** Runs a task to its end; it says that it landed `commit`. */
  landed: (commit: string, options?: string[]) => Promise<string>;
  /** The same, for a task its worker gave this line of what to try. */
  toTry: (commit: string, line: string) => Promise<string>;
  /** Runs a task that releases `commit` as this version. */
  release: (version: string, commit: string) => Promise<void>;
  /** The lines `ofs show` prints of the task's states. */
  shown: (task: string) => Promise<string[]>;
  states: (task: string) => Promise<z.infer<typeof States> | undefined>;
  /** The payloads of the marks in the task's log. */
  marks: (task: string) => Promise<JsonObject[]>;
  declare: (delegates: Record<string, DelegateMapping>) => void;
  /** Writes the factory's file again, with these states. */
  rewrite: (states?: JsonObject[]) => void;
}

export async function statesHome(
  temp: (prefix: string) => string,
  states = STATES,
): Promise<StatesHome> {
  const home = temp("states-home");
  const repo = makeRepo(
    join(temp("states-repo"), "app"),
    "https://github.com/example-test/app.git",
  );
  const root = writeFactory(temp("states"), {
    name: FACTORY,
    repositories: [],
  });
  rmSync(join(root, "factory.yaml"));
  writeStates(root, states);
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(root, {
    env,
    checkouts: { "example-test/app": repo },
  });
  let kind = "code";
  let lands = "f".repeat(40);
  let toTry: string | undefined;
  let released: JsonObject | undefined;
  const drivers = fakeDrivers([
    {
      kind: "stage",
      stage: "build",
      reply: () =>
        toTry === undefined
          ? reply.done({ kind })
          : { result: { status: "done", outputs: { kind }, try: toTry } },
    },
    { kind: "stage", stage: "check", reply: reply.done({ note: "fine" }) },
    {
      kind: "stage",
      stage: "land",
      reply: () => reply.done(released ?? { result: "merged", commit: lands }),
    },
  ]);
  const run: StatesHome["run"] = (args, extra = {}) =>
    cli(args, {
      home,
      cwd: home,
      env: { OFS_ACTOR: "sam", ...extra },
      driverFactory: drivers.factory,
    });
  const ok = async (args: string[]) => {
    const done = await run(args);
    expect(done.code, done.out + done.err).toBe(0);
    return done.out;
  };
  const start: StatesHome["start"] = async (of, options = []) => {
    kind = of;
    const out = await ok([
      "run",
      "make a change",
      "--factory",
      FACTORY,
      ...options,
    ]);
    return { id: taskIdFrom(out), gate: gateIdFrom(out) };
  };
  const answer: StatesHome["answer"] = async (id, choice) => {
    const out = await ok(["answer", id, choice]);
    return out.includes("gate g-") ? gateIdFrom(out) : "";
  };
  let commits = 0;
  const landed: StatesHome["landed"] = async (commit, options) => {
    lands = commit;
    const task = await start("docs", options);
    await answer(task.gate, "approve");
    return task.id;
  };
  return {
    home,
    env,
    run,
    start,
    answer,
    commit: () => {
      commits += 1;
      gitIn(repo, "commit", "--allow-empty", "-m", `commit ${commits}`);
      return gitIn(repo, "rev-parse", "HEAD");
    },
    landed,
    toTry: async (commit, line) => {
      toTry = line;
      const task = await landed(commit);
      toTry = undefined;
      return task;
    },
    release: async (version, commit) => {
      released = { result: "released", version, commit };
      await landed(commit);
      released = undefined;
    },
    shown: async (task) => {
      const lines = (await ok(["show", task])).split("\n");
      const from = lines.findIndex((line) => line.startsWith("  states: "));
      if (from === -1) return [];
      const rest = lines.slice(from + 1);
      const to = rest.findIndex((line) => !line.startsWith("    "));
      return [lines[from] ?? "", ...rest.slice(0, to)];
    },
    states: async (task) =>
      parseJson(Shown, await ok(["show", task, "--json"])).states,
    marks: async (task) =>
      (await ok(["log", task, "--json"]))
        .trim()
        .split("\n")
        .map((line) => parseJson(Event, line))
        .filter(({ type }) => type === "mark.given")
        .map(({ payload }) => JSON.parse(JSON.stringify(payload))),
    declare: (delegates) =>
      updateConfig(env, (config) => {
        config.delegates = delegates;
      }),
    rewrite: (next = STATES) => writeStates(root, next),
  };
}
