/** What waits for a person, over all factories, as the rows of one list. */
import type { LinkRow } from "../../kit/link-list.tsx";
import { type NamedPullData, shownPull } from "../../data/pulls.ts";
import { startWord } from "../../data/start.ts";
import { taskAddress } from "../../shell/address.ts";
import type { DashboardData } from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

type Task = DashboardData["failed"][number];

/** A row of the Inbox; that of a failed task says which one its button retries. */
export interface NeedRow extends LinkRow {
  readonly failed?: Pick<Task, "id" | "factory">;
}

interface Named {
  readonly factory: { readonly id: string; readonly name: string };
  readonly name?: string | undefined;
  readonly ticket?: string | undefined;
  readonly title: string;
  readonly startedBy?: Task["startedBy"];
  readonly pull?: NamedPullData | undefined;
}

/** What a hold waits for. The server's own sentence names the task and the command first. */
const heldFor = (kind: string, message: string) =>
  kind === "factory-changed"
    ? "the factory's files changed since it started"
    : message;

/** Why it failed, and the identifier of the stage its state names in words. */
function failedFor({ stage, failureReason }: Task): string {
  const why = failureReason ?? "no reason is recorded";
  return stage === undefined ? why : `${why} · stage ${stage}`;
}

/**
 * What every row has. The task goes by its name alone, or by the key people report it by, or by the
 * first line of its request; the name, the key and the id are all in the title.
 */
function taskOf(id: string, task: Named, now: string) {
  const { factory, name, ticket, title } = task;
  const text = [name, ticket, title, id].find((word) => word) ?? id;
  return {
    to: { kind: "inside", path: taskAddress(factory.id, id) },
    text,
    title: [...new Set([text, ticket, id])].filter((word) => word).join(" · "),
    start: startWord(task.startedBy),
    pull: shownPull(task.pull, now),
    of: factory.name,
  } as const;
}

const whose = (task: { factory: { id: string }; id: string }) =>
  `${task.factory.id}/${task.id}`;

const startOf = ({ at }: LinkRow) => Date.parse(at ?? "") || 0;

/**
 * The open gates, the failed tasks nobody has finished by hand, and the held tasks. Newest first;
 * what does not say since when is last. The id of a row is not that of its task: a
 * task may both have an open gate and be held.
 */
export function needsOf({
  now,
  gates,
  failed,
  held = [],
  looksFinished,
}: DashboardData): NeedRow[] {
  // Asked about once: as one that looks finished (`looks-finished.tsx`).
  const asked = new Set(looksFinished.map(whose));
  const rows: NeedRow[] = [
    ...gates.map((gate) => ({
      ...taskOf(gate.taskId, { ...gate, title: gate.taskTitle }, now),
      id: gate.id,
      state: "warn" as const,
      word: "Waiting on you",
      detail: `Gate ${gate.gate}: ${gate.question}`,
      place: { text: stageName(gate.stage), detail: gate.stage },
      at: gate.openedAt,
      action: "Review gate",
    })),
    // The stage is in the state's own words, so it has no chip beside them. A failed task that
    // a person finished by hand waits on nobody: it is on the Tasks page, as "Failed, resolved".
    ...failed
      .filter((task) => task.resolved === undefined && !asked.has(whose(task)))
      .map((task) => ({
        ...taskOf(task.id, task, now),
        id: `failed-${task.id}`,
        state: "fail" as const,
        word:
          task.stage === undefined
            ? "Failed"
            : `Failed at ${stageName(task.stage)}`,
        detail: failedFor(task),
        at: task.since ?? null,
        action: "Retry",
        failed: task,
      })),
    ...held.map((task) => ({
      ...taskOf(task.id, task, now),
      id: `held-${task.id}`,
      state: "held" as const,
      word: "Held",
      detail: heldFor(task.kind, task.message),
      place:
        task.stage === undefined
          ? undefined
          : { text: stageName(task.stage), detail: task.stage },
      at: task.since ?? null,
      action: "Review change",
    })),
  ];
  return rows.toSorted((a, b) => startOf(b) - startOf(a));
}
