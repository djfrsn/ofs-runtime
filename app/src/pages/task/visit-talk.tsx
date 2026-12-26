/**
 * The conversation of a visit, opened in place on its page and, with the same entries, under its
 * worker's line in the timeline (`worker-talk.tsx`): turn by turn what the agent was sent,
 * each thing it did with what came back (`talk-entry.tsx`), what it thought and what it said at the
 * end. The address says whether it is open. All of that is recorded once a turn has ended; until
 * then its calls and its newest thoughts are, and what a running call wrote last.
 */
import { useQuery } from "@tanstack/react-query";
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import { stageName, workerName } from "../../kit/stage-words.ts";
import {
  AgentSaid,
  SaidToAgent,
  TalkCard,
  TalkEntries,
  TalkNote,
} from "../../kit/talk.tsx";
import { Markdown } from "../../markdown.tsx";
import { useServices } from "../../shell/services.ts";
import { plural } from "./event-parts.ts";
import { useAskedThought, useConversation } from "./place.ts";
import type { TaskData } from "./reads.ts";
import { newChoices, TalkChoices } from "./talk-choices.ts";
import { RowEntry } from "./talk-entry.tsx";
import { conversationQuery, type TalkTurnData } from "./talk-reads.ts";
import { newestFailed, type Row, rowsOf } from "./talk-rows.ts";
import { isAtWork, severalIn, turnsOf } from "./visit-kind.ts";
import { useEventText } from "./visit-reads.ts";

interface Entry {
  readonly id: string;
  readonly drawn: ReactNode;
}

const WORDS = {
  prompt: {
    what: "What the agent was sent",
    missing: "is not in the log for this turn",
  },
  reply: {
    what: "What the agent said at the end",
    missing: "is not in the log for this turn",
  },
};

const NOTHING_KEPT = "Nothing was kept of this turn: it did not complete.";

/** A text of a turn that has ended: what the agent was sent, or what it said at the end. */
function TurnText(props: {
  readonly task: string;
  readonly event: string;
  readonly part: "prompt" | "reply";
}) {
  const { task, event, part } = props;
  // A turn of an older log, or one that was cut, has not both.
  const { text, note } = useEventText(
    task,
    event,
    `payload.${part}`,
    true,
    WORDS[part],
  );
  if (text === undefined) return note && <TalkNote text={note} />;
  if (text.trim() === "") return null;
  const Said = part === "prompt" ? SaidToAgent : AgentSaid;
  return (
    <>
      <Said text={text}>
        <Markdown text={text} inCard />
      </Said>
      {note !== undefined && <TalkNote text={note} />}
    </>
  );
}

/** The entries of one turn, oldest first. */
function entriesOf(
  one: TalkTurnData,
  rows: readonly Row[],
  how: {
    readonly task: string;
    readonly newest: string | undefined;
    readonly now: string;
  },
): Entry[] {
  const { turn } = one;
  const { task, newest, now } = how;
  const id = `turn-${turn.seq}`;
  // One that failed before it did anything has neither its texts nor a call to show.
  if (!turn.running && one.event === undefined && rows.length === 0)
    return [{ id: `${id}/note`, drawn: <TalkNote text={NOTHING_KEPT} /> }];
  const text = (event: string, part: "prompt" | "reply"): Entry => ({
    id: `${id}/${part}`,
    drawn: <TurnText task={task} event={event} part={part} />,
  });
  // The texts of a turn are in the event that ends it, and so is what came back in it.
  const ended = turn.endedAt === undefined ? undefined : turn.events.at(-1);
  const waits =
    turn.running &&
    rows.some(
      (row) =>
        row.row === "run" ||
        row.row === "fold" ||
        (row.row === "call" && row.stand === "done"),
    );
  return [
    ...(ended === undefined ? [] : [text(ended, "prompt")]),
    ...(waits
      ? [
          {
            id: `${id}/note`,
            drawn: (
              <TalkNote text="What came back is shown once this turn has ended." />
            ),
          },
        ]
      : []),
    ...rows.map((row) => ({
      id: row.id,
      drawn: <RowEntry row={row} newest={newest} now={now} />,
    })),
    ...(ended === undefined ? [] : [text(ended, "reply")]),
  ];
}

/** The entries of a visit's conversation, in the window they scroll in. */
export function Entries(props: {
  readonly task: TaskData;
  readonly n: number;
  /** The place of its worker, of a visit in which several worked. */
  readonly worker?: number | undefined;
  readonly label: string;
  /** The stage is at work: more is coming. */
  readonly live: boolean;
  readonly now: string;
}) {
  const { task, n, worker, now } = props;
  const { ask } = useServices();
  const where = { factory: task.factory.id, task: task.id };
  const read = useQuery(conversationQuery(ask, where, n, worker));
  // As it was opened: a stage that ends while its end is read does not go back to its start.
  const { thought, reached } = useAskedThought(n, worker);
  // One that waits or is held goes on later: until its end it begins at the newest and follows it.
  // Of several workers only the one that is at work is known to go on.
  const goesOn =
    task.finishedAt === undefined &&
    (worker === undefined || props.live) &&
    task.stageVisits[n - 1]?.endedAt === undefined;
  // The window that follows is the one that can go to an entry.
  const [follows] = useState(goesOn || thought !== undefined);
  const [choices] = useState(newChoices);
  const turns = useMemo(
    () =>
      (read.data?.turns ?? []).map((one) => ({
        one,
        rows: rowsOf(task.id, one, props.live),
      })),
    [read.data, task.id, props.live],
  );
  const newest = newestFailed(turns.flatMap(({ rows }) => rows));
  const entries = turns.flatMap(({ one, rows }) =>
    entriesOf(one, rows, { task: task.id, newest, now }),
  );
  // It is gone to once it is there: the list may still be read, or be of before it.
  const goTo = entries.some(({ id }) => id === thought) ? thought : undefined;
  useEffect(() => {
    if (goTo !== undefined) reached();
  }, [goTo, reached]);
  const note =
    read.isError || read.data === null
      ? "The conversation cannot be read."
      : read.data === undefined
        ? "Loading the conversation…"
        : undefined;
  return (
    <TalkChoices value={choices}>
      <TalkEntries
        label={props.label}
        follows={follows}
        ids={entries.map(({ id }) => id)}
        goTo={goTo}
      >
        {note !== undefined && <TalkNote text={note} />}
        {entries.map(({ id, drawn }) => (
          <Fragment key={id}>{drawn}</Fragment>
        ))}
      </TalkEntries>
    </TalkChoices>
  );
}

interface TalkProps {
  readonly task: TaskData;
  readonly n: number;
  readonly stage: string;
  readonly turns: number;
  /** The stage is at work: more is coming. */
  readonly live: boolean;
  readonly now: string;
}

/** The row of one conversation, which opens it: the visit's, or that of one of its workers. */
function OneTalk(
  props: TalkProps & {
    readonly title: string;
    readonly label: string;
    readonly worker?: number;
  },
) {
  const { live, worker } = props;
  const [open, turn] = useConversation(worker);
  return (
    <TalkCard
      title={props.title}
      says={plural(props.turns, "turn") + (live ? " so far" : "")}
      open={open}
      onTurn={() => turn(!open)}
    >
      <Entries {...props} />
    </TalkCard>
  );
}

/** The conversation of a visit; of one in which several worked one for each, under its name. */
export function VisitTalk(props: TalkProps) {
  const { task, n, stage, live } = props;
  const several = severalIn(task.stageVisits[n - 1]);
  if (several === undefined)
    return (
      <OneTalk
        {...props}
        title="Conversation"
        label={`Conversation of ${stageName(stage)}`}
      />
    );
  return several.map((worker, at) => {
    const title = `Conversation of ${workerName(worker.name, worker.again)}`;
    return (
      <OneTalk
        key={worker.session}
        {...props}
        title={title}
        label={`${title}, ${stageName(stage)}`}
        worker={at + 1}
        turns={turnsOf(task, n, at + 1)}
        live={live && isAtWork(task, worker)}
      />
    );
  });
}
