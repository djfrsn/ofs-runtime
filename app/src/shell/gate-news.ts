/** The toast of a gate that opens while the page is open. */
import { useEffect, useRef } from "react";
import type { OpenGate } from "../data/reads.ts";
import { type ToastMessage, useToast } from "../kit/toast.tsx";
import { pageAddress, taskAddress } from "./address.ts";

/** What a person calls a task: its name, else its ticket, else the first line of its request. */
const nameOf = ({ name, ticket, taskTitle, taskId }: OpenGate) =>
  name ?? ticket ?? (taskTitle.trim() || taskId);

/**
 * One toast for the gates that opened together: it names the task of one, and counts several. Theirs
 * is the Inbox of `here` when one of them is there, else of the first.
 */
export function gateNews(
  gates: readonly OpenGate[],
  here: string | undefined,
): ToastMessage | undefined {
  const [first] = gates;
  if (first === undefined) return undefined;
  if (gates.length === 1)
    return {
      state: "warn",
      title: `A gate is open: ${nameOf(first)}`,
      link: {
        text: "Open the task",
        to: {
          kind: "inside",
          path: taskAddress(first.factory.id, first.taskId),
        },
      },
    };
  const at = gates.find(({ factory }) => factory.id === here) ?? first;
  const names = new Map(gates.map(({ factory: { id, name } }) => [id, name]));
  return {
    state: "warn",
    title: `${gates.length} gates are open`,
    // The Inbox is of one factory: said where it does not hold all of them.
    description: names.size > 1 ? `In ${[...names.values()].join(", ")}` : "",
    link: {
      text: "Open the Inbox",
      to: { kind: "inside", path: pageAddress(at.factory.id, "inbox") },
    },
  };
}

/** Shows it. The gates that were open when the page was opened are no news. */
export function useGateNews(
  gates: readonly OpenGate[] | undefined,
  here: string | undefined,
): void {
  const show = useToast();
  const known = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (gates === undefined) return;
    const before = known.current;
    known.current = new Set(gates.map(({ id }) => id));
    if (before === null) return;
    const news = gateNews(
      gates.filter(({ id }) => !before.has(id)),
      here,
    );
    if (news !== undefined) show(news);
  }, [gates, here, show]);
}
