/**
 * The improve loop of one factory (docs/improve.md):
 *
 *   GET /api/improve?factory=<id>                 the report (signals, patterns, candidates) and
 *                                                 the factory's proposals
 *   GET /api/improve/change/<task>?factory=<id>    one proposal that is a task (`improve-change.ts`)
 *   GET /api/improve/proposal/<id>?factory=<id>    one older proposal, a record, in full
 *   GET /api/improve/proposal/<id>/detail?factory=<id>   its change as lines, its signals and
 *                                                 its comparison (`improve-detail.ts`)
 *
 * They read through `src/improve/read.ts` (`improveReport`, `listProposals`, `listChanges`), which
 * reads the event log through the read-only home, the factory's files (parsed, not resolved) and the
 * proposal records, and writes nothing. Nothing here starts a proposal or answers one.
 *
 * A record is read as it is found: a half-written or foreign one must not break the route, so
 * every field of it is read defensively and shown as text.
 */
import { basename, isAbsolute, relative, sep } from "node:path";
import { ofsHome } from "../../../exec/home.js";
import { benchCommands } from "../../../improve/bench-commands.js";
import {
  improveReport,
  listChanges,
  listProposals,
  proposalFolder,
  type FactoryImproveReport,
} from "../../../improve/read.js";
import type { Pattern } from "../../../improve/patterns.js";
import { PROPOSAL_ID, type ProposalView } from "../../../improve/records.js";
import { scrubPaths } from "../../../model/commands.js";
import { withoutHiddenGrades } from "../../../improve/hidden-grades.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type {
  ImproveEventRefView,
  ImproveProposalResponse,
  ImproveProposalRowView,
  ImprovePatternView,
  ImproveResponse,
  ImproveWhereView,
} from "../api-types.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import {
  readProposalRecord,
  type ProposalRecordFields,
} from "../proposal-record.js";
import type { Route } from "../routes.js";
import { changeRow, improveChange } from "./improve-change.js";
import { improveDetail } from "./improve-detail.js";

/** Quotes a word for a POSIX shell when it needs it, so a copied command is the command. */
function quote(s: string): string {
  return /^[A-Za-z0-9_./:@=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

const firstLine = (s: string): string => {
  const line = s.trim().split("\n")[0] ?? "";
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
};

/** The factory the view asks for, or the first registered one (as the map does). */
function pick(ctx: UiContext, url: URL): RegisteredFactory | undefined {
  const id = url.searchParams.get("factory");
  const registered = ctx.home.registered();
  if (id === null || id === "") return registered[0];
  const found = registered.find((e) => e.id === id);
  if (!found) throw new HttpError(404, "no such factory");
  return found;
}

function patternView(
  p: Pattern,
  report: FactoryImproveReport,
  factoryName: string,
): ImprovePatternView {
  const open = report.openProposals[p.id] ?? [];
  const view: ImprovePatternView = {
    id: p.id,
    label: p.label,
    kind: p.key.kind,
    signals: p.count,
    tasks: p.taskCount,
    taskIds: p.taskIds,
    candidate: p.candidate,
    openProposals: open,
    firstAt: p.firstAt,
    lastAt: p.lastAt,
  };
  if (p.key.stage !== undefined) view.stage = p.key.stage;
  if (p.key.worker !== undefined) view.worker = p.key.worker;
  if (p.why !== undefined) view.why = p.why;
  if (p.rollup)
    view.rollup = {
      members: p.rollup.members.length,
      top: p.rollup.top.map((t) => ({
        id: t.id,
        label: t.label,
        count: t.count,
      })),
    };
  // Only a candidate nobody has an open proposal on is worth a task: the same rule the CLI uses.
  if (p.candidate && open.length === 0)
    view.proposeCommand = `ofs improve --pattern ${p.id} --factory ${quote(factoryName)}`;
  return view;
}

/**
 * The last part of a path, whichever machine wrote it: the answers of this server name no folder of
 * the machine it runs on (docs/ui.md, "Security model"), and a record holds whole paths.
 */
const lastPart = (path: string): string =>
  path.split(/[\\/]/).findLast((part) => part !== "") ?? "";

/** A path as it is from a folder, with `/` between its parts; nothing when it is not inside it. */
export function inside(folder: string, path: string): string | undefined {
  const from = relative(folder, path);
  if (from === "" || from.startsWith("..") || isAbsolute(from))
    return undefined;
  return from.split(sep).join("/");
}

function whereOf(fields: ProposalRecordFields): ImproveWhereView {
  const { git, patch } = fields;
  if (fields.mode === "git" && git.branch !== undefined) {
    const where: ImproveWhereView = {
      kind: "branch",
      repository: lastPart(git.repository),
      branch: git.branch,
      base: git.base,
    };
    if (git.commit !== undefined) where.commit = git.commit;
    return where;
  }
  if (patch.file !== undefined)
    return { kind: "patch", file: lastPart(patch.file) };
  return { kind: "none" };
}

/** How much stands behind a proposal, as its record holds it; nothing where it names no event. */
function evidenceOf(
  fields: ProposalRecordFields,
): ImproveProposalRowView["evidence"] {
  const { eventIds, signals } = fields.pattern;
  if (eventIds.length === 0) return undefined;
  const tasks = new Set(
    signals.map(({ taskId }) => taskId).filter((id) => id !== ""),
  );
  return { signals: eventIds.length, tasks: tasks.size };
}

function rowOf(record: ProposalView): ImproveProposalRowView {
  const fields = readProposalRecord(record);
  const evidence = evidenceOf(fields);
  return {
    ...(evidence !== undefined && { evidence }),
    id: fields.id,
    state: record.current,
    pattern: { id: fields.pattern.id, label: fields.pattern.label },
    createdAt: fields.createdAt,
    where: whereOf(fields),
    cost: fields.cost.text || "not reported",
    summary: firstLine(fields.summary),
  };
}

/** The sentence that says when a pattern is a candidate, in the report's own words. */
function candidateRule(report: FactoryImproveReport): string {
  if (report.task !== undefined)
    return `Only the signals of task ${report.task}: every pattern of one task is a candidate, without the thresholds.`;
  const { minSignals, minTasks } = report.settings;
  return `A pattern is a candidate with at least ${minSignals} signal${minSignals === 1 ? "" : "s"} from ${minTasks} different task${minTasks === 1 ? "" : "s"} (x-ofs.improve).`;
}

/** The report as the page needs it: it shows patterns and counts, so no excerpt is made of the log. */
export const countedReport = (
  home: UiContext["home"],
  entry: RegisteredFactory,
): Promise<FactoryImproveReport> =>
  improveReport(home, entry, home.env, { excerpts: false });

async function improve(ctx: UiContext, url: URL): Promise<ImproveResponse> {
  const entry = pick(ctx, url);
  const factories = ctx.home
    .registered()
    .map((e) => ({ id: e.id, name: e.name }));
  if (!entry) {
    return {
      now: ctx.nowIso(),
      factories,
      factory: { id: "", name: "" },
      settings: { minSignals: 3, minTasks: 2 },
      candidateRule:
        "A pattern is a candidate with at least 3 signals from 2 different tasks (x-ofs.improve).",
      signals: 0,
      excluded: { used: 0, beforeSince: 0, otherTasks: 0 },
      patterns: [],
      proposals: [],
    };
  }
  const report = await countedReport(ctx.home, entry);
  const response: ImproveResponse = {
    now: ctx.nowIso(),
    factories,
    factory: { id: entry.id, name: entry.name },
    settings: report.settings,
    candidateRule: candidateRule(report),
    signals: report.signals,
    excluded: report.excluded,
    patterns: report.patterns.map((p) => patternView(p, report, entry.name)),
    hiddenJudges: report.hiddenJudges,
    proposals: [
      ...listProposals(entry, ctx.home.env).map(rowOf),
      ...listChanges(ctx.home, entry).map((p) => changeRow(ctx, entry, p)),
    ].toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
  if (report.problem !== undefined) response.problem = report.problem;
  // An error of the file system names the file.
  if (report.pluginProblem !== undefined)
    response.pluginProblem = scrubPaths(report.pluginProblem);
  // A factory with no store *yet* is simply one nothing has run in; the empty report says that in
  // the right words. A store that cannot be read at all is a different thing, and says why.
  const problem = ctx.home
    .problems()
    .find(({ entry: e }) => e.id === entry.id)?.problem;
  if (problem !== undefined && problem.kind !== "missing")
    response.unreadable = { kind: problem.kind, message: problem.message };
  return response;
}

/** The events behind the proposal's pattern, each with the task it happened in when the record says. */
function eventsOf(fields: ProposalRecordFields): ImproveEventRefView[] {
  const taskOf = new Map<string, string>();
  for (const signal of fields.pattern.signals)
    if (signal.eventId !== undefined) taskOf.set(signal.eventId, signal.taskId);
  return fields.pattern.eventIds.map((eventId) => ({
    eventId,
    taskId: taskOf.get(eventId) ?? "",
  }));
}

/** Where to read the proposal's change: the diff the record holds, or the command that prints it. */
function setDiff(
  response: ImproveProposalResponse,
  fields: ProposalRecordFields,
  row: ImproveProposalRowView,
): void {
  // The diff as the record holds it; no version of the runtime writes one yet, so the page gets
  // the command that prints it, from any folder. The server never runs git for a diff.
  // A refused proposal kept no commit: its branch and worktree are gone, so there is no diff to
  // read and no command that would read one.
  const { where } = row;
  if (fields.diff !== undefined && fields.diff !== "")
    response.diff = fields.diff;
  else if (
    (where.kind === "branch" && where.commit !== undefined) ||
    where.kind === "patch"
  )
    response.diffCommand = `ofs improve diff ${row.id}`;
}

/**
 * The command that compares the factory as it is with the proposed one (`ofs improve compare`,
 * which finds both from the proposal's record), or the record's note that there is nothing to
 * compare. A record of an older version holds `ofs bench` commands with whole paths: they are
 * never sent, the one command is made again from the record's suites.
 */
function benchOf(
  fields: ProposalRecordFields,
  id: string,
): ImproveProposalResponse["bench"] {
  const { suites, commands, note } = fields.bench;
  const bench: ImproveProposalResponse["bench"] = { commands: [] };
  if (note !== undefined) bench.note = note;
  const proposed = fields.git.proposedFactory ?? fields.patch.copy;
  if (commands.length === 0 || suites.length === 0 || proposed === undefined)
    return bench;
  bench.commands = benchCommands(id, suites).commands;
  return bench;
}

/** The proposal an address names, with its factory; 404 for one that is not there. */
function proposalAt(ctx: UiContext, url: URL, id: string) {
  const entry = factoryAt(ctx, url);
  if (!PROPOSAL_ID.test(id)) throw new HttpError(404, "not a proposal id");
  const record = listProposals(entry, ctx.home.env).find((p) => p.id === id);
  if (!record) throw new HttpError(404, "no such proposal");
  // `shown` is without the grades of a scorer that is not validated now.
  const store = ctx.home.tryStore(entry);
  const shown = withoutHiddenGrades(record, store, entry, ctx.home.env);
  return { entry, record, shown };
}

function improveProposal(
  ctx: UiContext,
  url: URL,
  id: string,
): ImproveProposalResponse {
  const { entry, record, shown } = proposalAt(ctx, url, id);
  const row = rowOf(record);
  const fields = readProposalRecord(record);
  const folder = proposalFolder(entry, ctx.home.env, id);
  const bench = benchOf(fields, id);
  const response: ImproveProposalResponse = {
    now: ctx.nowIso(),
    factory: { id: entry.id, name: entry.name },
    proposal: row,
    summary: fields.summary,
    by: fields.by,
    channel: fields.channel,
    interactive: fields.interactive,
    session: fields.session,
    changes: fields.changes,
    files: fields.files,
    events: eventsOf(readProposalRecord(shown)),
    bench,
    recordFolder: inside(ofsHome(ctx.home.env), folder) ?? basename(folder),
    refusals: fields.turns.flatMap((t) =>
      t.refused.map((r) => ({
        turn: t.turn,
        rule: r.rule,
        message: r.message,
      })),
    ),
  };
  setDiff(response, fields, row);
  if (row.state === "open")
    response.dismissCommand = `ofs improve dismiss ${row.id} --factory ${quote(entry.name)}`;
  if (fields.dismissed !== undefined) {
    const dismissed: NonNullable<ImproveProposalResponse["dismissed"]> = {
      at: fields.dismissed.at,
      by: fields.dismissed.by,
    };
    if (fields.dismissed.reason !== undefined)
      dismissed.reason = fields.dismissed.reason;
    response.dismissed = dismissed;
  }
  return response;
}

/** The factory an address asks for; 404 when none is registered. */
function factoryAt(ctx: UiContext, url: URL): RegisteredFactory {
  const entry = pick(ctx, url);
  if (!entry) throw new HttpError(404, "no factory is registered");
  return entry;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/improve\/change\/(?<id>[^/]+)$/,
    handle: ({ ctx, url, params }) =>
      improveChange(ctx, factoryAt(ctx, url), params["id"] ?? ""),
  },
  { pattern: /^\/api\/improve$/, handle: ({ ctx, url }) => improve(ctx, url) },
  {
    pattern: /^\/api\/improve\/proposal\/(?<id>[^/]+)$/,
    handle: ({ ctx, url, params }) =>
      improveProposal(ctx, url, params["id"] ?? ""),
  },
  {
    pattern: /^\/api\/improve\/proposal\/(?<id>[^/]+)\/detail$/,
    handle: ({ ctx, url, params }) => {
      const { entry, record, shown } = proposalAt(ctx, url, params["id"] ?? "");
      return improveDetail(ctx, entry, record, shown);
    },
  },
];
