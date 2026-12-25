/**
 * The grades of scorers in the improve loop: a failing one counts only while its scorer is
 * validated, on the rubric and the model the grade was made with (docs/measure.md, "Hidden until
 * validated"). A proposal keeps the signals it was made from; those a scorer gave that has lost its
 * trust since are left out where the proposal is shown, be it a task or an older record.
 */
import type { Store } from "../exec/store.js";
import type { ScorerCost } from "../measure/scorer-facts.js";
import { costFacts } from "../measure/standing.js";
import { GradeVeil, registeredScorers } from "../measure/veil.js";
import type { RegisteredFactory } from "../registry/config.js";
import { changeProposals, type ChangeProposal } from "./change-proposals.js";
import type { ProposalView } from "./records.js";
import type { Signal } from "./signals.js";

/** A scorer that opted in and whose failing grades are not counted: what may be said of it. */
export interface HiddenJudge {
  slug: string;
  /** Why it is not validated. */
  reason: string;
  graded: number;
  labelled: number;
  needs: number;
  cost: ScorerCost;
}

/** The scorers of `slugs` that are not validated. */
export function hiddenJudges(
  veil: GradeVeil,
  slugs: readonly string[],
): HiddenJudge[] {
  return slugs.flatMap((slug) => {
    const reason = veil.notValidated(slug);
    if (reason === undefined) return [];
    const { graded, labelled, needs } = veil.inPlace(slug, reason);
    const cost = costFacts(veil.tally(slug).cost);
    return [{ slug, reason, graded, labelled, needs, cost }];
  });
}

/** A proposal that is a task, as a reader may see it. */
export interface ShownChange extends ChangeProposal {
  /** How many of the events it was asked about are left out: grades that are hidden now. */
  hiddenSignals: number;
}

/**
 * The proposal without the failing grades that are hidden now: they are left out of what it was
 * asked, of the cases its versions name and of its task's request. The problem's name, the counts
 * and what the agent wrote stay.
 */
export function shownChange(
  change: ChangeProposal,
  veil: GradeVeil,
): ShownChange {
  const { asked, versions, task } = change;
  const isShown = (eventId: string) => veil.hidesEvent(eventId) !== true;
  const evidence = asked.evidence.filter(isShown);
  if (evidence.length === asked.evidence.length)
    return { ...change, hiddenSignals: 0 };
  // The task's result is the outputs of its last version, which name the cases once more.
  const { result: _result, ...record } = task;
  return {
    ...change,
    asked: {
      ...asked,
      evidence,
      cases: asked.cases.filter(({ event }) => isShown(event)),
    },
    versions: versions.map((v) => ({ ...v, cases: v.cases.filter(isShown) })),
    task: { ...record, request: veil.text(task.request) },
    hiddenSignals: asked.evidence.length - evidence.length,
  };
}

/** Every proposal of the factory that is a task, as `shownChange` gives one, oldest first. */
export function shownChanges(
  store: Store | undefined,
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): ShownChange[] {
  const changes = store === undefined ? [] : changeProposals(store);
  if (store === undefined || changes.length === 0) return [];
  const veil = new GradeVeil(store, registeredScorers(entry, env));
  return changes.map((change) => shownChange(change, veil));
}

/**
 * The record without the failing grades that are hidden now: their signals, events and tasks are
 * left out. A grade whose event cannot be read is left out too.
 */
export function withoutHiddenGrades(
  record: ProposalView,
  store: Store | undefined,
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): ProposalView {
  const { pattern } = record;
  // A record is read as it is found: another version may have written no signals.
  const signals: readonly Partial<Signal>[] = Array.isArray(pattern.signals)
    ? pattern.signals
    : [];
  if (!signals.some(({ kind }) => kind === "judge-failed")) return record;
  const veil =
    store === undefined
      ? undefined
      : new GradeVeil(store, registeredScorers(entry, env));
  const isHidden = ({ kind, eventId }: Partial<Signal>) => {
    if (kind !== "judge-failed") return false;
    const row = eventId === undefined ? undefined : store?.rawEvent(eventId);
    return veil === undefined || row === undefined || veil.row(row) !== row;
  };
  const shown = pattern.signals.filter((signal) => !isHidden(signal));
  if (shown.length === signals.length) return record;
  const events = new Set(shown.map(({ eventId }) => eventId));
  return {
    ...record,
    pattern: {
      ...pattern,
      signals: shown,
      eventIds: pattern.eventIds.filter((id) => events.has(id)),
      taskIds: [...new Set(shown.map(({ taskId }) => taskId))],
    },
  };
}
