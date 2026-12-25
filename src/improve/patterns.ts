/**
 * Patterns: signals grouped by what they are about (kind, stage, worker and detail), and which of
 * them are candidates for a proposal. Pure functions; see docs/improve.md, "The report".
 */
import { createHash } from "node:crypto";
import type { ImproveSettings } from "./settings.js";
import {
  scrubPaths,
  type LogSignalKind,
  type Signal,
  type SignalKind,
} from "./signals.js";

export interface PatternKey {
  kind: SignalKind;
  stage?: string;
  worker?: string;
  detail?: string;
  /** Failing scores of a scorer that is not validated (only with `--include-unvalidated`). */
  unvalidated?: boolean;
  /** Set for the patterns of `--task`: the signals of that one task. */
  task?: string;
  /** A roll-up: every pattern of this kind in this stage together. */
  rollup?: boolean;
}

export interface RollupInfo {
  /** The ids of the patterns it holds. */
  members: string[];
  /** The largest members with their counts (at most 5). */
  top: Array<{ id: string; label: string; count: number }>;
}

export interface Pattern {
  /** `p-` and 8 hex characters of the sha256 of the key: stable for the same key, and opaque. */
  id: string;
  key: PatternKey;
  /** The key in words, for the person (may hold log text: never written to a repository). */
  label: string;
  /** Signals in the pattern. */
  count: number;
  /** Different tasks among the signals. */
  taskCount: number;
  taskIds: string[];
  eventIds: string[];
  signals: Signal[];
  firstAt: string;
  lastAt: string;
  candidate: boolean;
  /** Why it is a candidate: it reaches the thresholds, or `--task` named its task, or it is a roll-up that reaches them. */
  why?: "threshold" | "task" | "rollup";
  /** Set on a roll-up. */
  rollup?: RollupInfo;
}

export interface ReportOptions {
  settings: Pick<ImproveSettings, "minSignals" | "minTasks">;
  /** Only signals at or after this time (ms). */
  since?: number;
  /** Only the signals of this task, each pattern a candidate without the thresholds. */
  task?: string;
  /** Event ids already used by a proposal a person merged or dismissed: not counted again. */
  used?: ReadonlySet<string>;
}

export interface ImproveReport {
  settings: { minSignals: number; minTasks: number };
  since?: string;
  task?: string;
  /** Signals counted (after the filters). */
  signals: number;
  /** Signals left out: used by a merged or dismissed proposal, before `since`, of another task. */
  excluded: { used: number; beforeSince: number; otherTasks: number };
  /** Candidates first, then by count, tasks and id. */
  patterns: Pattern[];
}

/** Canonical JSON of a key: fixed field order, absent fields left out. */
function canonicalKey(key: PatternKey): string {
  // The listed fields in this order; a field that is absent (undefined) is left out.
  return JSON.stringify(key, [
    "kind",
    "stage",
    "worker",
    "detail",
    "unvalidated",
    "task",
    "rollup",
  ]);
}

export function patternId(key: PatternKey): string {
  return `p-${createHash("sha256").update(canonicalKey(key)).digest("hex").slice(0, 8)}`;
}

const KIND_WORDS = {
  kickback: "a person or a delegate sent the work back",
  retried: "a person or a delegate retried the task",
  cancelled: "a person or a delegate cancelled the task",
  "check-failed": "check failed",
  "output-rejected": "output refused",
  "edge-rejected": "edge answer refused",
  "gate-rejected": "gate decision refused",
  rework: "work sent back",
  "visit-limit": "visit limit reached",
  "permission-denied": "permission denied",
  "task-failed": "task failed",
  error: "error",
  "judge-failed": "judge failed the run",
} satisfies Record<LogSignalKind, string>;

const ofLog = (kind: SignalKind): kind is LogSignalKind =>
  Object.hasOwn(KIND_WORDS, kind);

/** A kind in words; one of a plugin's names the plugin, so it does not read as the runtime's. */
function kindWords(kind: SignalKind): string {
  if (ofLog(kind)) return KIND_WORDS[kind];
  const slash = kind.indexOf("/");
  return `plugin ${kind.slice(0, slash)} reports ${kind.slice(slash + 1)}`;
}

function patternLabel(key: PatternKey): string {
  let label = kindWords(key.kind);
  if (key.kind === "rework" && key.detail === undefined)
    label = "stage entered again";
  if (key.rollup) label += ", every kind together";
  if (key.detail !== undefined) label += `: ${key.detail}`;
  const where = [
    key.stage !== undefined ? `stage ${key.stage}` : undefined,
    key.worker !== undefined ? `worker ${key.worker}` : undefined,
  ].filter(Boolean);
  if (where.length > 0) label += ` (${where.join(", ")})`;
  if (key.unvalidated) label += " [unvalidated judge]";
  if (key.task !== undefined) label += ` [task ${key.task}]`;
  return label;
}

function keyOf(signal: Signal, task?: string): PatternKey {
  const key: PatternKey = { kind: signal.kind };
  if (signal.stage !== undefined) key.stage = signal.stage;
  if (signal.worker !== undefined) key.worker = signal.worker;
  // A key never holds a path of this machine (the signal's `target` keeps the whole text).
  if (signal.detail !== undefined) key.detail = scrubPaths(signal.detail);
  if (signal.unvalidated) key.unvalidated = true;
  if (task !== undefined) key.task = task;
  return key;
}

/** Groups signals into patterns (in first-seen order; not yet sorted or marked). */
function groupSignals(signals: readonly Signal[], task?: string): Pattern[] {
  const groups = new Map<string, Pattern>();
  for (const s of signals) {
    const key = keyOf(s, task);
    const id = patternId(key);
    let p = groups.get(id);
    if (!p) {
      p = {
        id,
        key,
        label: patternLabel(key),
        count: 0,
        taskCount: 0,
        taskIds: [],
        eventIds: [],
        signals: [],
        firstAt: s.time,
        lastAt: s.time,
        candidate: false,
      };
      groups.set(id, p);
    }
    p.signals.push(s);
    p.count += 1;
    p.eventIds.push(s.eventId);
    if (!p.taskIds.includes(s.taskId)) p.taskIds.push(s.taskId);
    p.taskCount = p.taskIds.length;
    if (s.time < p.firstAt) p.firstAt = s.time;
    if (s.time > p.lastAt) p.lastAt = s.time;
  }
  return [...groups.values()];
}

function isCandidate(
  p: Pick<Pattern, "count" | "taskCount">,
  settings: Pick<ImproveSettings, "minSignals" | "minTasks">,
): boolean {
  return p.count >= settings.minSignals && p.taskCount >= settings.minTasks;
}

/** The report: filters, groups, marks candidates and sorts. */
export function buildReport(
  all: readonly Signal[],
  options: ReportOptions,
): ImproveReport {
  const excluded = { used: 0, beforeSince: 0, otherTasks: 0 };
  const kept: Signal[] = [];
  for (const s of all) {
    if (options.used?.has(s.eventId)) excluded.used += 1;
    else if (options.since !== undefined && Date.parse(s.time) < options.since)
      excluded.beforeSince += 1;
    else if (options.task !== undefined && s.taskId !== options.task)
      excluded.otherTasks += 1;
    else kept.push(s);
  }
  const patterns = groupSignals(kept, options.task);
  for (const p of patterns) {
    if (options.task !== undefined) {
      p.candidate = true;
      p.why = "task";
    } else if (isCandidate(p, options.settings)) {
      p.candidate = true;
      p.why = "threshold";
    }
  }
  if (options.task === undefined)
    patterns.push(...rollups(patterns, options.settings));
  patterns.sort(
    (a, b) =>
      Number(b.candidate) - Number(a.candidate) ||
      b.count - a.count ||
      b.taskCount - a.taskCount ||
      a.id.localeCompare(b.id),
  );
  const report: ImproveReport = {
    settings: {
      minSignals: options.settings.minSignals,
      minTasks: options.settings.minTasks,
    },
    signals: kept.length,
    excluded,
    patterns,
  };
  if (options.since !== undefined)
    report.since = new Date(options.since).toISOString();
  if (options.task !== undefined) report.task = options.task;
  return report;
}

/**
 * Roll-ups: for each kind and stage (and judge validation) with more than one pattern, when all
 * of them together reach the thresholds, one more candidate that holds them all. A command
 * denied 15 times as 13 different commands is one problem of the stage's permissions.
 */
function rollups(
  patterns: readonly Pattern[],
  settings: Pick<ImproveSettings, "minSignals" | "minTasks">,
): Pattern[] {
  const groups = new Map<string, Pattern[]>();
  for (const p of patterns) {
    if (p.rollup) continue;
    const k = JSON.stringify([
      p.key.kind,
      p.key.stage ?? null,
      p.key.unvalidated === true,
    ]);
    const list = groups.get(k) ?? [];
    list.push(p);
    groups.set(k, list);
  }
  const out: Pattern[] = [];
  for (const members of groups.values()) {
    const first = members[0];
    if (first === undefined || members.length < 2) continue;
    const key: PatternKey = { kind: first.key.kind, rollup: true };
    if (first.key.stage !== undefined) key.stage = first.key.stage;
    if (first.key.unvalidated) key.unvalidated = true;
    const signals = members
      .flatMap((m) => m.signals)
      .toSorted((a, b) => a.seq - b.seq);
    const taskIds: string[] = [];
    for (const s of signals)
      if (!taskIds.includes(s.taskId)) taskIds.push(s.taskId);
    const total = { count: signals.length, taskCount: taskIds.length };
    if (!isCandidate(total, settings)) continue;
    const ranked = [...members].toSorted(
      (a, b) => b.count - a.count || a.id.localeCompare(b.id),
    );
    out.push({
      id: patternId(key),
      key,
      label: `${patternLabel(key)} [roll-up of ${members.length} patterns]`,
      count: signals.length,
      taskCount: taskIds.length,
      taskIds,
      eventIds: signals.map((s) => s.eventId),
      signals,
      // `members` is not empty, so neither falls back to the first member.
      firstAt: members.map((m) => m.firstAt).toSorted()[0] ?? first.firstAt,
      lastAt:
        members
          .map((m) => m.lastAt)
          .toSorted()
          .at(-1) ?? first.lastAt,
      candidate: true,
      why: "rollup",
      rollup: {
        members: ranked.map((m) => m.id),
        top: ranked
          .slice(0, 5)
          .map((m) => ({ id: m.id, label: m.label, count: m.count })),
      },
    });
  }
  return out;
}

/**
 * `--since`: an ISO 8601 date or time, or a duration back from `now`: `<n>m`, `<n>h`, `<n>d`,
 * `<n>w`. Returns ms, or undefined when the text is neither.
 */
const UNIT_MS = new Map([
  ["m", 60_000],
  ["h", 3_600_000],
  ["d", 86_400_000],
  ["w", 604_800_000],
]);

export function parseSince(text: string, now: number): number | undefined {
  const rel = /^(\d+)([mhdw])$/.exec(text.trim());
  if (rel) {
    // The pattern allows only these four units.
    const unit = UNIT_MS.get(rel[2] ?? "") ?? Number.NaN;
    return now - Number(rel[1]) * unit;
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(text.trim())) return undefined;
  const t = Date.parse(text.trim());
  return Number.isNaN(t) ? undefined : t;
}
