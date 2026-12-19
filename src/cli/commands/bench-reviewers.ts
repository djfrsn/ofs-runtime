import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Command } from "commander";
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
import type { CliCommand } from "../context.js";

const collect = (value: string, all: string[]): string[] => [...all, value];

/** How the command gets its agents; tests inject the fake agent. */
export interface ReviewerBenchDeps {
  /** Adapters of this machine, to check the configurations before any turn. */
  adapters(): Record<string, AdapterConfig>;
  driverFor(config: ReviewerConfig): AgentDriver;
}

export function machineReviewerBenchDeps(
  env: NodeJS.ProcessEnv,
): ReviewerBenchDeps {
  let cached:
    | { adapters: Record<string, AdapterConfig>; driver: () => AgentDriver }
    | undefined;
  const machine = () => {
    if (!cached) {
      const config = readConfig(env);
      const { adapters } = resolveAdapters(config.adapters);
      const policy = applyPolicyOverride(
        defaultPermissionPolicy(),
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

interface Flags {
  config: string[];
  case: string[];
  suite?: string;
  repo?: string;
  json?: boolean;
  out?: string;
}

function line(r: ReviewRecord): string {
  const cost =
    r.usage.costUsd === null ? "" : `, $${r.usage.costUsd.toFixed(4)}`;
  return `${r.config} / ${r.case}: ${r.outcome}${r.error ? ` (${r.error})` : ""} in ${(r.durationMs / 1000).toFixed(1)} s${cost}\n`;
}

/** `ofs bench reviewers`: the reviewer catch-rate benchmark. A subcommand of `ofs bench`. */
export function createBenchReviewersCommand(
  deps?: ReviewerBenchDeps,
): CliCommand {
  return {
    register(program, { io, setExitCode, options }) {
      const bench = program.commands.find((c) => c.name() === "bench");
      if (!bench)
        throw new Error("ofs bench reviewers needs the bench command");
      bench
        .command("reviewers")
        .description(
          "Measure how often reviewer models catch planted bugs (and raise false alarms on clean changes)",
        )
        .option(
          "--config <name>",
          "only this reviewer configuration (repeatable)",
          collect,
          [] as string[],
        )
        .option(
          "--case <id>",
          "only this case (repeatable)",
          collect,
          [] as string[],
        )
        .option(
          "--suite <dir>",
          "directory with cases.yaml and configs.yaml (default: the suite shipped with ofs)",
        )
        .option(
          "--repo <dir>",
          "an existing fixture repository (default: build one in a temp directory)",
        )
        .option("--json", "print the report as JSON")
        .option(
          "--out <file.md>",
          "also write the Markdown report to this file",
        )
        .action(async (_own: unknown, command: Command) => {
          // `bench` sees the whole command line first and keeps the flags it also declares.
          const opts = command.optsWithGlobals<Flags>();
          const own = command.opts<Flags>();
          let tempRepo: string | undefined;
          try {
            const suite = loadReviewerSuite(opts.suite ?? defaultSuiteDir());
            const configs = pick(
              suite.configs,
              own.config,
              (c) => c.name,
              "config",
            );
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
            io.stdout(
              opts.json ? `${JSON.stringify(report, null, 2)}\n` : markdown,
            );
            setExitCode(0);
          } catch (error) {
            io.stderr(`${(error as Error).message}\n`);
            setExitCode(1);
          } finally {
            if (tempRepo) rmSync(tempRepo, { recursive: true, force: true });
          }
        });
    },
  };
}

export const benchReviewersCommand: CliCommand = createBenchReviewersCommand();
