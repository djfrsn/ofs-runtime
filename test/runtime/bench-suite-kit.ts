/** A benchmark suite of small tasks, and tasks that have passed every check without any being run. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { newEvent } from "../../src/exec/events.js";
import { shortId } from "../../src/exec/ids.js";
import { validateFactory } from "../../src/load/index.js";
import { openBenchStore } from "../../src/measure/paths.js";
import { loadSuite } from "../../src/measure/suite.js";
import { withVersion } from "../../src/measure/task-version.js";
import { readExamFiles } from "../../src/measure/trial-exam.js";
import type { RegisteredFactory } from "../../src/registry/config.js";

export function put(file: string, text: string): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

const taskNames = (count: number) =>
  Array.from({ length: count }, (_, i) => `t${String(i + 1).padStart(2, "0")}`);

/** Writes suite `core` with `tasks` tasks and one configuration for each model. */
export function writeSuite(
  factory: string,
  {
    tasks = 20,
    configurations = ["small", "large"],
    judge,
  }: { tasks?: number; configurations?: string[]; judge?: string } = {},
): void {
  const dir = join(factory, "benchmarks", "core");
  const names = taskNames(tasks);
  put(
    join(dir, "suite.yaml"),
    stringify({
      name: "Core",
      worker: "implementer",
      configurations: configurations.map((name) => ({
        name,
        workers: [{ worker: "implementer", model: name }],
      })),
      tasks: names,
      ...(judge !== undefined && { correctnessScorer: { model: judge } }),
    }),
  );
  for (const name of names)
    put(
      join(dir, "tasks", `${name}.yaml`),
      stringify({
        title: name,
        prompt: `Do ${name}.`,
        successCriteria: "done",
        "x-ofs": { checks: [{ name: "ok", run: "exit 0" }] },
      }),
    );
}

/** A configuration no suite has: it tried the tasks out and is in no comparison. */
const PROBE = "probe";

/** Writes down that every task of suite `core`, as its files are now, passed its five checks. */
export async function passChecks(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const { effective } = await validateFactory(entry.path);
  if (effective === undefined) throw new Error("the factory is not valid");
  const suite = loadSuite(effective, "core");
  const store = openBenchStore({ name: entry.name, root: entry.path }, { env });
  const runId = shortId("b");
  const tasks = suite.tasks.map((task) =>
    withVersion(suite.slug, task, readExamFiles(suite.dir, task)),
  );
  const events = tasks.flatMap(({ version, task }, i) => {
    const about = { suite: suite.slug, task: task.slug, version };
    const passed = { ...about, passed: true, problems: [] };
    const cell = { configuration: PROBE, task: task.slug, trial: 1 };
    const index = i + 1;
    const ended = { ...cell, index, outcome: "pass", ran: true };
    put(
      join(store.paths.dir, `runs/${runId}/trials/trial-${index}/trial.json`),
      JSON.stringify({ ...ended, versions: { task: version } }),
    );
    return [
      newEvent("bench.task.checked", { ...passed, check: "names" }),
      newEvent("bench.task.checked", { ...passed, check: "exam" }),
      newEvent("bench.task.checked", { ...passed, check: "faults" }),
      newEvent("bench.task.read", {
        ...about,
        examAsks: [],
        requestAsks: [],
        adapter: "test",
        model: "reader",
      }),
      newEvent("bench.task.decided", {
        ...about,
        accepted: true,
        reason: "nothing is missing",
      }),
      newEvent("bench.run.trial.started", { ...cell, index }),
      newEvent("bench.run.trial.ended", ended),
    ];
  });
  store.append(
    runId,
    [
      newEvent("bench.run.queued", {
        name: "Tried out",
        suite: { slug: suite.slug, name: suite.name, version: suite.version },
        factory: { commit: "0".repeat(40) },
        configurations: [PROBE],
        tasks: suite.tasks.map(({ slug }) => slug),
        trials: 1,
        kind: "try-out",
      }),
      ...events,
      newEvent("bench.run.ended", { state: "succeeded" }),
    ],
    { runId },
  );
  store.close();
}
