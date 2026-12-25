/**
 * `GET /api/bench-estimate?factory=<id>&suite=<slug>`: what the earlier trials of a suite took and
 * cost, for each task under each configuration, read from the reports of the suite's runs. It is
 * all the runtime knows of what a run will cost before it runs: a price list says what a token
 * costs, and nothing says how many a trial will use. A task and configuration without an earlier
 * trial has no cell, and the page says "no estimate" for it.
 */
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type { UiContext } from "../context.js";
import type {
  BenchEstimateCell,
  BenchEstimateResponse,
} from "./bench-estimate-types.js";
import { factoryDirs, runFiles } from "./bench-runs.js";

interface Sums {
  trials: number;
  timed: number;
  ms: number;
  priced: number;
  usd: number;
}

function estimate(ctx: UiContext, url: URL): BenchEstimateResponse {
  const id = url.searchParams.get("factory");
  const suite = url.searchParams.get("suite") ?? "";
  const dir = factoryDirs(ctx).find((one) => one.ref.id === id);
  if (dir === undefined) throw new HttpError(404, "no such factory");
  if (suite === "") throw new HttpError(400, "name a suite: ?suite=<slug>");
  const reports = runFiles(ctx, [dir]).flatMap(({ report }) =>
    report !== undefined && report.suite.slug === suite ? [report] : [],
  );
  const cells = new Map<string, Sums>();
  for (const report of reports)
    for (const trial of report.trials) {
      const { configuration, task } = trial;
      if (!trial.ran || configuration === undefined || task === undefined)
        continue;
      const key = JSON.stringify([configuration, task]);
      const sums = cells.get(key) ?? {
        trials: 0,
        timed: 0,
        ms: 0,
        priced: 0,
        usd: 0,
      };
      sums.trials += 1;
      if (trial.durationMs !== null) {
        sums.timed += 1;
        sums.ms += trial.durationMs;
      }
      if (trial.usage.costUsd !== null) {
        sums.priced += 1;
        sums.usd += trial.usage.costUsd;
      }
      cells.set(key, sums);
    }
  return {
    factory: dir.ref,
    suite,
    runs: reports.length,
    cells: [...cells].map(([key, sums]): BenchEstimateCell => {
      const [configuration = "", task = ""]: string[] = JSON.parse(key);
      return {
        configuration,
        task,
        trials: sums.trials,
        durationMs: sums.timed === 0 ? null : sums.ms / sums.timed,
        costReported: sums.priced,
        costUsd: sums.priced === 0 ? null : sums.usd / sums.priced,
      };
    }),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/bench-estimate$/,
    handle: ({ ctx, url }) => estimate(ctx, url),
  },
];
