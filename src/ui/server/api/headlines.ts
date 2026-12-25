/**
 * `GET /api/headlines`: cost per merged pull request, merged pull requests and median time to
 * completion of the last 30 days, with a line for each: over every factory together and of each.
 *
 * Every number comes from `src/numbers/headlines.ts`. One request serves all factories, and it
 * reads two indexes that each fold an event once: the one the overview keeps and the one of the
 * spend. So the first request after the server started reads the logs, a slice at a time with
 * other requests answered in between, and later ones what is new.
 */
import {
  HEADLINE_DEFINITIONS,
  headlinesOf,
  headlineTasks,
  NUMBER_DEFINITIONS,
  rangeOf,
  SPEND_DEFINITIONS,
  type HeadlineTask,
} from "../../../numbers/index.js";
import type { UiContext } from "../context.js";
import type { Route } from "../routes.js";
import type { HeadlinesResponse } from "./headlines-types.js";
import { rangeViewOf } from "./numbers.js";

async function headlines(ctx: UiContext): Promise<HeadlinesResponse> {
  const now = ctx.now();
  const options = { now, offsetMinutes: ctx.offsetMinutes() };
  const found = new Map<string, HeadlineTask[]>();
  for (const entry of ctx.home.factories()) {
    const spend = (await ctx.spendInSlices(entry)).tasks;
    const facts = ctx.index(entry).facts.values();
    found.set(
      entry.id,
      headlineTasks(facts, (taskId) => spend.get(taskId), options),
    );
  }
  const problems = ctx.home.problems();
  // One that was registered and never ran has no store yet: nothing finished in it, which is known.
  for (const { entry, problem } of problems)
    if (problem.kind === "missing") found.set(entry.id, []);
  return {
    now: new Date(now).toISOString(),
    range: rangeViewOf("30d", rangeOf("30d", now, options.offsetMinutes)),
    total:
      found.size === 0
        ? null
        : headlinesOf([...found.values()].flat(), options),
    factories: [...found].map(([id, tasks]) => ({
      id,
      ...headlinesOf(tasks, options),
    })),
    notRead: problems.filter(({ problem }) => problem.kind !== "missing")
      .length,
    definitions: {
      mergedCost: SPEND_DEFINITIONS.mergedCost,
      merged: SPEND_DEFINITIONS.merged,
      ttcMedian: NUMBER_DEFINITIONS.ttcMedian,
      ...HEADLINE_DEFINITIONS,
    },
  };
}

export const routes: Route[] = [
  { pattern: /^\/api\/headlines$/, handle: ({ ctx }) => headlines(ctx) },
];
