import {
  FakeAgent,
  reply,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import type { Store } from "../../src/exec/store.js";
import type { EffectiveFactory, TurnRequest } from "../../src/model/types.js";
import {
  openBenchStore,
  runBenchmark,
  type BenchReport,
  type ReportFiles,
  type RunBenchmarkOptions,
  type TrialRecord,
} from "../../src/measure/index.js";
import { addSuite, claim, FIXTURE_KEY } from "./helpers.js";

/** Runs of the fixture suite shared by the benchmark tests. */

export const SONNET = "sonnet";

/**
 * The implementer fixes the code only when it runs on the `sonnet` configuration's model; on the
 * other it claims success without changing anything. The judge always says `pass`.
 */
const agentScript: FakeScript = (turn: TurnRequest) => {
  if (turn.kind === "judge")
    return {
      result: { label: "pass", reason: "the agent says the tests pass" },
      usage: { inputTokens: 50, costUsd: 0.5 },
    };
  if (turn.kind === "stage")
    return claim(turn, turn.worker.harness.model === SONNET);
  throw new Error(`unexpected ${turn.kind} turn`);
};

/** The implementer fixes the code, every other stage says it is done, and the judge says `fail`. */
const stageScript: FakeScript = (turn) => {
  if (turn.kind === "judge")
    return { result: { label: "fail", reason: "scripted" } };
  if (turn.meta.stage === "implement") return claim(turn, true);
  return reply.done({ note: `${turn.meta.stage ?? ""} done` });
};

/** A clock that advances one step (a second by default) per reading; a trial's run is one step. */
export function ticking(stepMs = 1000): () => number {
  let t = Date.UTC(2026, 0, 1);
  return () => (t += stepMs);
}

export function trial(
  report: BenchReport,
  configuration: string,
  task: string,
): TrialRecord {
  const found = report.trials.find(
    (t) => t.configuration === configuration && t.task === task,
  );
  if (!found) throw new Error(`no trial ${configuration}/${task}`);
  return found;
}

/** A run of the fixture suite, and the fake agents that played it. */
interface FixtureRun {
  report: BenchReport;
  bench: Store;
  files?: ReportFiles | undefined;
  agents: FakeAgent[];
  judge: FakeAgent;
}

/** Runs the `fixture` suite on the fixture repository in `repoDir`, with `agentScript` unless `extra` says otherwise. */
export async function runFixtureSuite(
  repoDir: string,
  factory: EffectiveFactory,
  extra: Partial<RunBenchmarkOptions> = {},
): Promise<FixtureRun> {
  const bench = openBenchStore(factory);
  const agents: FakeAgent[] = [];
  const judge = new FakeAgent(agentScript);
  const result = await runBenchmark({
    factory,
    suite: "fixture",
    store: bench,
    driverFor: () => {
      const agent = new FakeAgent(agentScript, { sessions: bench.sessions });
      agents.push(agent);
      return agent;
    },
    judgeDriver: judge,
    checkouts: { [FIXTURE_KEY]: repoDir },
    now: ticking(),
    ...extra,
  });
  return { report: result.report, bench, files: result.files, agents, judge };
}

/**
 * Gives the factory the blueprint plan (foreman, gate `approve`) -> implement (implementer) ->
 * review (foreman) -> end, and two suites on the fix-median task: `whole` (one task with a
 * scripted answer to the gate, one without) and `one-stage` (the implement stage only). Returns
 * the options of a run of either suite.
 */
export function gateSuites(
  factory: EffectiveFactory,
  repo: { readonly dir: string; readonly shas: Record<string, string> },
): (suite: string) => RunBenchmarkOptions {
  const base = factory.blueprint?.root;
  if (!base) throw new Error("no blueprint");
  const implement = base.stages["implement"];
  if (!implement) throw new Error("no implement stage");
  factory.blueprint = {
    root: {
      ...base,
      start: [{ to: "plan", ext: {} }],
      stages: {
        plan: {
          kind: "leaf",
          name: "plan",
          worker: "foreman",
          prompt: "Plan the change.",
          gates: [
            {
              name: "approve",
              prompt: "Approve the plan?",
              outputs: "yes or no",
              ext: { "x-ofs": { answers: ["yes", "no"] } },
            },
          ],
          to: [{ to: "implement", ext: {} }],
          ext: {},
        },
        implement: { ...implement, to: [{ to: "review", ext: {} }] },
        review: {
          kind: "leaf",
          name: "review",
          worker: "foreman",
          prompt: "Review it.",
          gates: [],
          to: [{ to: "end", ext: {} }],
          ext: {},
        },
      },
    },
    ext: {},
  };
  const ref = (slug: string): string[] => [
    `github.com:${FIXTURE_KEY}@${repo.shas[slug] ?? ""}`,
  ];
  const checks = [
    { name: "tests", run: "node --test tasks/fix-median/median.test.mjs" },
  ];
  addSuite(
    factory,
    "whole",
    { name: "Whole", scopeMode: "task" },
    {
      scripted: {
        title: "Scripted",
        prompt: "Fix tasks/fix-median/.",
        successCriteria: "x",
        startingRepoRefs: ref("fix-median"),
        "x-ofs": { checks, gateAnswers: { approve: "yes" } },
      },
      unscripted: {
        title: "Unscripted",
        prompt: "Fix tasks/fix-median/.",
        successCriteria: "x",
        startingRepoRefs: ref("fix-median"),
        "x-ofs": { checks },
      },
    },
  );
  addSuite(
    factory,
    "one-stage",
    { name: "One stage", stage: "implement" },
    {
      only: {
        title: "Only",
        prompt: "Fix tasks/fix-median/.",
        successCriteria: "x",
        startingRepoRefs: ref("fix-median"),
        "x-ofs": { checks },
      },
    },
  );
  return (suite) => ({
    factory,
    suite,
    store: openBenchStore(factory),
    driverFor: () => new FakeAgent(stageScript),
    judgeDriver: new FakeAgent(stageScript),
    checkouts: { [FIXTURE_KEY]: repo.dir },
  });
}
