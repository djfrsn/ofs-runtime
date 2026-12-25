/** The work of `ofs improve`; `src/cli/commands/improve.ts` declares the command. */
import type { ChangeKind } from "../../exec/events/improvement.js";
import { TASK_ID_PATTERN } from "../../exec/ids.js";
import type { Store } from "../../exec/store.js";
import type { Pattern } from "../../improve/patterns.js";
import type { ChangeProposal } from "../../improve/change-proposals.js";
import { findProposal } from "../../improve/find.js";
import {
  shownChanges,
  withoutHiddenGrades,
  type ShownChange,
} from "../../improve/hidden-grades.js";
import type { ScorerCost } from "../../measure/scorer-facts.js";
import {
  improveReport,
  listProposals,
  type FactoryImproveReport,
  type ReportRequest,
} from "../../improve/read.js";
import type { ProposalRecord, ProposalView } from "../../improve/records.js";
import { openReadHome } from "../../runtime/read.js";
import {
  locateTask,
  LookupError,
  noTaskNamed,
  taskNamed,
} from "../../runtime/records.js";
import {
  dismissImprovement,
  improveFactory,
  rejectProposal,
} from "../../runtime/human.js";
import { ImproveError } from "../../runtime/improve.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { sinceTime, withReadHome } from "../read-home.js";
import { json, withRuntime } from "../shared.js";
import { continueAfter } from "./answer.js";

/** What `improveFactory` takes: the factory, the pattern and the signals to count. */
type ImproveRequest = Parameters<typeof improveFactory>[1];

/** What `dismissImprovement` takes: the factory and the reason. */
type DismissRequest = NonNullable<Parameters<typeof dismissImprovement>[2]>;

export interface ImproveFlags {
  report?: boolean;
  factory?: string;
  pattern?: string;
  task?: string;
  since?: string;
  json?: boolean;
}

/** The flags of `ofs improve list`, as `optsWithGlobals` hands them over. */
export interface ImproveListFlags {
  factory?: string;
  json?: boolean;
}

/** The flags of `ofs improve dismiss`. */
export interface ImproveDismissFlags {
  factory?: string;
  json?: boolean;
  reason?: string;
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
      ? `${r.excluded.used} used by proposals that were answered`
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

/** What the judge's calls cost together; a cost nobody reported is said so. */
const costText = ({ usd, estimatedUsd }: ScorerCost): string =>
  usd !== null
    ? `$${usd.toFixed(4)}`
    : estimatedUsd !== null
      ? `~$${estimatedUsd.toFixed(4)} estimated`
      : "not reported";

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
    `judges: ${judges}; only the failing scores of a validated scorer count\n`,
  );
  for (const { slug, reason, graded, labelled, needs, cost } of r.hiddenJudges)
    io.stdout(
      `  ${slug} is not validated: ${reason} (${graded} graded, cost ${costText(cost)}, ${labelled} of ${needs} labels done)\n`,
    );
  for (const problem of [r.problem, r.pluginProblem])
    if (problem !== undefined) io.stdout(`note: ${problem}\n`);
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
      `\npropose a change (a person, in their own terminal; starts a task): ofs improve --pattern ${next.id}${r.task !== undefined ? ` --task ${r.task}` : ""}\n`,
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
    out.push(`  read the diff: ofs improve diff ${r.id}`);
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

/** A proposal of the older kind, whose change is on a branch or in a patch. */
function proposalText(r: ProposalView): string {
  if (r.state === "refused") return refusedText(r);
  const out = [
    `proposal ${r.id} is ${r.current}: ${r.summary.split("\n")[0] ?? ""}`,
    ...proposalWhere(r),
  ];
  out.push("  changes:");
  for (const c of r.changes)
    out.push(`    - ${c.file}: ${c.why} (prevents: ${c.prevents})`);
  out.push(
    `  pattern ${r.pattern.id}: ${r.pattern.count} signals from ${r.pattern.taskIds.length} tasks`,
  );
  out.push(`  cost: ${r.cost.text}`);
  if (r.dismissed?.reason !== undefined)
    out.push(`  dismissed: ${r.dismissed.reason}`);
  if (r.current !== "open") return out.join("\n") + "\n";
  out.push(...benchLines(r));
  out.push(
    r.git
      ? `  merge the branch with git when you want it; or: ofs improve dismiss ${r.id}`
      : `  apply the patch in the factory folder (git apply ${r.patch?.file ?? ""}); then: ofs improve dismiss ${r.id} --reason applied`,
  );
  return out.join("\n") + "\n";
}

/** The one line of a proposal in the list: an older record, or a task. */
function listLine(p: ProposalView | ChangeProposal): string {
  if ("current" in p) {
    const where = p.git
      ? `branch ${p.git.branch}`
      : p.patch
        ? `patch ${p.patch.file}`
        : "";
    return `${p.id}  ${p.current.padEnd(9)}  ${p.createdAt}  ${p.pattern.label}${where ? `  (${where})` : ""}\n`;
  }
  const title = p.versions.at(-1)?.title;
  const about = title === undefined || title === "" ? p.asked.problem : title;
  const change = p.change === undefined ? "" : `  (task ${p.change.task.id})`;
  return `${p.id}  ${p.state.padEnd(9)}  ${p.createdAt}  ${about}${change}\n`;
}

const KIND_TEXT = {
  factory: "a change to the factory",
  code: "a change to the code",
  machine: "something to do on this machine",
  nothing: "nothing in common",
} satisfies Record<ChangeKind, string>;

const indented = (text: string): string =>
  text
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");

/** What was proposed last, and what of it was approved. */
function versionText(p: ChangeProposal): string[] {
  const last = p.versions.at(-1);
  if (last === undefined) return [];
  const out = [
    `  ${last.title === "" ? KIND_TEXT[last.kind] : `${last.title} (${KIND_TEXT[last.kind]})`}`,
    "  what was found:",
    indented(last.finding),
  ];
  if (last.request !== undefined)
    out.push(
      `  ${last.kind === "machine" ? "what to do" : "the request"}:`,
      indented(last.request),
    );
  if (p.approved?.changed)
    out.push("  the request as approved:", indented(p.approved.request));
  return out;
}

/** A proposal that is a task, with its answers and the task its approval started. */
function changeText(p: ShownChange): string {
  const hidden =
    p.hiddenSignals === 0
      ? ""
      : `, ${p.hiddenSignals} hidden: grades of a scorer that is not validated`;
  const out = [
    `proposal ${p.id}: ${p.state}, asked ${p.createdAt}`,
    `  problem: ${p.asked.problem}, ${p.asked.evidence.length + p.hiddenSignals} signals${hidden}`,
    ...versionText(p),
  ];
  for (const { at, choice = "", text } of p.answers)
    out.push(`  ${at} ${choice}${text === undefined ? "" : `: ${text}`}`);
  if (p.change !== undefined)
    out.push(
      `  task that makes the change: ${p.change.task.id} (${p.change.task.status})`,
    );
  if (p.gateId !== undefined)
    out.push(
      "  answer it:",
      `    ofs answer ${p.gateId} approve [--request <file>]`,
      `    ofs answer ${p.gateId} send-back --text "<your note>"`,
      `    ofs answer ${p.gateId} reject --text "<your reason>"`,
    );
  else if (p.state === "waiting")
    out.push(`  its task waits for you at another gate: ofs show ${p.id}`);
  return out.join("\n") + "\n";
}

/** `ofs improve --report`: reads the signals and patterns, changes nothing. */
async function printImproveReport(
  context: CliContext,
  opts: ImproveFlags,
): Promise<void> {
  await withReadHome(context, opts.factory, async (entry, home, env) => {
    const s = sinceTime(opts.since);
    const t = task(
      () => home.storeOrNone(entry),
      `${entry.name} (${entry.id})`,
      opts.task,
    );
    const request: ReportRequest = {};
    if (s !== undefined) request.since = s;
    if (t !== undefined) request.task = t;
    const report = await improveReport(home, entry, env, request);
    if (opts.json) json(context.io, report);
    else printReport(context.io, report);
    return EXIT.ok;
  });
}

/**
 * The task `--task` names, as the signals of the report are filtered by: a task id, or a ticket
 * key only one task of this factory carries (decision 403). `store` is asked **only** for a
 * key, and a factory registered and never run has none: a report of it by task id stays the empty
 * report it has always been, and a key of it names no task — a usage error, not a missing store.
 */
function task(
  store: () => Store | undefined,
  where: string,
  text: string | undefined,
): string | undefined {
  if (text === undefined) return undefined;
  if (TASK_ID_PATTERN.test(text)) return text;
  const open = store();
  if (open === undefined) throw noTaskNamed(text, where);
  return taskNamed(open, text, where).id;
}

/** `ofs improve`: the report, or the task a person starts to have a change proposed. */
export async function improveAction(
  context: CliContext,
  opts: ImproveFlags,
): Promise<void> {
  const { io } = context;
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
    const s = sinceTime(opts.since);
    // A proposal chooses its factory inside `runImprove`, which resolves a ticket key there.
    const t = opts.task;
    const request: ImproveRequest = {};
    if (opts.factory !== undefined) request.factory = opts.factory;
    if (opts.pattern !== undefined) request.pattern = opts.pattern;
    if (s !== undefined) request.since = s;
    if (t !== undefined) request.task = t;
    if (!opts.json)
      request.onProgress = (line: string) => io.stdout(`${line}\n`);
    const outcome = await improveFactory(runtime, request, terminal);
    if (outcome.kind === "none") {
      if (opts.json) json(io, { task: null, reason: outcome.reason });
      else
        io.stdout(
          `nothing to propose for ${outcome.report.factory.name}: ${outcome.reason}\n`,
        );
      return EXIT.ok;
    }
    const { task: started, runnerAlive } = outcome;
    if (opts.json) json(io, { task: started, runnerAlive });
    else
      io.stdout(
        `started task ${started.id}, which proposes one change for ${outcome.pattern.id} and waits for your answer (ofs improve show ${started.id})\n${runnerAlive ? "the runner picks it up" : `no runner is on: ofs resume ${started.id} runs it here`}\n`,
      );
    return EXIT.ok;
  });
}

/** `ofs improve list`: the factory's proposals with their state. */
export function improveListAction(
  context: CliContext,
  opts: ImproveListFlags,
): Promise<void> {
  const { io } = context;
  return withReadHome(context, opts.factory, async (entry, home, env) => {
    const store = home.storeOrNone(entry);
    const proposals = [
      ...listProposals(entry, env).map((p) =>
        withoutHiddenGrades(p, store, entry, env),
      ),
      ...shownChanges(store, entry, env),
    ].toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (opts.json) json(io, proposals);
    else if (proposals.length === 0)
      io.stdout(`no proposals for ${entry.name}\n`);
    else for (const p of proposals) io.stdout(listLine(p));
    return EXIT.ok;
  });
}

/**
 * The one registered factory that has the proposal, so `dismiss` works from any folder; undefined
 * when none or two have it, and the factory of the current folder is asked as before.
 */
function factoryOf(id: string, env: NodeJS.ProcessEnv): string | undefined {
  const home = openReadHome({ env });
  try {
    return TASK_ID_PATTERN.test(id)
      ? locateTask(home, id).entry.id
      : findProposal(id, env).entry.id;
  } catch (error) {
    if (error instanceof ImproveError || error instanceof LookupError)
      return undefined;
    throw error;
  } finally {
    home.close();
  }
}

/** `ofs improve show <proposal-id>`: one proposal of either kind. */
export function improveShowAction(
  context: CliContext,
  id: string,
  opts: ImproveListFlags,
): Promise<void> {
  const { io } = context;
  const factory =
    opts.factory ?? factoryOf(id, context.options.env ?? process.env);
  return withReadHome(context, factory, async (entry, home, env) => {
    const store = home.storeOrNone(entry);
    if (TASK_ID_PATTERN.test(id)) {
      const change = shownChanges(store, entry, env).find((p) => p.id === id);
      if (change === undefined)
        throw new ImproveError(
          `task ${id} is no proposal of ${entry.name} (see: ofs improve list)`,
        );
      if (opts.json) json(io, change);
      else io.stdout(changeText(change));
      return EXIT.ok;
    }
    const { proposal } = findProposal(id, env, opts.factory);
    if (opts.json) json(io, withoutHiddenGrades(proposal, store, entry, env));
    else io.stdout(proposalText(proposal));
    return EXIT.ok;
  });
}

/** `ofs improve dismiss <proposal-id>`: a person stops counting a proposal's signals. */
export function improveDismissAction(
  context: CliContext,
  id: string,
  opts: ImproveDismissFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const terminal = humanTerminal(
      context,
      runtime,
      "dismiss a factory proposal",
    );
    if (TASK_ID_PATTERN.test(id)) {
      const gate = rejectProposal(runtime, id, opts.reason, terminal);
      if (opts.json) json(io, { gate });
      else
        io.stdout(
          `rejected proposal ${id}; its signals are not counted again, and the next proposal on them is given your reason\n`,
        );
      return continueAfter(
        runtime,
        io,
        { id: gate.taskId, ticket: gate.ticket },
        { run: opts.json !== true, json: opts.json === true },
      );
    }
    const request: DismissRequest = {};
    const factory = opts.factory ?? factoryOf(id, runtime.env);
    if (factory !== undefined) request.factory = factory;
    if (opts.reason !== undefined) request.reason = opts.reason;
    const record = await dismissImprovement(runtime, id, request, terminal);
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
}
