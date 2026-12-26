/**
 * A thought of an agent as a row of its conversation (`talk-entry.tsx`): its words, read once it is
 * in sight, its time, which counts while the agent is at it, and its JSON.
 */
import { type ReactNode, useMemo, useRef, useState } from "react";
import { ResultNote, ResultText } from "../../kit/result.tsx";
import { useSeen } from "../../kit/seen.ts";
import { Thought } from "../../kit/thought.tsx";
import { Markdown } from "../../markdown.tsx";
import { useClockTime } from "../../shell/clock.ts";
import { useShows } from "./talk-choices.ts";
import { useContents, WINDOW } from "./talk-reads.ts";
import type { ThoughtRow } from "./talk-rows.ts";
import { between, durationText } from "./words.ts";

/** Longer than anybody thinks: it is drawn as text, without its form. */
const LONG_THOUGHT = 60_000;

/** The words of a thought, and why a part of them is not there. */
function useThought(row: ThoughtRow, seen: boolean) {
  const reads = useContents(
    row.of,
    row.entries.flatMap(({ text }) => text ?? []),
    seen,
  );
  const read = reads.every((one) => one !== undefined);
  const text = [
    ...reads.flatMap((one) =>
      one !== undefined && "text" in one ? one.text : [],
    ),
    ...row.entries.flatMap(({ newest }) => newest ?? []),
  ]
    .filter((one) => one.trim() !== "")
    .join("\n\n");
  // Once its turn has ended the whole of it is read: until it is there, what was there stays.
  const [last, keep] = useState(text);
  if (read && last !== text) keep(text);
  const notes = reads.flatMap((one) =>
    one !== undefined && "note" in one ? one.note : [],
  );
  return { text: read ? text : last, read, notes: [...new Set(notes)] };
}

function JsonOfThought(props: {
  readonly row: ThoughtRow;
  readonly text: string;
}) {
  const { entries } = props.row;
  const [first] = entries;
  const said = {
    type: "thinking",
    at: first?.at,
    endedAt: entries.at(-1)?.endedAt,
    summary: first?.summary,
    text: props.text,
  };
  return <ResultText label="JSON" text={JSON.stringify(said, null, 2)} mono />;
}

/** The time of a thought the agent is at, with that of those before it in the same row. */
const Counting = (props: {
  readonly ms: number;
  readonly since: string;
  readonly now: string;
}) => durationText(props.ms + between(props.since, useClockTime(props.now)));

function timeOf({ ms, since }: ThoughtRow, now: string): ReactNode {
  if (since !== undefined)
    return <Counting ms={ms ?? 0} since={since} now={now} />;
  return ms === undefined ? undefined : durationText(ms);
}

export function ThoughtEntry(props: {
  readonly row: ThoughtRow;
  readonly now: string;
}) {
  const { row, now } = props;
  const element = useRef<HTMLLIElement>(null);
  const seen = useSeen(element, WINDOW);
  const { text, read, notes } = useThought(row, seen);
  const names = useMemo(() => [row.id], [row.id]);
  const { shows, json } = useShows(names, false);
  return (
    <Thought
      ref={element}
      id={row.id}
      time={timeOf(row, now)}
      now={row.now}
      waits={row.now && text === ""}
      summary={row.entries.some(({ summary }) => summary === true)}
      json={json}
      body={shows === "json" && <JsonOfThought row={row} text={text} />}
    >
      {text === "" && !read && <ResultNote text="Loading the thought…" />}
      {text !== "" &&
        (text.length > LONG_THOUGHT ? (
          <ResultText label="Thought" text={text} />
        ) : (
          <Markdown text={text} inCard />
        ))}
      {notes.map((note) => (
        <ResultNote key={note} text={note} />
      ))}
    </Thought>
  );
}
