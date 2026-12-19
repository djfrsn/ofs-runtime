/**
 * The improve loop of one factory (docs/improve.md):
 *
 *   GET /api/improve?factory=<id>                 the report (signals, patterns, candidates) and
 *                                                 the factory's proposals
 *   GET /api/improve/proposal/<id>?factory=<id>    one proposal in full
 *
 * Both read through `src/improve/read.ts` (`improveReport`, `listProposals`), which reads the
 * event log through the read-only home, the factory's files (parsed, not resolved) and the
 * proposal records, and writes nothing. Nothing here starts a proposal or dismisses one: the page
 * shows the exact command for a person to run in their own terminal.
 *
 * A record is read as it is found: a half-written or foreign one must not break the route, so
 * every field of it is read defensively and shown as text.
 */
import {
  improveReport,
  listProposals,
  type FactoryImproveReport,
} from "../../../improve/read.js";
import type { Pattern } from "../../../improve/patterns.js";
import { PROPOSAL_ID, type ProposalView } from "../../../improve/records.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type {
  ImproveChangeView,
  ImproveEventRefView,
  ImproveProposalResponse,
  ImproveProposalRowView,
  ImprovePatternView,
  ImproveResponse,
  ImproveWhereView,
} from "../../web/api-types.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";

/** Quotes a word for a POSIX shell when it needs it, so a copied command is the command. */
function quote(s: string): string {
  return /^[A-Za-z0-9_./:@=+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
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
  // Only a candidate nobody has an open proposal on is worth a session: the same rule the CLI uses.
  if (p.candidate && open.length === 0)
    view.proposeCommand = `ofs improve --pattern ${p.id} --factory ${quote(factoryName)}`;
  return view;
}

function whereOf(record: ProposalView): ImproveWhereView {
  const g = record.git;
  if (record.mode === "git" && g && typeof g.branch === "string") {
    return {
      kind: "branch",
      repository: text(g.repository),
      branch: g.branch,
      base: text(g.base),
      ...(typeof g.commit === "string" ? { commit: g.commit } : {}),
    };
  }
  if (record.patch && typeof record.patch.file === "string")
    return { kind: "patch", file: record.patch.file };
  return { kind: "none" };
}

function rowOf(record: ProposalView): ImproveProposalRowView {
  return {
    id: text(record.id),
    state: record.current,
    pattern: {
      id: text(record.pattern?.id),
      label: text(record.pattern?.label),
    },
    createdAt: text(record.createdAt),
    where: whereOf(record),
    cost: text(record.cost?.text) || "not reported",
    summary: firstLine(text(record.summary)),
  };
}

/** The sentence that says when a pattern is a candidate, in the report's own words. */
function candidateRule(report: FactoryImproveReport): string {
  if (report.task !== undefined)
    return `Only the signals of task ${report.task}: every pattern of one task is a candidate, without the thresholds.`;
  const { minSignals, minTasks } = report.settings;
  return `A pattern is a candidate with at least ${minSignals} signal${minSignals === 1 ? "" : "s"} from ${minTasks} different task${minTasks === 1 ? "" : "s"} (x-ofs.improve).`;
}

export async function improve(
  ctx: UiContext,
  url: URL,
): Promise<ImproveResponse> {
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
  const report = await improveReport(ctx.home, entry, ctx.home.env);
  const response: ImproveResponse = {
    now: ctx.nowIso(),
    factories,
    factory: { id: entry.id, name: entry.name },
    settings: report.settings,
    candidateRule: candidateRule(report),
    signals: report.signals,
    excluded: report.excluded,
    patterns: report.patterns.map((p) => patternView(p, report, entry.name)),
    proposals: listProposals(entry, ctx.home.env).map(rowOf).reverse(),
  };
  if (report.problem !== undefined) response.problem = report.problem;
  // A factory with no store *yet* is simply one nothing has run in; the empty report says that in
  // the right words. A store that cannot be read at all is a different thing, and says why.
  const problem = ctx.home
    .problems()
    .find(({ entry: e }) => e.id === entry.id)?.problem;
  if (problem !== undefined && problem.kind !== "missing")
    response.unreadable = { kind: problem.kind, message: problem.message };
  return response;
}

export function improveProposal(
  ctx: UiContext,
  url: URL,
  id: string,
): ImproveProposalResponse {
  const entry = pick(ctx, url);
  if (!entry) throw new HttpError(404, "no factory is registered");
  if (!PROPOSAL_ID.test(id)) throw new HttpError(404, "not a proposal id");
  const record = listProposals(entry, ctx.home.env).find((p) => p.id === id);
  if (!record) throw new HttpError(404, "no such proposal");
  const row = rowOf(record);
  const changes: ImproveChangeView[] = (
    Array.isArray(record.changes) ? record.changes : []
  ).map((c) => ({
    file: text(c?.file),
    why: text(c?.why),
    prevents: text(c?.prevents),
  }));
  const taskOf = new Map<string, string>();
  for (const s of Array.isArray(record.pattern?.signals)
    ? record.pattern.signals
    : []) {
    if (typeof s?.eventId === "string") taskOf.set(s.eventId, text(s.taskId));
  }
  const events: ImproveEventRefView[] = (
    Array.isArray(record.pattern?.eventIds) ? record.pattern.eventIds : []
  )
    .filter((e): e is string => typeof e === "string")
    .map((eventId) => ({ eventId, taskId: taskOf.get(eventId) ?? "" }));
  const refusals = (Array.isArray(record.turns) ? record.turns : []).flatMap(
    (t) =>
      (Array.isArray(t?.refused) ? t.refused : []).map((r) => ({
        turn: typeof t.turn === "number" ? t.turn : 0,
        rule: text(r?.rule),
        message: text(r?.message),
      })),
  );
  const response: ImproveProposalResponse = {
    now: ctx.nowIso(),
    factory: { id: entry.id, name: entry.name },
    proposal: row,
    summary: text(record.summary),
    by: text(record.by),
    channel: text(record.channel),
    interactive: record.interactive === true,
    session: {
      worker: text(record.session?.worker),
      adapter: text(record.session?.adapter),
      model: text(record.session?.model),
      maxTurns:
        typeof record.session?.maxTurns === "number"
          ? record.session.maxTurns
          : 0,
    },
    changes,
    files: (Array.isArray(record.files) ? record.files : []).filter(
      (f): f is string => typeof f === "string",
    ),
    events,
    bench: {
      commands: (Array.isArray(record.bench?.commands)
        ? record.bench.commands
        : []
      ).filter((c): c is string => typeof c === "string"),
      ...(typeof record.bench?.note === "string"
        ? { note: record.bench.note }
        : {}),
    },
    refusals,
  };
  // The diff as the record holds it; no version of the runtime writes one yet, so the page gets
  // the command to read it instead. The server never runs git for a diff.
  // A refused proposal kept no commit: its branch and worktree are gone, so there is no diff to
  // read and no command that would read one.
  const diff = (record as { diff?: unknown }).diff;
  if (typeof diff === "string" && diff !== "") response.diff = diff;
  else if (row.where.kind === "branch" && row.where.commit !== undefined) {
    response.diffCommand = `git diff ${row.where.base}...${row.where.branch}`;
    response.diffIn = row.where.repository;
  } else if (row.where.kind === "patch") {
    response.diffCommand = `cat ${quote(row.where.file)}`;
  }
  if (row.state === "open")
    response.dismissCommand = `ofs improve dismiss ${row.id} --factory ${quote(entry.name)}`;
  if (record.dismissed) {
    response.dismissed = {
      at: text(record.dismissed.at),
      by: text(record.dismissed.by),
      ...(typeof record.dismissed.reason === "string"
        ? { reason: record.dismissed.reason }
        : {}),
    };
  }
  return response;
}

export const routes: Route[] = [
  { pattern: /^\/api\/improve$/, handle: ({ ctx, url }) => improve(ctx, url) },
  {
    pattern: /^\/api\/improve\/proposal\/(?<id>[^/]+)$/,
    handle: ({ ctx, url, params }) =>
      improveProposal(ctx, url, params["id"] ?? ""),
  },
];
