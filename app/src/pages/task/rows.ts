/**
 * What happened to a task, as the rows of one list, from more than one source
 * (docs/design/contributions.md): the stage visits and the gates of the task's own log, and the
 * observations of plugins, each placed by its own time and marked with the plugin it is from. No
 * plugin host gives any yet; the list is built to take them.
 */
import { nowWords, PAUSED, YOURS } from "../../data/doing.ts";
import { heldWord, pauseOf, standsStill } from "../../data/held-words.ts";
import { isPaused, waitOf } from "../../data/under-way.ts";
import type { LineFact } from "../../kit/line-facts.tsx";
import { spentText } from "../../kit/format.ts";
import type { StageEnd } from "../../kit/stage-list.tsx";
import { foldCourse } from "./course-fold.ts";
import type { AttemptRow, Entry } from "./entry.ts";
import type {
  AnsweredGateData,
  AttemptData,
  TaskData,
  VisitData,
} from "./reads.ts";

export type { Entry } from "./entry.ts";
import { nearMatchRows } from "./looks-finished.tsx";
import { stepInRows } from "./stepped-in.tsx";
import type { TaskSpent, VisitSpent } from "./elapsed.ts";
import { severalIn } from "./visit-kind.ts";
import { ago, between, durationText } from "./words.ts";

/** Rows that belong together, with the time they are placed by. */
interface Timed {
  readonly at: string;
  readonly entries: readonly Entry[];
}

/** What a plugin recorded about a task (`contributions.md`, "observation"). */
export interface Observation {
  readonly id: string;
  /** The plugin's id. */
  readonly plugin: string;
  /** The time the source gives. */
  readonly at: string;
  readonly tone: "neutral" | "good" | "warning" | "bad" | "pending";
  readonly text: string;
}

/** Something that gives rows: the task's own log is two of them, each plugin one more. */
export type Source = (task: TaskData, now: string) => readonly Timed[];

const ENDED = new Set(["completed", "failed", "cancelled"]);

/** What became of a visit, and in which words. */
interface VisitEnd {
  readonly end: StageEnd;
  readonly words: string;
  /** The words without how long it took. */
  readonly brief?: string;
  readonly facts?: readonly LineFact[];
  /** The task is in it: its row says what happens now. */
  readonly live?: true;
  /** Its time goes on, and stands after the words as the page counts it (`VisitClock`). */
  readonly counts?: true;
}

/** A visit the log has no end for, of the stage the task is at: the task's own state says which. */
function openEnd(
  task: TaskData,
  took: string,
  now: string,
  counts: boolean,
): VisitEnd | undefined {
  if (standsStill(task)) {
    const words = heldWord(task);
    return counts
      ? { end: "held", words, counts }
      : { end: "held", words: `${words} for ${took}` };
  }
  if (waitOf(task) !== undefined)
    return { end: "run", words: nowWords(task, now).state, live: true };
  switch (task.status) {
    case "waiting_gate": {
      const words = task.blocked ? YOURS.blocked : YOURS.waiting;
      return counts
        ? { end: "wait", words, counts }
        : { end: "wait", words: `${words} · ${took}` };
    }
    case "running":
      return isPaused(task)
        ? { end: "paused", words: PAUSED.word, live: true }
        : { end: "run", words: `Running for ${took}`, live: true };
    default:
      return undefined;
  }
}

/** How an attempt ended, in the words of its line, and what the log says of that end. */
export function attemptEnd(
  one: AttemptData,
): Pick<AttemptRow, "end" | "words" | "code" | "detail" | "facts"> {
  switch (one.outcome) {
    case "accepted":
      return { end: "done", words: "Accepted" };
    case "check-failed": {
      const { command, exitCode, timedOut } = one.check ?? {};
      const how = timedOut
        ? "timed out"
        : exitCode === null || exitCode === undefined
          ? "did not pass"
          : `exited ${exitCode}`;
      return { end: "fail", words: "Check failed", code: command, detail: how };
    }
    case "rejected":
      return { end: "fail", words: "Output rejected", detail: one.reason };
    case "cut": {
      const { limit, limitSeconds = 0, lastActivity } = one.cut ?? {};
      const after = durationText(limitSeconds * 1000);
      const what =
        limit === "stall"
          ? `Stalled for ${after}`
          : `Cut at the ${limit ?? "time"} limit of ${after}`;
      const facts =
        lastActivity === undefined
          ? []
          : [{ label: "Last activity", value: lastActivity }];
      return { end: "fail", words: "Turn cut", detail: what, facts };
    }
    default:
      return one.endedAt === undefined
        ? { end: "fail", words: "Did not finish" }
        : { end: "done", words: "Ended" };
  }
}

/**
 * The attempts of a visit, where there is more to say than its one line does: more than one, or
 * one that did not end well. The last of a visit that is under way is running.
 */
function attemptRows(visit: VisitData, end: StageEnd): AttemptRow[] {
  const all = visit.attempts ?? [];
  if (all.length < 2 && all.every(({ outcome }) => outcome === "accepted"))
    return [];
  if (all.length < 2 && all.every(({ outcome }) => outcome === undefined))
    return [];
  return all.map((one, at) => {
    const open = one.endedAt === undefined && one.outcome === undefined;
    const last = open && at === all.length - 1;
    const ended =
      last && end === "run"
        ? ({ end, words: "Running" } as const)
        : last && end === "paused"
          ? ({ end, words: PAUSED.word } as const)
          : attemptEnd(one);
    return {
      attempt: one.attempt,
      ...ended,
      took:
        one.endedAt === undefined
          ? undefined
          : durationText(between(one.startedAt, one.endedAt)),
      output: one.outcome === "check-failed" ? one.check?.event : undefined,
    };
  });
}

/** What the worker of a visit said it did: the summary of the attempt that was accepted. */
export const summaryOf = (visit: VisitData) =>
  (visit.attempts ?? []).findLast(({ summary }) => summary !== undefined)
    ?.summary;

/**
 * How long a visit took: as the times of its parts add up, where the server records them
 * (`elapsed.ts`), or else from its beginning to its end.
 */
const tookOf = (
  visit: VisitData,
  end: string,
  spent: VisitSpent | undefined,
) =>
  spent === undefined
    ? durationText(between(visit.startedAt, end))
    : spentText(spent.seconds);

/** What became of the visit at that place, from 1. */
export function endOfVisit(task: TaskData, n: number, now: string): StageEnd {
  const visit = task.stageVisits[n - 1];
  return visit === undefined
    ? "stopped"
    : visitEnd(task, visit, n === task.stageVisits.length, now).end;
}

/** A visit says only when it began and ended: how it ended is the task's state, for its last one. */
function visitEnd(
  task: TaskData,
  visit: VisitData,
  last: boolean,
  now: string,
  spent?: VisitSpent,
): VisitEnd {
  const took = tookOf(visit, visit.endedAt ?? task.finishedAt ?? now, spent);
  const here = last && visit.stage === task.stage;
  const tried = visit.attempts?.length ?? 0;
  if (here && task.status === "failed")
    return {
      end: "fail",
      words: `Failed after ${took}`,
      brief: "Failed",
      ...(tried > 1 && {
        facts: [{ label: "Attempts", value: `${tried}` }],
      }),
    };
  if (here && task.status === "cancelled")
    return {
      end: "stopped",
      words: `Cancelled after ${took}`,
      brief: "Cancelled",
    };
  if (visit.endedAt !== undefined)
    return { end: "done", words: `Completed in ${took}`, brief: "Completed" };
  // The log has no end for it, and the task has moved on or stopped.
  return (
    (here ? openEnd(task, took, now, spent !== undefined) : undefined) ?? {
      end: "stopped",
      words: "Did not finish",
    }
  );
}

/**
 * The visits of the task's stages, each with the line over it and its worker under it; with the
 * times the server recorded where it does.
 */
export const visitRowsOf =
  (spent: TaskSpent | undefined): Source =>
  (task, now) =>
    task.stageVisits.map((visit, at, all) => {
      const own = spent?.visits.find(({ n }) => n === at + 1);
      const id = `${visit.stage}/${visit.visit}`;
      const { end, words, brief, facts, live, counts } = visitEnd(
        task,
        visit,
        at === all.length - 1,
        now,
        own,
      );
      const entries: Entry[] = [];
      // A visit the log has no end for ended when the task did.
      const ended = visit.endedAt ?? task.finishedAt;
      if (ended !== undefined)
        entries.push({
          kind: "worked",
          id: `worked/${id}`,
          n: at + 1,
          text: `Worked for ${tookOf(visit, ended, own)}`,
        });
      entries.push({
        kind: "stage",
        id: `stage/${id}`,
        n: at + 1,
        name: visit.stage,
        visit: visit.visit,
        words,
        ...(brief !== undefined && { brief }),
        ...(facts && { facts }),
        ...(live && { live }),
        ...(counts && { counts }),
        end,
      });
      if (visit.worker !== undefined) {
        const attempts = attemptRows(visit, end);
        entries.push({
          kind: "workers",
          id: `workers/${id}`,
          n: at + 1,
          visit,
          workers: severalIn(visit)?.map(({ name, again }, one) => ({
            name,
            again,
            place: one + 1,
            end,
          })) ?? [{ name: visit.worker, end }],
          attempts,
        });
      }
      return { at: visit.startedAt, entries };
    });

export const visitRows = visitRowsOf(undefined);

/** Who answered a gate, when, and how long it had waited. */
function answerFacts(gate: AnsweredGateData, now: string): LineFact[] {
  const who = gate.actor?.name ?? gate.answerer;
  const { openedAt, answeredAt } = gate;
  return [
    ...(who === undefined ? [] : [{ label: "By", value: who }]),
    ...(answeredAt === undefined
      ? []
      : [
          { label: "Answered", value: ago(answeredAt, now) },
          {
            label: "Waited",
            value: durationText(between(openedAt, answeredAt)),
          },
        ]),
  ];
}

/** The gates that were answered. One that waits stands under the timeline (`question.tsx`). */
export const gateRows: Source = (task, now) =>
  (task.answeredGates ?? []).map((gate) => ({
    at: gate.openedAt,
    entries: [
      {
        kind: "answered",
        id: `answered/${gate.id}`,
        name: gate.gate,
        // A gate that takes any words has no choice: what was written is the note.
        answer: gate.choice ?? "Answered",
        facts: answerFacts(gate, now),
        note: gate.text?.trim() === "" ? undefined : gate.text,
        gate,
      } as const,
    ],
  }));

const ICONS = {
  neutral: "info",
  good: "check",
  warning: "info",
  bad: "cross",
  pending: "clock",
} as const;

/** The rows of plugins' observations, each marked with its plugin. */
export const observationRows =
  (observations: readonly Observation[]): Source =>
  () =>
    observations.map(({ id, plugin, at, tone, text }) => ({
      at,
      entries: [
        {
          kind: "event",
          id: `observation/${plugin}/${id}`,
          icon: ICONS[tone],
          text,
          fail: tone === "bad",
          from: plugin,
        } as const,
      ],
    }));

/**
 * The stage a held task stopped before: the one it is at, when no visit of it is under way. A paused
 * one goes on with the step after the last, which need not be a visit of that stage.
 */
function heldBefore(task: TaskData): string | undefined {
  const { stage } = task.position;
  if (
    ENDED.has(task.status) ||
    !standsStill(task) ||
    pauseOf(task) !== undefined
  )
    return undefined;
  const last = task.stageVisits.at(-1);
  return last?.stage === stage && last?.endedAt === undefined
    ? undefined
    : stage;
}

/** How the task ended, at the time it did: what somebody did afterwards stands under it. */
const endRows: Source = (task, now) => {
  const { status, failureReason, finishedAt, statusSince } = task;
  const at = finishedAt ?? statusSince ?? now;
  // The card of whoever cancelled it says so with their name.
  const named = (task.steppedIn ?? []).some(({ kind }) => kind === "cancel");
  if (status === "cancelled" && !named) {
    const since = statusSince === undefined ? "" : ` ${ago(statusSince, now)}`;
    const text = `Cancelled${since}`;
    return [
      {
        at,
        entries: [{ kind: "event", id: "cancelled", icon: "cross", text }],
      },
    ];
  }
  if (status !== "failed" || failureReason === undefined) return [];
  const text = failureReason;
  return [
    {
      at,
      entries: [
        { kind: "event", id: "failed", icon: "cross", text, fail: true },
      ],
    },
  ];
};

/** What holds the task, or how it was settled, after everything that has a time of its own. */
function lastRows(task: TaskData): Entry[] {
  const entries: Entry[] = [];
  const before = heldBefore(task);
  if (before !== undefined)
    entries.push({
      kind: "stage",
      id: `held/${before}`,
      name: before,
      words: `Held before visit ${(task.visits[before] ?? 0) + 1}`,
      end: "held",
    });
  if (!ENDED.has(task.status))
    for (const [at, hold] of (task.holds ?? []).entries())
      entries.push({ kind: "hold", id: `hold/${hold.kind}/${at}`, hold });
  if (task.resolved !== undefined)
    entries.push({
      kind: "resolved",
      id: "resolved",
      resolved: task.resolved,
    });
  return entries;
}

/**
 * The rows of every source in the order of their times, oldest first; rows of one time stay in the
 * order of the sources. Then how the task was settled. A stage it has not entered is no row: the
 * path beside what happened has it.
 */
export function entriesOf(
  task: TaskData,
  now: string,
  sources: readonly Source[],
): Entry[] {
  // First of a moment comes the end, then what somebody did about it.
  const timed = [...sources, endRows, nearMatchRows, stepInRows]
    .flatMap((source, order) =>
      source(task, now).map((group, place) => ({ ...group, order, place })),
    )
    .toSorted(
      (a, b) =>
        (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0) ||
        a.order - b.order ||
        a.place - b.place,
    );
  return [
    ...foldCourse(
      timed.flatMap(({ entries }) => entries),
      task,
      now,
    ),
    ...lastRows(task),
  ];
}

/** How many of each thing the task took, for the card of the line over one that completed. */
export function tookFacts(task: TaskData): LineFact[] {
  const { stageVisits, answeredGates = [] } = task;
  const stages = new Set(stageVisits.map(({ stage }) => stage)).size;
  const workers = new Set(
    stageVisits.flatMap(({ worker }) => (worker ? [worker] : [])),
  ).size;
  return [
    { label: "Stages", value: stages },
    { label: "Gates", value: answeredGates.length },
    { label: "Workers", value: workers },
  ];
}
