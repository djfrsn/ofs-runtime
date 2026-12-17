/**
 * The read side of the improve loop, for `ofs improve --report`, `ofs improve list` and a later
 * control-room view: the report of one factory (signals, patterns, candidates) and its
 * proposals with their state. Reads the event log through a `StoreSource` (the read-only home
 * works), the factory's files (parsed, not resolved) and the proposal records; writes nothing.
 */
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { factoryPaths } from '../exec/home.js';
import type { OfsEvent } from '../exec/events.js';
import { loadFactory } from '../load/index.js';
import type { RegisteredFactory } from '../registry/config.js';
import type { StoreSource } from '../runtime/records.js';
import { buildReport, type ImproveReport } from './patterns.js';
import { readProposals, usedEventIds, viewProposal, type ProposalView } from './records.js';
import { DEFAULT_IMPROVE, improveSettings, scorerOptsIn, type ImproveSettings } from './settings.js';
import { extractSignals, SIGNAL_EVENT_TYPES, type SignalEvent } from './signals.js';

export interface ImproveConfig {
  settings: ImproveSettings;
  /** Slugs of the scorers that declare `x-improve: true`. */
  improveScorers: string[];
  /** Why the factory files could not be read (then the defaults apply and no judge counts). */
  problem?: string;
}

/** The improve settings and the opted-in scorers, from the factory's files (no resolution, no network). */
export async function readImproveConfig(root: string): Promise<ImproveConfig> {
  const { loaded } = await loadFactory(root);
  if (!loaded) return { settings: { ...DEFAULT_IMPROVE }, improveScorers: [], problem: `factory.yaml at the factory root cannot be read` };
  const improveScorers = Object.entries(loaded.scorers)
    .filter(([, s]) => scorerOptsIn(s.data))
    .map(([slug]) => slug)
    .sort();
  return { settings: improveSettings(loaded.factory.data), improveScorers };
}

/** The events the signals read, of one factory's whole log, in order. Empty when the factory has no store yet. */
export function signalEvents(source: StoreSource, entry: RegisteredFactory): SignalEvent[] {
  let rows;
  try {
    rows = source.store(entry).rawEvents({ types: SIGNAL_EVENT_TYPES });
  } catch {
    return [];
  }
  return rows.map((r) => JSON.parse(r.body) as OfsEvent);
}

export interface ReportRequest {
  /** Only signals at or after this time (ms). */
  since?: number;
  /** Only this task's signals, each pattern a candidate. */
  task?: string;
  /** Count failing scores of scorers that are not validated, labelled. */
  includeUnvalidated?: boolean;
}

export interface FactoryImproveReport extends ImproveReport {
  factory: { id: string; name: string; path: string };
  improveScorers: string[];
  includeUnvalidated: boolean;
  /** Open proposals per pattern id. */
  openProposals: Record<string, string[]>;
  problem?: string;
}

/** The improve report of one factory. Uses no model and changes nothing. */
export async function improveReport(source: StoreSource, entry: RegisteredFactory, env: NodeJS.ProcessEnv, request: ReportRequest = {}): Promise<FactoryImproveReport> {
  const config = await readImproveConfig(entry.path);
  const workspaces = factoryPaths({ name: entry.name, root: entry.path }, env).workspaces;
  const signals = extractSignals(signalEvents(source, entry), {
    improveScorers: new Set(config.improveScorers),
    workspaceOf: (taskId) => spellings(join(workspaces, taskId)),
    includeUnvalidated: request.includeUnvalidated === true,
  });
  const records = readProposals(stateDir(entry, env));
  const report = buildReport(signals, {
    settings: config.settings,
    used: usedEventIds(records),
    ...(request.since !== undefined ? { since: request.since } : {}),
    ...(request.task !== undefined ? { task: request.task } : {}),
  });
  const openProposals: Record<string, string[]> = {};
  // A pattern has an open proposal when one was made on it, or on a pattern that shares its
  // signals (a roll-up and its members).
  for (const r of records.map(viewProposal)) {
    if (r.current !== 'open') continue;
    const events = new Set(r.pattern.eventIds);
    for (const p of report.patterns) {
      if (p.id === r.pattern.id || p.eventIds.some((id) => events.has(id))) (openProposals[p.id] ??= []).push(r.id);
    }
    if (!report.patterns.some((p) => p.id === r.pattern.id)) (openProposals[r.pattern.id] ??= []).push(r.id);
  }
  const out: FactoryImproveReport = {
    ...report,
    factory: { id: entry.id, name: entry.name, path: entry.path },
    improveScorers: config.improveScorers,
    includeUnvalidated: request.includeUnvalidated === true,
    openProposals,
  };
  if (config.problem !== undefined) out.problem = config.problem;
  return out;
}

/** A folder as given and with symlinks resolved (macOS `/var` is `/private/var`), when it exists. */
function spellings(dir: string): string[] {
  const out = [dir];
  try {
    const real = realpathSync(dir);
    if (real !== dir) out.push(real);
  } catch {
    // The workspace was cleaned: the path as given is all there is.
  }
  return out;
}

/** `$OFS_HOME/factories/<id>` of a registered factory. */
export function stateDir(entry: RegisteredFactory, env: NodeJS.ProcessEnv): string {
  return factoryPaths({ name: entry.name, root: entry.path }, env).dir;
}

/** The proposals of one factory with their state (open, merged, dismissed, refused), oldest first. */
export function listProposals(entry: RegisteredFactory, env: NodeJS.ProcessEnv): ProposalView[] {
  return readProposals(stateDir(entry, env)).map(viewProposal);
}
