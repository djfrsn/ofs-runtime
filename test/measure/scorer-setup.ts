import { Executor } from "../../src/exec/executor.js";
import {
  FakeAgent,
  reply,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import type { Store } from "../../src/exec/store.js";
import type { EffectiveFactory, JsonObject } from "../../src/model/types.js";
import { loadBenchFactory } from "./helpers.js";

/** The bench factory with test scorers, its tasks run to completion, and a scripted judge. */

export const SECRET = "value-that-must-never-reach-a-judge";

export function addScorer(
  factory: EffectiveFactory,
  slug: string,
  data: JsonObject,
  body = `Rubric of ${slug}.`,
): void {
  factory.loaded.scorers[slug] = {
    file: `scorers/${slug}/scorer.md`,
    data,
    body,
  };
}

export const twoLabels = [
  { value: "good", score: 1 },
  { value: "bad", score: 0 },
];

export async function scorerFactory(): Promise<EffectiveFactory> {
  const factory = await loadBenchFactory();
  addScorer(factory, "impl-stage", {
    name: "Implement stage",
    stages: ["implement"],
    labels: twoLabels,
    passingScore: 0.5,
    "x-ofs": { maxAttempts: 1 },
  });
  addScorer(factory, "whole-task", {
    name: "Whole task",
    scopeMode: "task",
    labels: twoLabels,
    passingScore: 0.5,
    samplingRate: 0,
    model: "judge-model-x",
  });
  addScorer(factory, "foreman-only", {
    name: "Foreman only",
    workers: ["foreman"],
    labels: twoLabels,
    passingScore: 0.5,
  });
  return factory;
}

/** Runs the bench factory's blueprint (foreman -> implement -> end) for `n` tasks. */
export async function completedTasks(
  factory: EffectiveFactory,
  store: Store,
  n: number,
): Promise<string[]> {
  const agent = new FakeAgent((turn) =>
    reply.done(
      { summary: `changed tasks/fix-median for ${turn.taskId}` },
      { text: "Ran node --test: 3 passing." },
    ),
  );
  const executor = new Executor({
    factory,
    store,
    driver: agent,
    env: { OFS_TEST_SECRET: SECRET },
  });
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const task = executor.createTask(`Fix the median, request ${i + 1}.`);
    await executor.run(task.id);
    ids.push(task.id);
  }
  return ids;
}

/** change-quality: first an unknown label, then `solid`. impl-stage: never a valid answer. whole-task: `good`. */
export const judgeScript: FakeScript = (turn) => {
  if (turn.kind !== "judge") throw new Error("only judge turns expected");
  switch (turn.worker.id) {
    case "scorer:change-quality":
      return turn.meta.attempt === 1
        ? { result: { label: "excellent", reason: "great" } }
        : { result: { label: "solid", reason: "tests ran and pass" } };
    case "scorer:impl-stage":
      return { raw: "I think it is fine." };
    default:
      return { result: { label: "good", reason: "fine" } };
  }
};
