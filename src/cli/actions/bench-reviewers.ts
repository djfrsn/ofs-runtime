/** The work of `ofs bench reviewers`; `src/cli/commands/bench-reviewers.ts` declares it. */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
import { loadFileCase, type PreparedCase } from "../../review/bench/case.js";
import { renderReviewerMarkdown } from "../../review/bench/report.js";
import {
  runReviewerBench,
  type ReviewerBenchInput,
  type ReviewRecord,
} from "../../review/bench/run.js";
import type { ReviewRules } from "../../review/judge.js";
import { rulesOfFile } from "../../review/rules.js";
import { DEFAULT_MAX_DIFF_BYTES } from "../../review/settings.js";
import {
  buildSuiteRepo,
  checkSuiteRepo,
  defaultSuiteDir,
  loadReviewerSuite,
  pick,
  type ReviewerConfig,
  type ReviewerSuite,
} from "../../review/bench/suite.js";
import type { CliContext } from "../context.js";

/** How the command gets its agents; tests inject the fake agent. */
export interface ReviewerBenchDeps {
  /** Adapters of this machine, to check the configurations before any turn. */
  adapters(): Record<string, AdapterConfig>;
  driverFor(config: ReviewerConfig): AgentDriver;
}

/**
 * The flags of `ofs bench reviewers`. `ofs bench` has `--configuration` and `--trials` too and takes
 * them wherever they stand; their old names, and `--case`, reach the subcommand alone.
 */
export interface ReviewerBenchFlags {
  configuration: string[];
  case: string[];
  /** Directories of plain-files cases (`src/review/bench/case.ts`). */
  caseDir?: string[];
  /** Where the keys of those cases are: `<keys>/<case>/key.json` (`src/review/bench/key.ts`). */
  keys?: string;
  /** How many times each case is reviewed per configuration. */
  trials?: string;
  /** A file of review rules to judge by, in place of the default ones. */
  rules?: string;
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
    r.usage.costUsd === null
      ? ""
      : `, ${r.usage.costEstimated ? "about " : ""}$${r.usage.costUsd.toFixed(4)}`;
  return `${r.config} / ${r.case}${r.run > 1 ? ` (run ${r.run})` : ""}: ${r.outcome}${r.error ? ` (${r.error})` : ""} in ${(r.durationMs / 1000).toFixed(1)} s${cost}\n`;
}

/** `--trials <n>`: a whole number from 1 to 50; 1 without the flag. */
function trialsOf(value: string | undefined): number {
  if (value === undefined) return 1;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 50)
    throw new Error(
      `--trials must be a whole number from 1 to 50, not ${JSON.stringify(value)}`,
    );
  return n;
}

/**
 * The fixture repository of the suite: the one given, checked, or one built in a temp directory,
 * which `keep` is told of before the build so that a failed build is removed too.
 */
async function fixtureRepo(
  suite: ReviewerSuite,
  given: string | undefined,
  keep: (temp: string) => void,
): Promise<string> {
  if (given !== undefined) {
    await checkSuiteRepo(suite, given);
    return given;
  }
  const temp = mkdtempSync(join(tmpdir(), "ofs-review-fixture-"));
  keep(temp);
  const repoDir = join(temp, "repo");
  await buildSuiteRepo(suite, repoDir);
  return repoDir;
}

/** The plain-files cases with their keys; with `--keys`, `say` is told of a case that has none. */
function fileCasesOf(
  dirs: string[],
  keys: string | undefined,
  rules: ReviewRules | undefined,
  say: (text: string) => void,
): PreparedCase[] {
  if (keys !== undefined && dirs.length === 0)
    throw new Error("--keys needs the cases the keys are for: give --case-dir");
  if (keys !== undefined && !existsSync(keys))
    throw new Error(`--keys ${keys} does not exist`);
  return dirs.map((dir) => {
    const item = loadFileCase(dir, DEFAULT_MAX_DIFF_BYTES, keys, rules);
    if (keys !== undefined && item.key === undefined)
      say(
        `case ${item.id} has no ${join(keys, item.id, "key.json")}: it is replayed and not scored\n`,
      );
    return item;
  });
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
    const named = [...opts.configuration, ...own.configuration];
    const configs = pick(suite.configs, named, (c) => c.name, "config");
    const dirs = own.caseDir ?? [];
    const repeat = trialsOf(opts.trials);
    // With plain-files cases the suite's own run only when `--case` names them.
    const cases =
      dirs.length > 0 && own.case.length === 0
        ? []
        : pick(suite.cases, own.case, (c) => c.id, "case");
    const rules = rulesOfFile(own.rules);
    const fileCases = fileCasesOf(dirs, own.keys, rules, (text) =>
      io.stderr(text),
    );
    const machine =
      deps ?? machineReviewerBenchDeps(options.env ?? process.env);
    const adapters = machine.adapters();
    for (const c of configs) {
      if (!adapters[c.adapter])
        throw new Error(
          `config ${c.name}: unknown adapter ${c.adapter} (known: ${Object.keys(adapters).join(", ")})`,
        );
    }
    const bench: ReviewerBenchInput = {
      suite,
      configs,
      cases,
      fileCases,
      repeat,
      rules,
      driverFor: (c) => machine.driverFor(c),
      onReview: (r) => io.stderr(line(r)),
    };
    // Plain-files cases need no fixture repository.
    if (cases.length > 0)
      bench.repoDir = await fixtureRepo(suite, opts.repo, (temp) => {
        tempRepo = temp;
      });
    const report = await runReviewerBench(bench);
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
