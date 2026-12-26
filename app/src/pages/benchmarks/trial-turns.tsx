/**
 * The conversation of a trial's agent, turn by turn, in the rows the conversation of a task has: what
 * it was sent, what it did and what it said. Each text and the calls are read when they are asked
 * for, a piece at a time.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ActivityNote,
  ActivityQuote,
  ActivityRow,
  ActivityRows,
  ActivityShows,
  ActivityText,
  ShowButton,
  type Word,
} from "../../kit/activity.tsx";
import { CallsBefore, CallsLine } from "../../kit/activity-live.tsx";
import { Button } from "../../kit/button.tsx";
import { useServices } from "../../shell/services.ts";
import { callWords } from "../task/call-words.ts";
import { clockText } from "../task/event-words.ts";
import { countWords, durationWords } from "./figures.ts";
import {
  type TextPart,
  trialCallsQuery,
  type TrialKept,
  type TrialPlace,
  trialTextQuery,
  type TrialTurn,
} from "./trial-reads.ts";

const characters = (count: number) => count.toLocaleString("en-US");

/** A long text of the trial from its beginning, with the way to what comes after. */
export function LongText(props: {
  readonly place: TrialPlace;
  readonly part: TextPart;
  readonly turn?: number;
  /** What it is: its accessible name. */
  readonly label: string;
}) {
  const { place, part, turn, label } = props;
  const { ask } = useServices();
  const read = useInfiniteQuery(trialTextQuery(ask, place, part, turn));
  const pieces = read.data?.pages ?? [];
  const rest = pieces.at(-1)?.rest;
  if (read.data === undefined)
    return (
      <ActivityText
        label={label}
        text={undefined}
        note={read.isError ? "It could not be read." : "Reading it."}
      />
    );
  if (pieces.some((piece) => piece === null))
    return <ActivityText label={label} text={undefined} note="It is gone." />;
  return (
    <>
      <ActivityText
        label={label}
        text={pieces.map((piece) => piece?.text ?? "").join("")}
      />
      {rest !== undefined && (
        <ActivityShows>
          <Button
            look="link"
            loading={read.isFetchingNextPage}
            loadingLabel="Reading"
            onClick={() => void read.fetchNextPage()}
          >
            Show more of it: {characters(rest.characters)} characters left
          </Button>
          {read.isFetchNextPageError && (
            <span role="status">The rest could not be read. Try again.</span>
          )}
        </ActivityShows>
      )}
    </>
  );
}

/** The calls of a turn, once they are asked for. */
function Calls(props: {
  readonly place: TrialPlace;
  readonly turn: TrialTurn;
}) {
  const { place, turn } = props;
  const { ask } = useServices();
  const read = useInfiniteQuery(trialCallsQuery(ask, place, turn.n));
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  if (read.data === undefined)
    return (
      <CallsBefore
        text={
          read.isError ? "The calls could not be read." : "Reading the calls."
        }
      />
    );
  const { pages } = read.data;
  const rest = pages.at(-1)?.rest;
  return (
    <>
      {pages
        .flatMap((page) => page?.calls ?? [])
        .map((call) => {
          const { icon, words, denied, took } = callWords(call);
          return (
            <ActivityRow
              key={call.n}
              id={`turn-${turn.n}-call-${call.n}`}
              time={clockText(call.at)}
              at={call.at}
              icon={icon}
              tone={denied || call.status === "failed" ? "fail" : "plain"}
              words={words}
              line={{
                open: open.has(call.n),
                onOpen: (shown) => {
                  const next = new Set(open);
                  if (shown) next.add(call.n);
                  else next.delete(call.n);
                  setOpen(next);
                },
                title: "Show all of it",
              }}
              end={took}
            />
          );
        })}
      {rest !== undefined && (
        <CallsBefore
          text={
            read.isFetchingNextPage
              ? "Reading the calls."
              : `Show more: ${countWords(rest.calls, "call")} left`
          }
          {...(!read.isFetchingNextPage && {
            onShow: () => void read.fetchNextPage(),
          })}
        />
      )}
    </>
  );
}

const PARTS = [
  ["prompt", "what it was sent"],
  ["earlier", "what it was given of earlier turns"],
  ["reply", "its reply"],
] as const;

const wordsOf = ({ n, stage, harness, model }: TrialTurn): Word[] => [
  { strong: `Turn ${n}` },
  ...(stage === undefined ? [] : [{ text: " of " }, { stage }]),
  ...(harness === undefined && model === undefined ? [] : [{ text: " with " }]),
  ...(harness === undefined ? [] : [{ code: harness }]),
  ...(harness === undefined || model === undefined ? [] : [{ text: " " }]),
  ...(model === undefined ? [] : [{ model }]),
];

function Turn(props: { readonly place: TrialPlace; readonly turn: TrialTurn }) {
  const { place, turn } = props;
  const [shown, setShown] = useState<TextPart>();
  const [calls, setCalls] = useState(false);
  const { n, startedAt, endedAt, said, error } = turn;
  return (
    <>
      <ActivityRow
        id={`turn-${n}`}
        time={clockText(startedAt)}
        at={startedAt}
        icon="worker"
        tone={error === undefined ? "plain" : "fail"}
        words={wordsOf(turn)}
        end={durationWords(startedAt, endedAt)}
      >
        {error !== undefined && <ActivityQuote text={error} />}
        {said !== undefined && shown !== "reply" && (
          <ActivityQuote text={said} />
        )}
        <ActivityShows>
          {PARTS.flatMap(([part, words]) => {
            const length = turn[part];
            if (length === undefined) return [];
            const open = shown === part;
            return [
              <ShowButton
                key={part}
                text={`${open ? "Hide" : "Show"} ${words} (${characters(length)} characters)`}
                shown={open}
                onClick={() => setShown(open ? undefined : part)}
              />,
            ];
          })}
        </ActivityShows>
        {PARTS.map(
          ([part, words]) =>
            shown === part && (
              <LongText
                key={part}
                place={place}
                part={part}
                turn={n}
                label={`Turn ${n}: ${words}`}
              />
            ),
        )}
      </ActivityRow>
      {turn.calls > 0 && (
        <CallsLine
          text={countWords(turn.calls, "tool call")}
          of={`in turn ${n}`}
          open={calls}
          onOpen={setCalls}
        />
      )}
      {calls && <Calls place={place} turn={turn} />}
    </>
  );
}

export const Conversation = (props: {
  readonly place: TrialPlace;
  readonly kept: TrialKept;
}) =>
  props.kept.turns.length === 0 ? (
    <ActivityNote
      text={props.kept.noTurn ?? "The trial kept no turn of its agent."}
    />
  ) : (
    <ActivityRows label="Turns of the agent">
      {props.kept.turns.map((turn) => (
        <Turn key={turn.n} place={props.place} turn={turn} />
      ))}
    </ActivityRows>
  );
