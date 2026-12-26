/**
 * The read side of the improve loop, for `ofs improve --report`, `ofs improve list` and a later
 * control-room view: the report of one factory (signals, patterns, candidates) and its
 * proposals with their state. Reads the event log through a `StoreSource` (the read-only home
 * works), the plugins' signals, the factory's files (parsed, not resolved) and the proposal
 * records; writes nothing.
 */
import {
  factoryPaths,
  taskWorkspaceSpellings,
  type FactoryPaths,
} from "../exec/home.js";
import { loadFactory } from "../load/index.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { Store } from "../exec/store.js";
import type { EffectiveScorer } from "../measure/scorers.js";
import { scorersIn } from "../measure/standing.js";
import { GradeVeil } from "../measure/veil.js";
import { viewedSourceFolder } from "../registry/git.js";
import { hiddenJudges, type HiddenJudge } from "./hidden-grades.js";
import type { StoreSource } from "../runtime/records.js";
import {
  changeProposals,
  isAbout,
  isOpenChange,
  usedByChanges,
  type ChangeProposal,
} from "./change-proposals.js";
import {
  buildReport,
  type ImproveReport,
  type ReportOptions,
} from "./patterns.js";
import {
  proposalDir,
  readProposal,
  readProposals,
  usedEventIds,
  viewProposal,
  type ProposalView,
} from "./records.js";
import {
  DEFAULT_IMPROVE,
  improveSettings,
  scorerOptsIn,
  type ImproveSettings,
} from "./settings.js";
import {
  extractSignals,
  SIGNAL_EVENT_TYPES,
  type Signal,
  type SignalEvent,
} from "./signals.js";

interface ImproveConfig {
  settings: ImproveSettings;
  /** Slugs of the scorers that declare `x-improve: true`. */
  improveScorers: string[];
  /** Every scorer of the files; undefined when they cannot be read. */
  scorers: EffectiveScorer[] | undefined;
  /** Why the factory files could not be read (then the defaults apply and no judge counts). */
  problem?: string;
}

/** The improve settings and the opted-in scorers, from the factory's files (no resolution, no network). */
async function readImproveConfig(
  root: string | undefined,
): Promise<ImproveConfig> {
  const { loaded } =
    root === undefined ? { loaded: undefined } : await loadFactory(root);
  if (!loaded)
    return {
      settings: { ...DEFAULT_IMPROVE },
      improveScorers: [],
      scorers: undefined,
      problem:
        root === undefined
          ? "the commit the factory's source branch names is not copied yet (a task or ofs register copies it)"
          : `factory.yaml at the factory root cannot be read`,
    };
  const improveScorers = Object.entries(loaded.scorers)
    .filter(([, s]) => scorerOptsIn(s.data))
    .map(([slug]) => slug)
    .toSorted();
  return {
    settings: improveSettings(loaded.factory.data),
    improveScorers,
    scorers: scorersIn(loaded),
  };
}

interface LogSignals {
  /** Absent when the log could not be read. */
  veil?: GradeVeil;
  signals: Signal[];
}

/**
 * The signals of one factory's whole log, in order, with one page of it in memory at a time. None
 * when the factory has no store yet, or one that cannot be read to its end.
 */
function logSignals(
  source: StoreSource,
  entry: RegisteredFactory,
  { scorers, improveScorers }: ImproveConfig,
  paths: FactoryPaths,
  excerpts: boolean,
): LogSignals {
  let store: Store;
  try {
    store = source.store(entry);
  } catch {
    return { signals: [] };
  }
  let readable = true;
  function* events(): Generator<SignalEvent, void> {
    try {
      for (const { body } of store.rawEvents({ types: SIGNAL_EVENT_TYPES })) {
        const event: SignalEvent = JSON.parse(body);
        yield event;
      }
    } catch {
      readable = false;
    }
  }
  const veil = new GradeVeil(store, scorers);
  const signals = extractSignals(events(), {
    improveScorers: new Set(improveScorers),
    workspaceOf: (taskId) => taskWorkspaceSpellings(paths, taskId),
    trusts: ({ slug, ...made }) => veil.hides(slug, made) === undefined,
    excerpts,
  });
  return readable ? { veil, signals } : { signals: [] };
}

export interface ReportRequest {
  /** Only signals at or after this time (ms). */
  since?: number;
  /**
   * Only this task's signals, each pattern a candidate. A task **id**: a ticket key a person
   * typed is resolved to one before it reaches here (decision 403).
   */
  task?: string;
  /**
   * The folder the factory's settings and scorers are read from: the source a proposal is made
   * from. Default: the folder a viewer reads (`viewedSourceFolder`, 417), never the working
   * tree of a factory read from a branch.
   */
  root?: string;
  /** `false` makes the log's signals without excerpts (`SignalOptions.excerpts`). Default: true. */
  excerpts?: boolean;
}

export interface FactoryImproveReport extends ImproveReport {
  factory: { id: string; name: string; path: string };
  improveScorers: string[];
  /** Those of them that are not validated: their failing scores are not counted. */
  hiddenJudges: HiddenJudge[];
  /** Open proposals per pattern id. */
  openProposals: Record<string, string[]>;
  problem?: string;
  /** Why the plugins' signals could not be read (then only the log's are counted). */
  pluginProblem?: string;
}

/**
 * The open proposals of each pattern, by its id. A pattern has one when it was made on it, or on a
 * pattern that shares its signals (a roll-up and its members).
 */
function openOn(
  patterns: ImproveReport["patterns"],
  proposals: readonly ProposalView[],
  changes: readonly ChangeProposal[],
): FactoryImproveReport["openProposals"] {
  const open: FactoryImproveReport["openProposals"] = {};
  for (const r of proposals) {
    if (r.current !== "open") continue;
    const events = new Set(r.pattern.eventIds);
    for (const p of patterns) {
      if (p.id === r.pattern.id || p.eventIds.some((id) => events.has(id)))
        (open[p.id] ??= []).push(r.id);
    }
    if (!patterns.some((p) => p.id === r.pattern.id))
      (open[r.pattern.id] ??= []).push(r.id);
  }
  for (const change of changes.filter(isOpenChange))
    for (const p of patterns)
      if (isAbout(change, p)) (open[p.id] ??= []).push(change.id);
  return open;
}

/** The improve report of one factory. Uses no model and changes nothing. */
export async function improveReport(
  source: StoreSource,
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  request: ReportRequest = {},
): Promise<FactoryImproveReport> {
  const config = await readImproveConfig(
    request.root ?? viewedSourceFolder(entry, env),
  );
  const paths = factoryPaths({ name: entry.name, root: entry.path }, env);
  const { veil, signals: ofLog } = logSignals(
    source,
    entry,
    config,
    paths,
    request.excerpts ?? true,
  );
  // Loaded here: a runner reaches this module and loads nothing of the plugin host without need.
  const { pluginSignals } = await import("./plugin-signals.js");
  const ofPlugins = pluginSignals(entry.id, env);
  const proposals = listProposals(entry, env);
  const changes = listChanges(source, entry);
  const options: ReportOptions = {
    settings: config.settings,
    used: new Set([...usedEventIds(proposals), ...usedByChanges(changes)]),
  };
  if (request.since !== undefined) options.since = request.since;
  if (request.task !== undefined) options.task = request.task;
  const report = buildReport([...ofLog, ...ofPlugins.signals], options);
  const out: FactoryImproveReport = {
    ...report,
    factory: { id: entry.id, name: entry.name, path: entry.path },
    improveScorers: config.improveScorers,
    hiddenJudges:
      veil === undefined ? [] : hiddenJudges(veil, config.improveScorers),
    openProposals: openOn(report.patterns, proposals, changes),
  };
  if (config.problem !== undefined) out.problem = config.problem;
  if (ofPlugins.problem !== undefined) out.pluginProblem = ofPlugins.problem;
  return out;
}

/** `$OFS_HOME/factories/<id>` of a registered factory. */
function stateDir(entry: RegisteredFactory, env: NodeJS.ProcessEnv): string {
  return factoryPaths({ name: entry.name, root: entry.path }, env).dir;
}

/** The folder of one proposal's record: `$OFS_HOME/factories/<id>/improve/<proposal>`. */
export function proposalFolder(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  id: string,
): string {
  return proposalDir(stateDir(entry, env), id);
}

/** One proposal of a factory with its state, or undefined when the factory has none of that id. */
export function proposalOf(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  id: string,
): ProposalView | undefined {
  const record = readProposal(stateDir(entry, env), id);
  return record === undefined ? undefined : viewProposal(record);
}

/** The proposals of one factory that are tasks, oldest first; none while it has no store. */
export function listChanges(
  source: StoreSource,
  entry: RegisteredFactory,
): ChangeProposal[] {
  let store;
  try {
    store = source.store(entry);
  } catch {
    return [];
  }
  return changeProposals(store);
}

/** The older proposals of one factory, kept as files, with their state (open, merged, dismissed, refused), oldest first. */
export function listProposals(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): ProposalView[] {
  return readProposals(stateDir(entry, env)).map(viewProposal);
}
