/** What waits for a person, over all factories, as the rows of one list. */
import type { LinkRow } from "../../kit/link-list.tsx";
import { taskAddress } from "../../shell/address.ts";
import type { DashboardData } from "./reads.ts";

interface Named {
  readonly factory: { readonly id: string; readonly name: string };
  readonly name?: string | undefined;
  readonly ticket?: string | undefined;
  readonly title: string;
}

/** What a hold waits for. The server's own sentence names the task and the command first. */
const heldFor = (kind: string, message: string) =>
  kind === "factory-changed"
    ? "the factory's files changed since it started"
    : message;

/** What every row has: the task, by the key people report it by, or its id, then its name. */
function taskOf(id: string, { factory, name, ticket, title }: Named) {
  const words = [ticket ?? id, name ?? title].filter((word) => word !== "");
  return {
    to: { kind: "inside", path: taskAddress(factory.id, id) },
    text: words.join(" · "),
    of: factory.name,
  } as const;
}

const startOf = ({ at }: LinkRow) => Date.parse(at ?? "") || 0;

/**
 * Newest first; what does not say since when is last. The id of a row is not that of its task: a
 * task may both have an open gate and be held.
 */
export function needsOf({
  gates,
  failed,
  held = [],
}: DashboardData): LinkRow[] {
  const rows: LinkRow[] = [
    ...gates.map((gate) => ({
      ...taskOf(gate.taskId, { ...gate, title: gate.taskTitle }),
      id: gate.id,
      state: "warn" as const,
      word: "Waiting on you",
      detail: `Gate ${gate.gate}: ${gate.question}`,
      place: gate.stage,
      at: gate.openedAt,
      action: "Review gate",
    })),
    // The overview names the stage of a gate only.
    ...failed.map((task) => ({
      ...taskOf(task.id, task),
      id: `failed-${task.id}`,
      state: "fail" as const,
      word: "Failed",
      detail: task.failureReason ?? "no reason is recorded",
      at: task.since ?? null,
      action: "Retry",
    })),
    ...held.map((task) => ({
      ...taskOf(task.id, task),
      id: `held-${task.id}`,
      state: "held" as const,
      word: "Held",
      detail: heldFor(task.kind, task.message),
      at: task.since ?? null,
      action: "Review change",
    })),
  ];
  return rows.toSorted((a, b) => startOf(b) - startOf(a));
}
