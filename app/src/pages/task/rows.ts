/**
 * What happened to a task, as the rows of one list, from more than one source
 * (docs/design/contributions.md): the stage visits and the gates of the task's own log, and the
 * observations of plugins, each placed by its own time and marked with the plugin it is from. No
 * plugin host gives any yet; the list is built to take them.
 */
import type { StageEnd } from "../../kit/stage-list.tsx";
import type { CourseVisitData } from "./depth-reads.ts";
import type {
  AnsweredGateData,
  AttemptData,
  HoldData,
  OpenGateData,
  TaskData,
  VisitData,
} from "./reads.ts";
import { ago, between, costText, durationText } from "./words.ts";

interface Worker {
  readonly name: string;
  readonly text: string;
  readonly end: "done" | "fail" | "run";
  /** The facts about it, where the line says what it did instead. */
  readonly detail?: string | undefined;
}

/** One attempt of a visit, as its line says it. */
interface AttemptRow {
  readonly attempt: number;
  readonly end: "done" | "fail" | "run";
  readonly words: string;
  readonly took?: string | undefined;
  readonly code?: string | undefined;
  readonly detail?: string | undefined;
  /** Its output is kept, and the way to it is not built yet. */
  readonly output: boolean;
}

/** One row of the list. */
export type Entry =
  | {
      readonly kind: "worked";
      readonly id: string;
      readonly text: string;
      /** The visit it is of: its place among the task's visits, from 1. */
      readonly n: number;
    }
  | {
      readonly kind: "stage";
      readonly id: string;
      readonly name: string;
      readonly words: string;
      readonly end: StageEnd;
    }
  /** A line that opens to the task's acceptance criteria, where they came or changed. */
  | { readonly kind: "criteria"; readonly id: string; readonly text: string }
  /** What a visit did beyond its one line: its delivery, its review, its command. */
  | {
      readonly kind: "course";
      readonly id: string;
      readonly visit: CourseVisitData;
    }
  | {
      readonly kind: "workers";
      readonly id: string;
      /** The visit they worked in: its place among the task's visits, from 1. */
      readonly n: number;
      readonly visit: VisitData;
      readonly text: string;
      readonly workers: readonly Worker[];
      readonly attempts: readonly AttemptRow[];
    }
  | {
      readonly kind: "resolved";
      readonly id: string;
      readonly by: string;
      readonly when: string;
      readonly note: string;
      readonly commit?: string | undefined;
    }
  | {
      readonly kind: "answered";
      readonly id: string;
      readonly name: string;
      readonly answer: string;
      readonly by: string;
      readonly detail: string;
    }
  | { readonly kind: "gate"; readonly id: string; readonly gate: OpenGateData }
  | { readonly kind: "hold"; readonly id: string; readonly hold: HoldData }
  | {
      readonly kind: "event";
      readonly id: string;
      readonly icon: "cross" | "check" | "info" | "clock";
      readonly text: string;
      readonly fail?: boolean;
      /** The plugin it is from, when it is not the control room's own. */
      readonly from?: string;
    };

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
}

/** A visit the log has no end for, of the stage the task is at: the task's own state says which. */
function openEnd(task: TaskData, took: string): VisitEnd | undefined {
  if ((task.holds?.length ?? 0) > 0)
    return { end: "held", words: `Held · ${took}` };
  switch (task.status) {
    case "waiting_gate":
      return { end: "wait", words: `Waiting on you · ${took}` };
    case "waiting_retry":
      return { end: "run", words: "Waiting to run again" };
    case "running":
      return { end: "run", words: `Running for ${took}` };
    default:
      return undefined;
  }
}

/** How an attempt ended, in the words of its line, and what the log says of that end. */
function attemptEnd(
  one: AttemptData,
): Pick<AttemptRow, "end" | "words" | "code" | "detail"> {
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
      const last =
        lastActivity === undefined ? "" : ` · last activity: ${lastActivity}`;
      return { end: "fail", words: "Turn cut", detail: what + last };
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
function attemptRows(visit: VisitData, running: boolean): AttemptRow[] {
  const all = visit.attempts ?? [];
  if (all.length < 2 && all.every(({ outcome }) => outcome === "accepted"))
    return [];
  if (all.length < 2 && all.every(({ outcome }) => outcome === undefined))
    return [];
  return all.map((one, at) => {
    const open = one.endedAt === undefined && one.outcome === undefined;
    const live = running && open && at === all.length - 1;
    const ended = live
      ? ({ end: "run", words: "Running" } as const)
      : attemptEnd(one);
    return {
      attempt: one.attempt,
      ...ended,
      took:
        one.endedAt === undefined
          ? undefined
          : durationText(between(one.startedAt, one.endedAt)),
      // The design has the way to the output under a check that failed.
      output: one.outcome === "check-failed",
    };
  });
}

/** What the worker of a visit said it did: the summary of the attempt that was accepted. */
const summaryOf = (visit: VisitData) =>
  (visit.attempts ?? []).findLast(({ summary }) => summary !== undefined)
    ?.summary;

/** A visit says only when it began and ended: how it ended is the task's state, for its last one. */
function visitEnd(
  task: TaskData,
  visit: VisitData,
  last: boolean,
  now: string,
): VisitEnd {
  const took = durationText(
    between(visit.startedAt, visit.endedAt ?? task.finishedAt ?? now),
  );
  const here = last && visit.stage === task.stage;
  const tried = visit.attempts?.length ?? 0;
  if (here && task.status === "failed")
    return {
      end: "fail",
      words:
        tried > 1
          ? `Failed after ${tried} attempts · ${took}`
          : `Failed after ${took}`,
    };
  if (here && task.status === "cancelled")
    return { end: "stopped", words: `Cancelled after ${took}` };
  if (visit.endedAt !== undefined)
    return { end: "done", words: `Completed in ${took}` };
  // The log has no end for it, and the task has moved on or stopped.
  return (
    (here ? openEnd(task, took) : undefined) ?? {
      end: "stopped",
      words: "Did not finish",
    }
  );
}

const plural = (count: number, one: string) =>
  `${count.toLocaleString("en-US")} ${one}${count === 1 ? "" : "s"}`;

/** One line about the worker of a visit: what it ran on, its turns, its checks and its cost. */
function workerText(visit: VisitData): string {
  const { adapter, model, reviewer, checks, turns, cost } = visit;
  const on = [adapter, model].filter((part) => part !== undefined).join(" / ");
  const failed = checks.filter(({ passed }) => !passed);
  const checked =
    checks.length === 0
      ? undefined
      : failed.length === 0
        ? `${plural(checks.length, "check")} passed`
        : `check ${failed.map(({ name }) => name).join(", ")} failed`;
  return [
    on === "" ? undefined : on,
    reviewer && `reviewed by ${reviewer.adapter} / ${reviewer.model}`,
    visit.reviewSkipped && `review skipped: ${visit.reviewSkipped}`,
    turns > 0 ? plural(turns, "turn") : undefined,
    checked,
    costText(cost),
  ]
    .filter((part) => part !== undefined && part !== "")
    .join(" · ");
}

/** The visits of the task's stages, each with the line over it and its worker under it. */
export const visitRows: Source = (task, now) =>
  task.stageVisits.map((visit, at, all) => {
    const id = `${visit.stage}/${visit.visit}`;
    const { end, words } = visitEnd(task, visit, at === all.length - 1, now);
    const again = visit.visit > 1 ? `Visit ${visit.visit} · ` : "";
    const entries: Entry[] = [];
    // A visit the log has no end for ended when the task did.
    const ended = visit.endedAt ?? task.finishedAt;
    if (ended !== undefined)
      entries.push({
        kind: "worked",
        id: `worked/${id}`,
        n: at + 1,
        text: `Worked for ${durationText(between(visit.startedAt, ended))}`,
      });
    entries.push({
      kind: "stage",
      id: `stage/${id}`,
      name: visit.stage,
      words: again + words,
      end,
    });
    if (visit.worker !== undefined) {
      const attempts = attemptRows(visit, end === "run");
      const facts = workerText(visit);
      const summary = summaryOf(visit);
      entries.push({
        kind: "workers",
        id: `workers/${id}`,
        n: at + 1,
        visit,
        text: `Launched ${plural(Math.max(1, attempts.length), "worker")}`,
        workers: [
          {
            name: visit.worker,
            text: summary ?? facts,
            detail: summary === undefined ? undefined : facts,
            end: end === "fail" ? "fail" : end === "run" ? "run" : "done",
          },
        ],
        attempts,
      });
    }
    return { at: visit.startedAt, entries };
  });

/** The first line of an answer, and no more of it than a row has room for. */
function answerOf({ choice, text }: AnsweredGateData): string {
  const [line = ""] = (text ?? "").trim().split("\n");
  return choice ?? (line === "" ? "Answered" : line);
}

function answeredBy(gate: AnsweredGateData, now: string): string {
  const who = gate.actor?.name ?? gate.answerer;
  const waited =
    gate.answeredAt === undefined
      ? undefined
      : `waited ${durationText(between(gate.openedAt, gate.answeredAt))}`;
  return [
    who === undefined ? undefined : `by ${who}`,
    gate.answeredAt === undefined ? undefined : ago(gate.answeredAt, now),
    waited,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

/** The gates of the task: one that was answered is a row, one that waits is a card. */
export const gateRows: Source = (task, now) => [
  ...(task.answeredGates ?? []).map((gate) => ({
    at: gate.openedAt,
    entries: [
      {
        kind: "answered",
        id: `answered/${gate.id}`,
        name: gate.gate,
        answer: answerOf(gate),
        by: answeredBy(gate, now),
        detail: [gate.choice, gate.text]
          .filter((part) => part !== undefined && part !== "")
          .join(": "),
      } as const,
    ],
  })),
  ...task.openGates.map((gate) => ({
    at: gate.openedAt,
    entries: [{ kind: "gate", id: `gate/${gate.id}`, gate } as const],
  })),
];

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

/** The stage a held task stopped before: the one it is at, when no visit of it is under way. */
function heldBefore(task: TaskData): string | undefined {
  const { stage } = task.position;
  if (ENDED.has(task.status) || (task.holds?.length ?? 0) === 0)
    return undefined;
  const last = task.stageVisits.at(-1);
  return last?.stage === stage && last?.endedAt === undefined
    ? undefined
    : stage;
}

/** How the task ended or what holds it, after everything that has a time of its own. */
function lastRows(task: TaskData, now: string): Entry[] {
  const entries: Entry[] = [];
  const since =
    task.statusSince === undefined ? "" : ` · ${ago(task.statusSince, now)}`;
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
  if (task.status === "cancelled")
    entries.push({
      kind: "event",
      id: "cancelled",
      icon: "cross",
      text: `Cancelled${since}`,
    });
  if (task.status === "failed" && task.failureReason !== undefined)
    entries.push({
      kind: "event",
      id: "failed",
      icon: "cross",
      text: task.failureReason,
      fail: true,
    });
  if (task.resolved !== undefined) {
    const { by, at, note, actor } = task.resolved;
    entries.push({
      kind: "resolved",
      id: "resolved",
      by: actor?.name ?? by,
      when: ago(at, now),
      note,
      commit: task.resolved.commit,
    });
  }
  return entries;
}

/**
 * The rows of every source in the order of their times, oldest first; rows of one time stay in the
 * order of the sources. Then how the task ended, and the stages it has not started.
 */
export function entriesOf(
  task: TaskData,
  now: string,
  sources: readonly Source[],
  idle: readonly string[],
): Entry[] {
  const timed = sources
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
    ...timed.flatMap(({ entries }) => entries),
    ...lastRows(task, now),
    ...idle
      .filter((name) => name !== heldBefore(task))
      .map(
        (name): Entry => ({
          kind: "stage",
          id: `idle/${name}`,
          name,
          words: "Not started",
          end: "idle",
        }),
      ),
  ];
}

/** How many of each thing the task took, for the line over a task that completed. */
export function tookWords(task: TaskData): string {
  const stages = new Set(task.stageVisits.map(({ stage }) => stage)).size;
  const gates = (task.answeredGates ?? []).length;
  const workers = new Set(
    task.stageVisits.flatMap(({ worker }) => (worker ? [worker] : [])),
  ).size;
  return [
    plural(stages, "stage"),
    plural(gates, "gate"),
    plural(workers, "worker"),
  ]
    .map((part) => `· ${part}`)
    .join(" ");
}
