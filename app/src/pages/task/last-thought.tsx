/**
 * The newest thought of the agent of a stage that runs, quoted in the opened stage of the timeline
 * and in the summary of the stage's page. A press opens the conversation there, in place, and in the
 * timeline it is not drawn while that is open. It is read from the conversation of the visit, so it
 * follows the live stream as that does. Draw it only while the stage runs: its outcome comes then.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { firstWords } from "../../kit/first-words.ts";
import { LastThought } from "../../kit/last-thought.tsx";
import { useServices } from "../../shell/services.ts";
import {
  talkOf,
  taskPlaceAddress,
  useAskedThought,
  useTalks,
} from "./place.ts";
import type { TaskData } from "./reads.ts";
import { endOfVisit } from "./rows.ts";
import {
  conversationQuery,
  type TalkTurnData,
  type ThoughtData,
  useContents,
} from "./talk-reads.ts";
import { rowsOf, type ThoughtRow } from "./talk-rows.ts";

/** More than two lines hold on the widest page. */
const MOST = 600;

interface Newest {
  /** Its row in the conversation. */
  readonly row: ThoughtRow;
  /** The last thought in that row that has words. */
  readonly entry: ThoughtData;
  /** The place of the worker that thought it among those of the visit. */
  readonly worker: number;
}

const hasWords = ({ newest, text }: ThoughtData) =>
  newest === undefined
    ? text !== undefined && text.notKept === undefined
    : firstWords(newest) !== "";

/** Of the stage's own agent: what a helper agent thought is inside the row of a call. */
function newestIn(
  task: string,
  turns: readonly TalkTurnData[],
): Newest | undefined {
  const several = turns.some(({ worker }) => worker !== undefined);
  // Among several, a turn that is of none of them is in no conversation the page can open.
  const asked = turns.filter(({ worker }) => !several || worker !== undefined);
  for (const turn of asked.toReversed())
    for (const row of rowsOf(task, turn, true).toReversed()) {
      if (row.row !== "thought") continue;
      const entry = row.entries.findLast(hasWords);
      if (entry !== undefined) return { row, entry, worker: turn.worker ?? 1 };
    }
  return undefined;
}

/** Its first words; those of the one before it while they are being read. */
function useWords(task: string, newest: Newest | undefined) {
  const entry = newest?.entry;
  const [read] = useContents(
    newest?.row.of ?? { task, event: undefined },
    entry?.text === undefined ? [] : [entry.text],
    true,
  );
  const text =
    entry?.newest ??
    (read !== undefined && "text" in read ? read.text : undefined);
  const words = text === undefined ? "" : firstWords(text, MOST);
  const [last, keep] = useState(words);
  if (words !== "" && words !== last) keep(words);
  return entry === undefined ? "" : words || last;
}

/** Nothing where the agent has not thought. */
export function LastThoughtOf(props: {
  readonly task: TaskData;
  /** The place of the visit among the task's, from 1. */
  readonly n: number;
  /** It stands on the visit's own page, and else in the timeline. */
  readonly here?: boolean;
}) {
  const { task, n, here = false } = props;
  const { ask } = useServices();
  const { talks, turn } = useTalks();
  const factory = task.factory.id;
  const { data } = useQuery(
    conversationQuery(ask, { factory, task: task.id }, n),
  );
  const newest = useMemo(
    () => newestIn(task.id, data?.turns ?? []),
    [task.id, data],
  );
  const text = useWords(task.id, newest);
  const { open } = useAskedThought(n, newest?.worker);
  if (newest === undefined || text === "") return null;
  // It is in sight in the conversation then.
  const talk = talkOf(n, newest.worker);
  if (!here && talks.includes(talk)) return null;
  const thought = newest.row.id;
  return (
    <LastThought
      text={text}
      to={taskPlaceAddress(factory, task.id, {
        ...(here
          ? { stage: n, conversations: [newest.worker] }
          : { talks: [talk] }),
        thought,
      })}
      onClick={(event) => {
        // One that is to open elsewhere is left to the browser.
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        if (event.altKey) return;
        event.preventDefault();
        if (here) open(thought);
        else turn([talk], true, thought);
      }}
    />
  );
}

/**
 * The same of any visit, drawn while it runs. Nothing else is asked of the visit: how many turns it
 * had and on which model is recorded only once its first turn has ended.
 */
export const RunningThought = (props: {
  readonly task: TaskData;
  readonly n: number;
  readonly now: string;
}) =>
  endOfVisit(props.task, props.n, props.now) === "run" && (
    <LastThoughtOf task={props.task} n={props.n} />
  );
