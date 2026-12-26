/**
 * The conversation of a visit, opened in place on its page: turn by turn what the agent was sent,
 * each thing it did and what it said at the end, as the log has them. The address says whether it
 * is open. What was sent and said is in the log once a turn has ended; until then its calls are.
 */
import { useQueries } from "@tanstack/react-query";
import { createElement, Fragment, type ReactNode, useState } from "react";
import type { Word } from "../../kit/activity.tsx";
import {
  AgentDid,
  AgentSaid,
  SaidToAgent,
  TalkCard,
  TalkEntries,
  TalkNote,
} from "../../kit/talk.tsx";
import { Markdown } from "../../markdown.tsx";
import { useClockTime } from "../../shell/clock.ts";
import { useServices } from "../../shell/services.ts";
import { type CallData, callsQuery } from "./activity-reads.ts";
import { callWords } from "./call-words.ts";
import { plural } from "./event-parts.ts";
import { useConversation } from "./place.ts";
import type { TaskData } from "./reads.ts";
import { useVisitUnits } from "./visit-data.ts";
import { useEventText } from "./visit-reads.ts";
import { stageName } from "../../kit/stage-words.ts";
import { between, durationText } from "./words.ts";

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

const wordOf = (word: Word): ReactNode =>
  "code" in word ? <code>{word.code}</code> : Object.values(word).join("");

function Call({ call }: { readonly call: CallData }) {
  const { icon, words, denied, what, took } = callWords(call);
  if (denied)
    return (
      <AgentDid icon="lock" tone="denied" title={what}>
        Not allowed: <code>{what}</code>
        {call.reason !== undefined && ` · ${call.reason}`}
      </AgentDid>
    );
  return (
    <AgentDid icon={icon} title={what} end={took}>
      {createElement(Fragment, undefined, ...words.map(wordOf))}
    </AgentDid>
  );
}

/** The call that is under way, and for how long it has been. */
function CallNow({
  call,
  now,
}: {
  readonly call: CallData;
  readonly now: string;
}) {
  const clock = useClockTime(now);
  const { icon, what } = callWords(call);
  return (
    <AgentDid
      icon={icon}
      tone="now"
      title={what}
      end={
        call.at === undefined
          ? undefined
          : durationText(between(call.at, clock))
      }
    >
      Running <code>{what}</code>
    </AgentDid>
  );
}

/** The turns of the visit with the calls of each, or why there are none. */
function useTalk(task: TaskData, n: number) {
  const { ask } = useServices();
  const { units, failed, read } = useVisitUnits(task, n, "turns", true);
  const turns = units.flatMap((unit) => ("turn" in unit ? [unit.turn] : []));
  const calls = useQueries({
    queries: turns.map((turn) => ({
      ...callsQuery(ask, { factory: task.factory.id, task: task.id }, n, {
        turn: turn.seq,
        from: 0,
        to: turn.calls,
      }),
      enabled: turn.calls > 0,
      // The calls that are listed stay while more of the same turn are read.
      placeholderData: (
        before: { calls: CallData[]; of: number } | null | undefined,
      ) => (before?.calls[0]?.turn === turn.seq ? before : undefined),
    })),
  });
  return {
    turns: turns.map((turn, at) => ({ turn, read: calls[at] })),
    note: failed
      ? "The conversation cannot be read."
      : read === undefined
        ? "Loading the conversation…"
        : undefined,
  };
}

type OneTurn = ReturnType<typeof useTalk>["turns"][number];

/** What is said in the place of calls that are not listed. */
function aboutCalls({ turn, read }: OneTurn): string | undefined {
  if (turn.calls === 0) return undefined;
  const [first] = read?.data?.calls ?? [];
  if (first !== undefined)
    return first.n === 1
      ? undefined
      : `${plural(first.n - 1, "tool call")} before these are not listed.`;
  return read?.isError === true || read?.data === null
    ? `${plural(turn.calls, "tool call")}, which cannot be read.`
    : "Loading the tool calls…";
}

/** The entries of one turn, oldest first. */
function entriesOf(
  task: TaskData,
  { turn, read }: OneTurn,
  now: string,
  live: boolean,
): Entry[] {
  const id = `turn-${turn.seq}`;
  const text = (event: string, part: "prompt" | "reply"): Entry => ({
    id: `${id}/${part}`,
    drawn: <TurnText task={task.id} event={event} part={part} />,
  });
  // The texts of a turn are in the event that ends it.
  const ended = turn.endedAt === undefined ? undefined : turn.events.at(-1);
  const calls = read?.data?.calls ?? [];
  const said = aboutCalls({ turn, read });
  // The call that is under way is the last of a turn that is.
  const newest = live && turn.running ? calls.at(-1) : undefined;
  const underWay = newest?.endedAt === undefined ? newest : undefined;
  return [
    ...(ended === undefined ? [] : [text(ended, "prompt")]),
    ...(said === undefined
      ? []
      : [{ id: `${id}/note`, drawn: <TalkNote text={said} /> }]),
    ...calls.map((call) => ({
      id: `${id}/${call.n}`,
      drawn:
        call === underWay ? (
          <CallNow call={call} now={now} />
        ) : (
          <Call call={call} />
        ),
    })),
    ...(ended === undefined ? [] : [text(ended, "reply")]),
  ];
}

function Entries(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly label: string;
  readonly live: boolean;
  readonly now: string;
}) {
  const { task, n, now } = props;
  const { turns, note } = useTalk(task, n);
  // As it was opened: a stage that ends while its end is read does not go back to its start.
  const [follows] = useState(props.live);
  const entries = turns.flatMap((one) => entriesOf(task, one, now, props.live));
  return (
    <TalkEntries
      label={props.label}
      follows={follows}
      ids={entries.map(({ id }) => id)}
    >
      {note !== undefined && <TalkNote text={note} />}
      {entries.map(({ id, drawn }) => (
        <Fragment key={id}>{drawn}</Fragment>
      ))}
    </TalkEntries>
  );
}

export function VisitTalk(props: {
  readonly task: TaskData;
  readonly n: number;
  readonly stage: string;
  readonly turns: number;
  /** The stage is at work: more is coming. */
  readonly live: boolean;
  readonly now: string;
}) {
  const [open, turn] = useConversation();
  const { stage, live } = props;
  return (
    <TalkCard
      title="Conversation"
      says={plural(props.turns, "turn") + (live ? " so far" : "")}
      open={open}
      onTurn={() => turn(!open)}
    >
      <Entries {...props} label={`Conversation of ${stageName(stage)}`} />
    </TalkCard>
  );
}
