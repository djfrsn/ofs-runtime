/**
 * What the `ofs run --effort` tests share: running one task of the review factory
 * (`test/review/helpers.ts`) with the fake agent, and reading back the reasoning level each
 * turn's worker carried. No model is involved; the levels are words the scripted agent never
 * checks.
 */
import { expect } from "vitest";
import { z } from "zod";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import { logOf, registered, reviewRules } from "../review/helpers.js";
import { ANTHROPIC_ONLY, type Roles } from "../review/machines.js";
import { cli, fakeDrivers, taskIdFrom } from "./helpers.js";

/** A factory whose `workerDefaults` declare a reasoning level, under the role mappings. */
export const FACTORY_LEVEL = {
  workerDefaults: {
    harness: {
      type: "claude-code",
      model: "test-model",
      reasoningLevel: "medium",
    },
  },
};

/** The distinct reasoning levels that worker's turns ran at, in order of first use. */
export function levels(
  calls: TurnRequest[],
  worker: string,
): Array<string | null> {
  const seen: Array<string | null> = [];
  for (const call of calls) {
    if (call.worker.id !== worker) continue;
    const level = call.worker.harness.reasoningLevel ?? null;
    if (!seen.includes(level)) seen.push(level);
  }
  return seen;
}

/** One turn as these tests read it: the visit, the session it ran in, and its level. */
export function turnsOf(
  calls: TurnRequest[],
  worker: string,
): Array<{ visit: number | undefined; session: string; level: string | null }> {
  return calls
    .filter((call) => call.worker.id === worker)
    .map((call) => ({
      visit: call.meta.visit,
      session: call.sessionKey,
      level: call.worker.harness.reasoningLevel ?? null,
    }));
}

/** The `reasoningLevel` of the task's first `review.assigned`, as its log holds it. */
export async function assignedLevel(
  home: string,
  taskId: string,
): Promise<string | undefined> {
  const assigned = (await logOf(home, taskId)).find(
    (e) => e.type === "review.assigned",
  );
  expect(assigned, "the task has a review.assigned").toBeDefined();
  return z.string().optional().parse(assigned?.payload["reasoningLevel"]);
}

/** The roles of `ANTHROPIC_ONLY` with a `reasoningLevel` on some of them. */
export function withLevels(levelsByRole: Record<string, string>): Roles {
  const out: Roles = {};
  for (const [role, mapping] of Object.entries(ANTHROPIC_ONLY)) {
    const level = levelsByRole[role];
    out[role] =
      level === undefined ? mapping : { ...mapping, reasoningLevel: level };
  }
  return out;
}

export interface TaskRun {
  home: string;
  taskId: string;
  calls: TurnRequest[];
}

/**
 * Runs one task of the review factory with these roles and `ofs run` options, in a home of the
 * caller's own `useTemp` (which removes it after the test).
 */
export function effortRunner(
  temp: (prefix: string) => string,
): (
  roles: Roles,
  args: string[],
  spec?: Parameters<typeof registered>[2],
  rules?: FakeRule[],
) => Promise<TaskRun> {
  return async (roles, args, spec = {}, rules = reviewRules()) => {
    const { home, repo } = await registered(temp, roles, spec);
    const drivers = fakeDrivers(rules);
    const run = await cli(["run", "Add a greet function.", ...args], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    return { home, taskId: taskIdFrom(run.out), calls: drivers.calls() };
  };
}
