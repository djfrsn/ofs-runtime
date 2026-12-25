/**
 * The question a task waits on, for the box at the foot of its page: whether there is one, whose
 * answer it waits for, and the way to its form.
 */
import { useQuery } from "@tanstack/react-query";
import { gateRightsQuery, sessionQuery } from "../../data/acts.ts";
import type { Cover } from "../../kit/reply-cover.tsx";
import { toStart } from "../../kit/scroller.ts";
import { useServices } from "../../shell/services.ts";
import type { OpenGateData, TaskData } from "./reads.ts";

/** The id of a gate's card in the page. */
export const questionId = (gate: OpenGateData) => `question-${gate.id}`;

/** The first open gate as the page has them, oldest first. What holds a task or ended it asks nothing. */
const firstOf = ({ openGates, holds = [], finishedAt }: TaskData) =>
  holds.length > 0 || finishedAt !== undefined
    ? undefined
    : openGates.toSorted(
        (a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt),
      )[0];

/**
 * Brings the gate's card into view, with the focus on the chosen answer, on the note without one,
 * or, on a card that has neither (`stopped.tsx`), on the way to every answer: never on a button that
 * gives one, which the next key would press.
 */
export function goTo(gate: OpenGateData) {
  const card = document.getElementById(questionId(gate));
  if (card !== null) toStart(card);
  const field =
    card?.querySelector<HTMLElement>("fieldset input:checked, textarea") ??
    card?.querySelector<HTMLElement>('[data-look="link"]');
  field?.focus({ focusVisible: true });
}

/**
 * What lies over the box of a reply while a gate is open. It says "your answer" only to a person
 * who may give it here, and not while a delegate is at it; else that an answer is waited for.
 */
export function useQuestion(
  task: TaskData,
  /** Opens the view of the task the question is in. */
  toTimeline: () => void,
): Cover | undefined {
  const { ask } = useServices();
  const gate = firstOf(task);
  const rights = useQuery({
    ...gateRightsQuery(ask, task.factory.id, task.id, gate?.id ?? ""),
    enabled: gate !== undefined,
  });
  const session = useQuery(sessionQuery(ask));
  if (gate === undefined) return undefined;
  const { note } = gate;
  const yours =
    rights.data?.may === true &&
    session.data?.acts.kind === "person" &&
    (note?.delegate === undefined || note.stale);
  return {
    text: `This task is waiting for ${yours ? "your" : "an"} answer`,
    way: "Go to the question",
    onGo: () => {
      toTimeline();
      goTo(gate);
    },
  };
}
