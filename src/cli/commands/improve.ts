import type { Command } from "commander";
import { TASK_ID_PATTERN } from "../../exec/ids.js";
import { parseSince, type Pattern } from "../../improve/patterns.js";
import {
  improveReport,
  listProposals,
  type FactoryImproveReport,
  type ReportRequest,
} from "../../improve/read.js";
import type { ProposalRecord, ProposalView } from "../../improve/records.js";
import { selectFactory, type SelectOptions } from "../../registry/registry.js";
import { openReadHome } from "../../runtime/read.js";
import { dismissImprovement, improveFactory } from "../../runtime/human.js";
import { ImproveError } from "../../runtime/improve.js";
import type { CliCommand, CliContext, CliIO } from "../context.js";
import { EXIT, reportError } from "../exit.js";
import { humanTerminal, json, withRuntime } from "../shared.js";

/** What `improveFactory` takes: the factory, the pattern and the signals to count. */
type ImproveRequest = Parameters<typeof improveFactory>[1];

/** What `dismissImprovement` takes: the factory and the reason. */
type DismissRequest = NonNullable<Parameters<typeof dismissImprovement>[2]>;

interface ImproveFlags {
  report?: boolean;
  factory?: string;
  pattern?: string;
  task?: string;
  since?: string;
  includeUnvalidated?: boolean;
  json?: boolean;
}

function patternLine(p: Pattern, open: Record<string, string[]>): string {
  const proposals = open[p.id];
  const note =
    proposals && proposals.length > 0
      ? `  [open proposal ${proposals.join(", ")}]`
      : "";
  return `  ${p.id}  ${p.count} signal${p.count === 1 ? "" : "s"}, ${p.taskCount} task${p.taskCount === 1 ? "" : "s"}  ${p.label}${note}\n`;
}

/** The signals counted, and the ones left out and why. */
function signalsLine(r: FactoryImproveReport): string {
  const left = [
    r.excluded.used > 0
      ? `${r.excluded.used} used by merged or dismissed proposals`
      : undefined,
    r.excluded.beforeSince > 0
      ? `${r.excluded.beforeSince} before ${r.since ?? "--since"}`
      : undefined,
    r.excluded.otherTasks > 0
      ? `${r.excluded.otherTasks} of other tasks`
      : undefined,
  ].filter(Boolean);
  return `signals: ${r.signals} counted${left.length > 0 ? ` (left out: ${left.join(", ")})` : ""}\n`;
}

/** The candidate patterns, each with its tasks and its largest parts. */
function printCandidates(
  io: CliIO,
  r: FactoryImproveReport,
  candidates: readonly Pattern[],
): void {
  io.stdout(`\ncandidates: ${candidates.length === 0 ? "none" : ""}\n`);
  for (const p of candidates) {
    io.stdout(patternLine(p, r.openProposals));
    io.stdout(`      tasks: ${p.taskIds.join(", ")}\n`);
    if (p.rollup)
      io.stdout(
        `      largest: ${p.rollup.top.map((t) => `${t.label.replace(/ \(stage [^)]*\)$/, "")} (${t.count})`).join("; ")}\n`,
      );
  }
}

function printReport(io: CliIO, r: FactoryImproveReport): void {
  io.stdout(`improve report: ${r.factory.name} (${r.factory.id})\n`);
  io.stdout(signalsLine(r));
  if (r.task !== undefined)
    io.stdout(`--task ${r.task}: every pattern of this task is a candidate\n`);
  else
    io.stdout(
      `a pattern is a candidate with at least ${r.settings.minSignals} signals from ${r.settings.minTasks} tasks (x-ofs.improve)\n`,
    );
  const judges =
    r.improveScorers.length > 0
      ? r.improveScorers.join(", ")
      : "none (a scorer takes part with x-improve: true)";
  io.stdout(
    `judges: ${judges}; ${r.includeUnvalidated ? "unvalidated scores included and labelled" : "only validated scores count (--include-unvalidated to include the others, labelled)"}\n`,
  );
  if (r.problem !== undefined) io.stdout(`note: ${r.problem}\n`);
  const candidates = r.patterns.filter((p) => p.candidate);
  const others = r.patterns.filter((p) => !p.candidate);
  printCandidates(io, r, candidates);
  if (others.length > 0) {
    io.stdout(`\nother patterns:\n`);
    for (const p of others) io.stdout(patternLine(p, r.openProposals));
  }
  const next = candidates.find((p) => !(p.id in r.openProposals));
  if (next)
    io.stdout(
      `\npropose a change (a person, in their own terminal; one agent session): ofs improve --pattern ${next.id}${r.task !== undefined ? ` --task ${r.task}` : ""}\n`,
    );
}

/** A refused proposal: why each turn was refused, and the cost. */
function refusedText(r: ProposalRecord): string {
  const out = [
    `proposal ${r.id} was refused after ${r.turns.length} turn${r.turns.length === 1 ? "" : "s"}; nothing was kept`,
  ];
  for (const t of r.turns)
    for (const reason of t.refused ?? [])
      out.push(`  turn ${t.turn}: ${reason.message}`);
  out.push(`  cost: ${r.cost.text}`);
  return out.join("\n") + "\n";
}

/** Where an open proposal's change is: a branch and worktree, or a patch and a copy. */
function proposalWhere(r: ProposalRecord): string[] {
  const out: string[] = [];
  if (r.git) {
    out.push(
      `  branch ${r.git.branch} in ${r.git.repository} (commit ${r.git.commit?.slice(0, 12) ?? "?"})`,
    );
    out.push(`  worktree: ${r.git.worktree}`);
    out.push(
      `  read the diff: git -C ${r.git.repository} diff ${r.git.base.slice(0, 12)}..${r.git.branch}`,
    );
  }
  if (r.patch) {
    out.push(`  the factory is not in git: patch ${r.patch.file}`);
    out.push(`  the proposed factory: ${r.patch.copy}`);
  }
  return out;
}

/** How to compare an open proposal with the current factory on its benchmark, if it can be. */
function benchLines(r: ProposalRecord): string[] {
  if (r.bench.commands.length > 0)
    return [
      "  compare it with the current factory on its benchmark (runs agents and spends allowance; your call):",
      ...r.bench.commands.map((c) => `    ${c}`),
    ];
  return r.bench.note ? [`  benchmark: ${r.bench.note}`] : [];
}

function proposalText(r: ProposalRecord): string {
  if (r.state === "refused") return refusedText(r);
  const out = [
    `proposal ${r.id} is open: ${r.summary.split("\n")[0] ?? ""}`,
    ...proposalWhere(r),
  ];
  out.push("  changes:");
  for (const c of r.changes)
    out.push(`    - ${c.file}: ${c.why} (prevents: ${c.prevents})`);
  out.push(
    `  pattern ${r.pattern.id}: ${r.pattern.count} signals from ${r.pattern.taskIds.length} tasks`,
  );
  out.push(`  cost: ${r.cost.text}`);
  out.push(...benchLines(r));
  out.push(
    r.git
      ? `  merge the branch with git when you want it; or: ofs improve dismiss ${r.id}`
      : `  apply the patch in the factory folder (git apply ${r.patch?.file ?? ""}); then: ofs improve dismiss ${r.id} --reason applied`,
  );
  return out.join("\n") + "\n";
}

function listLine(p: ProposalView): string {
  const where = p.git
    ? `branch ${p.git.branch}`
    : p.patch
      ? `patch ${p.patch.file}`
      : "";
  return `${p.id}  ${p.current.padEnd(9)}  ${p.createdAt}  ${p.pattern.label}${where ? `  (${where})` : ""}\n`;
}

/** The report and `list`: read-only, on the read-only home (no `Runtime`, so nothing is created or migrated). */
async function readOnly(
  context: CliContext,
  factory: string | undefined,
  fn: (
    entry: Awaited<ReturnType<typeof selectFactory>>,
    home: ReturnType<typeof openReadHome>,
    env: NodeJS.ProcessEnv,
  ) => Promise<number>,
): Promise<void> {
  const env = context.options.env ?? process.env;
  const home = openReadHome({ env });
  try {
    const select: SelectOptions = {
      cwd: context.options.cwd ?? process.cwd(),
      env,
    };
    if (factory !== undefined) select.factory = factory;
    const entry = await selectFactory(select);
    context.setExitCode(await fn(entry, home, env));
  } catch (error) {
    context.setExitCode(reportError(context.io, error));
  } finally {
    home.close();
  }
}

/** `ofs improve --report`: reads the signals and patterns, changes nothing. */
async function printImproveReport(
  context: CliContext,
  opts: ImproveFlags,
): Promise<void> {
  await readOnly(context, opts.factory, async (entry, home, env) => {
    const s = since(opts.since);
    const t = task(opts.task);
    const request: ReportRequest = {};
    if (s !== undefined) request.since = s;
    if (t !== undefined) request.task = t;
    if (opts.includeUnvalidated) request.includeUnvalidated = true;
    const report = await improveReport(home, entry, env, request);
    if (opts.json) json(context.io, report);
    else printReport(context.io, report);
    return EXIT.ok;
  });
}

function since(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const t = parseSince(text, Date.now());
  if (t === undefined)
    throw new ImproveError(
      `--since must be an ISO date or time (2026-12-01, 2026-12-01T09:00Z) or a duration (90m, 12h, 7d, 2w), got ${JSON.stringify(text)}`,
    );
  return t;
}

function task(text: string | undefined): string | undefined {
  if (text !== undefined && !TASK_ID_PATTERN.test(text))
    throw new ImproveError(
      `${JSON.stringify(text)} is not a task id (task ids look like t-k3m9qa)`,
    );
  return text;
}

/**
 * `ofs improve [--report] [--factory F] [--pattern <id>] [--task <id>] [--since <time>] [--include-unvalidated] [--json]`,
 * `ofs improve list [--factory F] [--json]`, `ofs improve dismiss <proposal-id> [--reason "..."] [--factory F] [--json]`.
 */
export const improveCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    const improve = program
      .command("improve")
      .description(
        "Find problems that repeat in a factory's event log and propose a change to its files (a person starts it; --report only reads)",
      )
      .option(
        "--report",
        "print the signals, patterns and candidates only (no model, changes nothing)",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option(
        "--pattern <id>",
        "propose for this candidate (default: the first candidate without an open proposal)",
      )
      .option(
        "--task <id>",
        "only this task's signals, each pattern a candidate without the thresholds",
      )
      .option(
        "--since <time>",
        "only signals since this time (ISO date or time, or 90m, 12h, 7d, 2w)",
      )
      .option(
        "--include-unvalidated",
        "count failing scores of unvalidated scorers too (labelled)",
      )
      .option("--json", "print the result as JSON")
      .action(async (opts: ImproveFlags) => {
        if (opts.report) {
          await printImproveReport(context, opts);
          return;
        }
        await withRuntime(context, async (runtime) => {
          const terminal = humanTerminal(
            context,
            runtime,
            "propose a factory change",
          );
          const s = since(opts.since);
          const t = task(opts.task);
          const request: ImproveRequest = {};
          if (opts.factory !== undefined) request.factory = opts.factory;
          if (opts.pattern !== undefined) request.pattern = opts.pattern;
          if (s !== undefined) request.since = s;
          if (t !== undefined) request.task = t;
          if (opts.includeUnvalidated) request.includeUnvalidated = true;
          if (!opts.json)
            request.onProgress = (line: string) => io.stdout(`${line}\n`);
          const outcome = await improveFactory(runtime, request, terminal);
          if (outcome.kind === "none") {
            if (opts.json) json(io, { proposal: null, reason: outcome.reason });
            else
              io.stdout(
                `nothing to propose for ${outcome.report.factory.name}: ${outcome.reason}\n`,
              );
            return EXIT.ok;
          }
          if (opts.json) json(io, { proposal: outcome.record });
          else {
            io.stdout(proposalText(outcome.record));
          }
          return outcome.record.state === "open" ? EXIT.ok : EXIT.failed;
        });
      });

    improve
      .command("list")
      .description(
        "List the factory's proposals with their state (open, merged, dismissed, refused)",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print the proposals as JSON")
      .action(async (_own: unknown, command: Command) => {
        // `improve` sees the whole command line first and keeps the flags it also declares.
        const opts = command.optsWithGlobals<{
          factory?: string;
          json?: boolean;
        }>();
        await readOnly(context, opts.factory, async (entry, _home, env) => {
          const proposals = listProposals(entry, env);
          if (opts.json) json(io, proposals);
          else if (proposals.length === 0)
            io.stdout(`no proposals for ${entry.name}\n`);
          else for (const p of proposals) io.stdout(listLine(p));
          return EXIT.ok;
        });
      });

    improve
      .command("dismiss")
      .description(
        "Dismiss an open proposal: its signals are not counted again (a person runs it)",
      )
      .argument(
        "<proposal-id>",
        "the proposal id, as ofs improve list shows it",
      )
      .option("--reason <text>", "why, for the record")
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print the record as JSON")
      .action(async (id: string, _own: unknown, command: Command) => {
        const opts = command.optsWithGlobals<{
          factory?: string;
          json?: boolean;
          reason?: string;
        }>();
        await withRuntime(context, async (runtime) => {
          const terminal = humanTerminal(
            context,
            runtime,
            "dismiss a factory proposal",
          );
          const request: DismissRequest = {};
          if (opts.factory !== undefined) request.factory = opts.factory;
          if (opts.reason !== undefined) request.reason = opts.reason;
          const record = await dismissImprovement(
            runtime,
            id,
            request,
            terminal,
          );
          if (opts.json) json(io, record);
          else {
            io.stdout(
              `dismissed proposal ${record.id}; its ${record.pattern.eventIds.length} signals are not counted again\n`,
            );
            if (record.git)
              io.stdout(
                `  the branch and worktree are kept; remove them with: git -C ${record.git.repository} worktree remove ${record.git.worktree} && git -C ${record.git.repository} branch -D ${record.git.branch}\n`,
              );
          }
          return EXIT.ok;
        });
      });
  },
};
