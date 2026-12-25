/**
 * What the Benchmarks page reads: `/api/measure` with the factory's files (`?factory=<id>`), and of
 * it the runs and the suites of that factory; with `&run=<id>` the run that is opened. One request.
 * It is asked for again when a benchmark run or a check of a benchmark task goes on, and when
 * anything of the factory changes. A run that has not ended is read by `bench-reads.ts`.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { Verdict } from "./verdict-reads.ts";

const Factory = z.object({ id: z.string() });

const RunRow = z.object({
  factory: Factory,
  runId: z.string(),
  suite: z.string(),
  // The suite's folder name. Absent from a server that does not say, and for a broken report.
  suiteSlug: z.string().optional(),
  startedAt: z.string().optional(),
  configurations: z.number(),
  tasks: z.number(),
  trials: z.number(),
  // How a queued run stands; absent for a run of a version that queued none.
  state: z.string().optional(),
  reason: z.string().optional(),
  problem: z.string().optional(),
  // Absent where the server is of a version that does not say.
  endedAt: z.string().optional(),
  costUsd: z.number().nullable().optional(),
});

const Author = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("person") }),
  z.object({ kind: z.literal("model"), model: z.string() }),
]);

const Standing = z.object({
  checks: z.array(
    z.object({
      check: z.enum(["names", "exam", "faults", "request", "trial"]),
      state: z.enum(["passed", "failed", "open", "decide"]),
      text: z.string(),
    }),
  ),
  triedBy: z.array(z.string()),
});

const Suite = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string().optional(),
  target: z.string(),
  judgeModel: z.string().optional(),
  configurations: z.array(
    z.object({
      name: z.string(),
      overrides: z.string(),
      // Each override apart. Absent from a server that gives the words only.
      parts: z
        .array(
          z.object({
            worker: z.string(),
            harness: z.string().optional(),
            model: z.string().optional(),
          }),
        )
        .optional(),
    }),
  ),
  tasks: z.array(
    z.object({
      slug: z.string(),
      title: z.string(),
      checks: z.number(),
      refs: z.array(z.object({ repository: z.string(), commit: z.string() })),
      author: Author.optional().catch(undefined),
      // How it stands on its checks. Absent from a server that does not say.
      state: Standing.optional(),
    }),
  ),
  command: z.string(),
});

const Trial = z.object({
  trial: z.number(),
  outcome: z.string(),
  ran: z.boolean(),
  reason: z.string().optional(),
  durationMs: z.number().nullable(),
  costUsd: z.number().nullable(),
  // `graded`, or why the judge did not run: what it said is not sent.
  judge: z.string().optional(),
  // True when a check of the trial ran into its time limit.
  timedOut: z.boolean().optional(),
  // True when its agent was stopped at the time limit of a trial.
  outOfTime: z.boolean().optional(),
});

const Configuration = z.object({
  name: z.string(),
  overrides: z.string(),
  trials: z.number(),
  ran: z.number(),
  pass: z.number(),
  fail: z.number(),
  codePassRate: z.number().nullable(),
  notRunReason: z.string().optional(),
  costUsd: z.number().nullable(),
  costReported: z.number(),
  meanDurationMs: z.number().nullable(),
});

const Run = z.object({
  factory: Factory,
  runId: z.string(),
  suite: z.object({ slug: z.string(), name: z.string() }),
  target: z.string(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  trialsPerTask: z.number(),
  judgeModel: z.string().optional(),
  // What the factory's files stood at, who started the run and what a trial may take at most.
  commit: z.string().optional(),
  branch: z.string().optional(),
  startedBy: z.string().optional(),
  limitSeconds: z.number().optional(),
  // Absent for a run of a version that worked out none.
  verdict: Verdict.optional(),
  configurations: z.array(Configuration),
  tasks: z.array(z.object({ slug: z.string(), title: z.string() })),
  cells: z.array(
    z.object({
      configuration: z.string(),
      task: z.string(),
      trials: z.array(Trial),
    }),
  ),
  judge: z.object({
    verdicts: z.number(),
    costUsd: z.number().nullable(),
    costReported: z.number(),
  }),
  chart: z.object({
    points: z.array(
      z.object({
        configuration: z.string(),
        costUsd: z.number(),
        passRate: z.number(),
      }),
    ),
    omitted: z.array(
      z.object({ configuration: z.string(), reason: z.string() }),
    ),
  }),
});

const Answer = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  runs: z.array(RunRow),
  run: Run.optional(),
  runProblem: z.object({ runId: z.string(), message: z.string() }).optional(),
  // Absent when the factory's files cannot be read, or the server does not say.
  suites: z.array(Suite).optional(),
});

export type RunRowData = z.infer<typeof RunRow>;
export type SuiteData = z.infer<typeof Suite>;
export type RunData = z.infer<typeof Run>;
export type TrialData = z.infer<typeof Trial>;
export type ConfigurationData = z.infer<typeof Configuration>;

export interface BenchmarksData {
  readonly now: string;
  /** Of this factory, newest first. */
  readonly runs: readonly RunRowData[];
  readonly suites: readonly SuiteData[] | undefined;
  /** The run that was asked for, when it is of this factory and its report reads. */
  readonly run: RunData | undefined;
  /** Why the run that was asked for is not shown. */
  readonly runProblem: string | undefined;
}

/** The path of the request; with the run that is opened, when one is. */
export function measurePath(factory: string, run: string | null): string {
  const asked = new URLSearchParams({ factory });
  if (run !== null) asked.set("run", run);
  return `/api/measure?${asked.toString()}`;
}

const NOT_HERE = "No benchmark run of this factory has this id.";

/** What the page shows of an answer: only what is of this factory. */
export function benchmarksOf(
  answer: z.infer<typeof Answer>,
  factory: string,
  asked: string | null,
): BenchmarksData {
  const { now, suites, runProblem } = answer;
  // Without `run` the server gives the newest run of any factory: the page opens none by itself.
  const run =
    asked !== null && answer.run?.factory.id === factory
      ? answer.run
      : undefined;
  const missing = asked !== null && run === undefined;
  return {
    now,
    runs: answer.runs.filter((row) => row.factory.id === factory),
    suites,
    run,
    runProblem: missing ? (runProblem?.message ?? NOT_HERE) : undefined,
  };
}

export const benchmarksQuery = (
  ask: Ask,
  factory: string,
  run: string | null,
) =>
  queryOptions({
    queryKey: ["measure", factory, "benchmarks", run],
    queryFn: async (): Promise<BenchmarksData> => {
      const path = measurePath(factory, run);
      const reply = await ask(path);
      // The server refuses an id that no run can have: the page says that there is no such run.
      if (reply.status === 400 && run !== null) {
        const list = await ask(measurePath(factory, null));
        if (!list.ok) throw new Error(`${path} answered ${list.status}`);
        const answer = Answer.parse(await list.json());
        return { ...benchmarksOf(answer, factory, null), runProblem: NOT_HERE };
      }
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return benchmarksOf(Answer.parse(await reply.json()), factory, run);
    },
    meta: {
      follows: [
        { factory, kind: "tasks" },
        { factory, kind: "bench" },
      ],
    },
  });
