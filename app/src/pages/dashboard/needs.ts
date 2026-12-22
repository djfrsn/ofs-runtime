/** What waits for a person, over all factories, as the rows of one table. */
import type { Column, TableRow } from "../../kit/table-order.ts";
import type { Tone } from "../../kit/state-word.tsx";
import { taskAddress } from "../../shell/address.ts";
import type { DashboardData } from "./reads.ts";

export const NEEDS_COLUMNS: readonly Column[] = [
  { id: "task", label: "Task", type: "text" },
  { id: "waits", label: "Waits for", type: "status" },
  { id: "factory", label: "Factory", type: "text", size: "medium" },
  { id: "since", label: "Since", type: "time", size: "medium" },
];

interface Need {
  /** Of the row: a task may both have an open gate and be held. */
  readonly id: string;
  readonly task: string;
  readonly factory: { readonly id: string; readonly name: string };
  readonly name: string | undefined;
  readonly ticket: string | undefined;
  readonly title: string;
  readonly tone: Tone;
  readonly waits: string;
  readonly since: string | undefined;
}

/** What a hold waits for. The server's own sentence names the task and the command first. */
const heldFor = (kind: string, message: string) =>
  kind === "factory-changed"
    ? "the factory's files changed since it started"
    : message;

/** The key people report a task by, or its id, then its name. In one column: two are too narrow. */
const taskWords = ({ ticket, task, name, title }: Need) =>
  [ticket ?? task, name ?? title].filter((word) => word !== "").join(" · ");

const rowOf = (need: Need): TableRow => ({
  id: need.id,
  to: { kind: "inside", path: taskAddress(need.factory.id, need.task) },
  cells: {
    task: { type: "text", text: taskWords(need) },
    waits: { type: "status", tone: need.tone, word: need.waits },
    factory: { type: "text", text: need.factory.name },
    since: { type: "time", at: need.since ?? null },
  },
});

const startOf = ({ since }: Need) => Date.parse(since ?? "") || 0;

/** Newest first; what does not say since when is last. */
export function needsOf({
  gates,
  failed,
  held = [],
}: DashboardData): TableRow[] {
  const needs: Need[] = [
    ...gates.map(({ id, taskId, taskTitle, name, ticket, ...gate }) => ({
      id,
      task: taskId,
      factory: gate.factory,
      name,
      ticket,
      title: taskTitle,
      tone: "warning" as const,
      waits: `Gate ${gate.gate}: ${gate.question}`,
      since: gate.openedAt,
    })),
    ...failed.map(({ id, name, ticket, title, ...task }) => ({
      id: `failed-${id}`,
      task: id,
      factory: task.factory,
      name,
      ticket,
      title,
      tone: "bad" as const,
      waits: `Failed: ${task.failureReason ?? "no reason is recorded"}`,
      since: task.since,
    })),
    ...held.map(({ id, name, ticket, title, ...task }) => ({
      id: `held-${id}`,
      task: id,
      factory: task.factory,
      name,
      ticket,
      title,
      tone: "warning" as const,
      waits: `Held: ${heldFor(task.kind, task.message)}`,
      since: task.since,
    })),
  ];
  return needs.toSorted((a, b) => startOf(b) - startOf(a)).map(rowOf);
}
