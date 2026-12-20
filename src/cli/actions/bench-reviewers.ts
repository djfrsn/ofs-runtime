/** The work of `ofs bench reviewers`; `src/cli/commands/bench-reviewers.ts` declares it. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveAdapters, type AdapterConfig } from "../../harness/adapters.js";
import { AcpAgentDriver } from "../../harness/driver.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
} from "../../harness/permissions.js";
import { MemorySessionTable } from "../../harness/session-table.js";
import type { AgentDriver } from "../../model/types.js";
import { readConfig } from "../../registry/config.js";
import {
  renderReviewerMarkdown,
  runReviewerBench,
  type ReviewRecord,
} from "../../review/bench/run.js";
import {
  buildSuiteRepo,
  checkSuiteRepo,
  defaultSuiteDir,
  loadReviewerSuite,
  pick,
  type ReviewerConfig,
} from "../../review/bench/suite.js";
import type { CliContext } from "../context.js";

/** How the command gets its agents; tests inject the fake agent. */
export interface ReviewerBenchDeps {
  /** Adapters of this machine, to check the configurations before any turn. */
  adapters(): Record<string, AdapterConfig>;
  driverFor(config: ReviewerConfig): AgentDriver;
}

/** The flags of `ofs bench reviewers`; `--config` and `--case` are read from the subcommand too. */
export interface ReviewerBenchFlags {
  config: string[];
  case: string[];
  suite?: string;
  repo?: string;
  json?: boolean;
  out?: string;
}

function machineReviewerBenchDeps(env: NodeJS.ProcessEnv): ReviewerBenchDeps {
  let cached:
    | { adapters: Record<string, AdapterConfig>; driver: () => AgentDriver }
    | undefined;
  const machine = () => {
    if (!cached) {
      const config = readConfig(env);
      const { adapters } = resolveAdapters(config.adapters);
      const policy = applyPolicyOverride(
        defaultPermissionPolicy(env),
        config.permissions,
        "config.yaml permissions",
      ).policy;
      cached = {
        adapters,
        driver: () =>
          new AcpAgentDriver({
            adapters,
            sessions: new MemorySessionTable(),
            policy,
            env,
          }),
      };
    }
    return cached;
  };
  return {
    adapters: () => machine().adapters,
    driverFor: () => machine().driver(),
  };
}

function line(r: ReviewRecord): string {
  const cost =
    r.usage.costUsd === null ? "" : `, $${r.usage.costUsd.toFixed(4)}`;
  return `${r.config} / ${r.case}: ${r.outcome}${r.error ? ` (${r.error})` : ""} in ${(r.durationMs / 1000).toFixed(1)} s${cost}\n`;
}

/** Measures how often reviewer models catch planted bugs. */
export async function benchReviewersAction(
  context: CliContext,
  deps: ReviewerBenchDeps | undefined,
  flags: { all: ReviewerBenchFlags; own: ReviewerBenchFlags },
): Promise<void> {
  const { io, setExitCode, options } = context;
  const { all: opts, own } = flags;
  let tempRepo: string | undefined;
  try {
    const suite = loadReviewerSuite(opts.suite ?? defaultSuiteDir());
    const configs = pick(suite.configs, own.config, (c) => c.name, "config");
    const cases = pick(suite.cases, own.case, (c) => c.id, "case");
    const machine =
      deps ?? machineReviewerBenchDeps(options.env ?? process.env);
    const adapters = machine.adapters();
    for (const c of configs) {
      if (!adapters[c.adapter])
        throw new Error(
          `config ${c.name}: unknown adapter ${c.adapter} (known: ${Object.keys(adapters).join(", ")})`,
        );
    }
    let repoDir = opts.repo;
    if (repoDir === undefined) {
      tempRepo = mkdtempSync(join(tmpdir(), "ofs-review-fixture-"));
      repoDir = join(tempRepo, "repo");
      await buildSuiteRepo(suite, repoDir);
    } else await checkSuiteRepo(suite, repoDir);
    const report = await runReviewerBench({
      suite,
      repoDir,
      configs,
      cases,
      driverFor: (c) => machine.driverFor(c),
      onReview: (r) => io.stderr(line(r)),
    });
    const markdown = renderReviewerMarkdown(report);
    if (opts.out !== undefined) writeFileSync(opts.out, markdown);
    io.stdout(opts.json ? `${JSON.stringify(report, null, 2)}\n` : markdown);
    setExitCode(0);
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    setExitCode(1);
  } finally {
    if (tempRepo) rmSync(tempRepo, { recursive: true, force: true });
  }
}
