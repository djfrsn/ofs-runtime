/**
 * The setup of the tests of a delivery that sends its task back at a visit limit
 * (`target-round.test.ts`, `failed-check-limit.test.ts`): a target that changes the line the task
 * changed, an implementer that merges what a repair names, and what the log says of each entry.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { EventOf, OfsEvent } from "../../src/exec/events.js";
import { git } from "../helpers/delivery.js";
import { setup, type Script, type Setup } from "./deliver-sync-setup.js";
import { cli, gateIdFrom, taskIdFrom } from "./helpers.js";

/** `implement` asks a person at its limit. */
export const GATE = "atVisitLimit: { gate: true, accept: deliver }";

/** The other stages of the loop may be entered once. */
export const ONCE = { review: 1, deliver: 1 };

/**
 * A task whose target changes the line the task changed, during each visit of `implement` in
 * `conflictsAt`. The implementer merges what a repair names and resolves the file.
 */
export async function conflicting(
  temp: (prefix: string) => string,
  conflictsAt: readonly number[],
  script: Omit<Script, "files" | "implement">,
): Promise<Setup> {
  const implement: NonNullable<Script["implement"]> = {};
  for (const visit of [1, 2, 3, 4, 5, 6])
    implement[visit] = (cwd, prompt) => {
      const sha = /git merge ([0-9a-f]{40})/.exec(prompt)?.[1];
      if (sha !== undefined) {
        expect(() => git(cwd, "merge", "-q", "--no-edit", sha)).toThrow();
        writeFileSync(join(cwd, "shared.txt"), `resolved ${visit}\n`);
      }
      if (conflictsAt.includes(visit))
        s.moveMain({ "shared.txt": `theirs ${visit}\n` });
    };
  const s: Setup = await setup(temp, {
    ...script,
    implement,
    files: (visit): Record<string, string> =>
      visit === 1
        ? { "shared.txt": "ours\n" }
        : { [`feature${visit}.txt`]: `feature ${visit}\n` },
  });
  return s;
}

/** Starts the task and runs it to its first stop. */
export async function start(s: Setup): Promise<string> {
  const run = await cli(["run", "Add the feature."], s.opts);
  return taskIdFrom(run.out + run.err);
}

/** Answers the open gate and runs the task on. */
export async function answer(s: Setup, choice: string) {
  const gates = await cli(["gates"], s.opts);
  return await cli(["answer", gateIdFrom(gates.out), choice], s.opts);
}

/** Every entry: the stage and its number, `*` when the limit does not count it. */
export const entries = (events: readonly OfsEvent[]): string[] =>
  events.flatMap((e) =>
    e.type === "visit.counted"
      ? [`${e.stage} ${e.payload.visit}${e.payload.targetMoved ? "*" : ""}`]
      : [],
  );

export const gatesOf = (
  events: readonly OfsEvent[],
): EventOf<"gate.opened">[] =>
  events.filter((e): e is EventOf<"gate.opened"> => e.type === "gate.opened");

/** The reason the task last failed with. */
export const failure = (events: readonly OfsEvent[]): string | undefined => {
  const last = events.findLast((e) => e.type === "task.failed");
  return last?.type === "task.failed" ? last.payload.reason : undefined;
};

export const completed = (events: readonly OfsEvent[]): boolean =>
  events.some((e) => e.type === "task.completed");
