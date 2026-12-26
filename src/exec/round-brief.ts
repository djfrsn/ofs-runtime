/**
 * What the agents of a later round are told (docs/execution.md, "Rounds"): why the task was opened
 * again and, in short, what the round before did. It goes with the task's request, so the worker,
 * the reviewers and whoever chooses an edge all read it, and it is made from the log each time.
 */
import { taskDelivery } from "../deliver/state.js";
import { isObject, isString } from "../load/json.js";
import type { Json } from "../model/types.js";
import { earlierReviews, reviewStagesOf } from "../review/rounds.js";
import type { EventOf, OfsEvent } from "./events.js";
import { roundEvents } from "./rounds.js";
import type { Store, TaskRecord } from "./store.js";

/** Most characters of what the round before said it did. */
const MAX_SUMMARY = 2000;
/** Most characters of one finding. */
const MAX_FINDING = 300;
/** Most findings, commits and earlier rounds that are listed: the newest. */
const MAX_LISTED = 10;

const cut = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** What a stage said of its work: its `summary`, else all it gave. */
function saidOf(outputs: Json): string {
  const summary = isObject(outputs) ? outputs["summary"] : undefined;
  return isString(summary) ? summary : JSON.stringify(outputs);
}

/** The newest of `items`, one line each, under `title`; nothing for none. */
function listed(title: string, items: readonly string[]): string[] {
  if (items.length === 0) return [];
  const left = items.length - MAX_LISTED;
  return [
    `${title}:`,
    ...(left > 0 ? [`- (${left} older ones are left out)`] : []),
    ...items.slice(-MAX_LISTED).map((item) => `- ${item}`),
    "",
  ];
}

/** The stage that made the change last, and what it gave. */
function lastWork(
  events: readonly OfsEvent[],
): EventOf<"output.accepted"> | undefined {
  const by = events.findLast((e) => e.type === "workspace.committed")?.stage;
  return events.findLast(
    (e): e is EventOf<"output.accepted"> =>
      e.type === "output.accepted" && (by === undefined || e.stage === by),
  );
}

/** What each review stage found in its last review. */
function findings(events: readonly OfsEvent[]): string[] {
  return reviewStagesOf(events).flatMap((stage) =>
    (
      earlierReviews(events, stage, Number.POSITIVE_INFINITY).at(-1)
        ?.findings ?? []
    ).map(
      (f) =>
        `${f.file}:${f.line} (${f.severity}): ${cut(oneLine(f.description), MAX_FINDING)}`,
    ),
  );
}

/** What the round of `events` did, `opened` being the event that began the next one. */
function didBefore(
  events: readonly OfsEvent[],
  opened: EventOf<"task.reopened">["payload"],
): string[] {
  const work = lastWork(events);
  const pull = taskDelivery(events);
  const commits = events.flatMap((e) =>
    e.type === "workspace.committed"
      ? [`${e.payload.commit.slice(0, 12)} ${e.payload.subject}`]
      : [],
  );
  const why = opened.previousFailure;
  return [
    `### What round ${opened.round - 1} did`,
    `It ended as ${opened.ended}${why === undefined ? "" : `: ${oneLine(cut(why, MAX_SUMMARY))}`}.${pull === undefined ? "" : ` Its pull request: ${pull.url}`}`,
    "",
    ...(work === undefined
      ? []
      : [
          `What stage ${work.stage ?? "?"} said of its work:`,
          cut(saidOf(work.payload.outputs), MAX_SUMMARY),
          "",
        ]),
    ...listed("What its last review found", findings(events)),
    ...listed("Its commits", commits),
  ];
}

/** The section on the round the task is in; undefined in its first. */
function roundSection(events: readonly OfsEvent[]): string | undefined {
  const [opened] = roundEvents(events);
  if (opened?.type !== "task.reopened") return undefined;
  const { round, reason, check, from, branch } = opened.payload;
  const older = events.flatMap((e) =>
    e.type === "task.reopened" && e.seq < opened.seq
      ? [
          `round ${e.payload.round}: ${cut(oneLine(e.payload.reason), MAX_FINDING)}`,
        ]
      : [],
  );
  const before = roundEvents(events.filter((e) => e.seq < opened.seq));
  return [
    `## Round ${round} of this task`,
    `The task had ended and was opened again. Everything from stage ${from} on runs again, for this reason:`,
    "",
    reason,
    ...(check === undefined
      ? []
      : [
          "",
          `The check that failed: ${check.name}${check.url === undefined ? "" : ` (${check.url})`}`,
        ]),
    "",
    branch === undefined
      ? "The work goes on in the branch it was in, which holds what was done before."
      : `The change of the round before has landed. The work goes on in a new branch, ${branch}, from the newest commit of the branch it landed on, which holds that change; the round makes a new pull request.`,
    "",
    ...listed("Why the earlier rounds began", older),
    ...didBefore(before, opened.payload),
  ]
    .join("\n")
    .trimEnd();
}

/** The task as its agents are to read it: the request, and what they are told of a later round. */
export function withRound(store: Store, task: TaskRecord): TaskRecord {
  if (store.eventsOf(task.id, ["task.reopened"]).length === 0) return task;
  const section = roundSection(store.events(task.id));
  return section === undefined
    ? task
    : { ...task, request: `${task.request}\n\n${section}` };
}
