/**
 * The entries of a conversation as they are drawn: each call one line that is closed, but for the
 * newest one that failed and one that runs and writes; several of one kind, or between two thoughts,
 * as one line; a helper agent as one line with its own conversation inside; a thought and what was
 * said as text.
 */
import { Fragment, type ReactNode, useMemo, useRef } from "react";
import {
  EntryList,
  EntryRow,
  type EntryTone,
  EntryWhy,
} from "../../kit/entry-row.tsx";
import { ResultNote, ResultText, ResultTodos } from "../../kit/result.tsx";
import { useSeen } from "../../kit/seen.ts";
import { AgentSaid, SaidToAgent, TalkNote } from "../../kit/talk.tsx";
import { Markdown } from "../../markdown.tsx";
import { useClockTime } from "../../shell/clock.ts";
import { plural } from "./event-parts.ts";
import { asRecorded, askedFor, todosOf } from "./result-data.ts";
import {
  Counts,
  textOf,
  useBrief,
  useRunCounts,
  useWhy,
} from "./talk-brief.tsx";
import {
  JsonOfCalls,
  NewestOfCall,
  ResultOfCall,
  RuleOfCall,
  textsOf,
} from "./talk-result.tsx";
import {
  namesOfFold,
  namesOfRun,
  type Shows,
  useShows,
} from "./talk-choices.ts";
import { useContents, WINDOW } from "./talk-reads.ts";
import {
  type CallRow,
  type FoldRow,
  newestFailed,
  type Row,
  runKindOf,
  type RunRow,
} from "./talk-rows.ts";
import { ThoughtEntry } from "./talk-thought.tsx";
import {
  didWords,
  type DidWords,
  exitOf,
  foldTook,
  foldWords,
  runWords,
  setIn,
  titleOf,
  tookOf,
} from "./talk-words.ts";
import { between, durationText } from "./words.ts";

const What = ({ words }: { readonly words: DidWords }) => (
  <>
    {words.by !== undefined && (
      <>
        <strong>{words.by}</strong> ·{" "}
      </>
    )}
    {words.did !== "" && `${words.did} `}
    {words.plain === true ? words.what : <code>{words.what}</code>}
    {words.rest}
  </>
);

/** What stands at the end of a row, by what it is, its parts with a point between. */
function EndOf(props: { readonly parts: Readonly<Record<string, ReactNode>> }) {
  const said = Object.entries(props.parts).filter(
    ([, part]) => part !== undefined && part !== false,
  );
  return said.map(([name, part], at) => (
    <span key={name} className="ofs-entry-said">
      {at > 0 && <span aria-hidden="true">·</span>}
      {part}
    </span>
  ));
}

const NotKept = ({ why }: { readonly why: string }) => (
  <span title={why}>Result not kept</span>
);

const Took = (props: { readonly since: string; readonly now: string }) =>
  durationText(between(props.since, useClockTime(props.now)));

const TONE = {
  now: "now",
  denied: "denied",
  failed: "failed",
  done: "plain",
} as const satisfies Record<CallRow["stand"], EntryTone>;

/** Whether the row has something to open: not what is not kept, and not nothing. */
function opens(row: CallRow): boolean {
  const { stand, call, entry, inside } = row;
  if (inside.length > 0) return true;
  if (stand === "denied")
    return call?.reason !== undefined || call?.from !== undefined;
  if (stand === "now") return call?.output !== undefined;
  return (
    entry.result?.parts.some((part) => part.notKept === undefined) === true
  );
}

/** How many calls a helper agent made, those of its own helpers too. */
const callsIn = (rows: readonly Row[]): number =>
  rows.reduce((sum, row) => {
    if (row.row === "run") return sum + row.calls.length;
    if (row.row === "fold") return sum + callsIn(row.rows);
    return row.row === "call" ? sum + 1 + callsIn(row.inside) : sum;
  }, 0);

/** The conversation of a helper agent: what it was sent, what it did, and what it answered. */
function Helper(props: { readonly row: CallRow; readonly now: string }) {
  const { row, now } = props;
  const { input } = row.entry;
  const texts = textsOf(row);
  const [asked] = useContents(row.of, input === undefined ? [] : [input], true);
  const answers = useContents(row.of, texts, true);
  const prompt =
    asked !== undefined && "text" in asked
      ? askedFor(asked.text, ["prompt", "message", "task"])
      : undefined;
  return (
    <EntryList
      label={`Conversation of the helper agent: ${titleOf(didWords(row))}`}
    >
      {prompt !== undefined && (
        <SaidToAgent text={prompt}>
          <Markdown text={prompt} inCard />
        </SaidToAgent>
      )}
      <Rows rows={row.inside} now={now} />
      {texts.map(({ id }, at) => {
        const read = answers[at];
        if (read === undefined) return <TalkNote key={id} text="Loading…" />;
        return "note" in read ? (
          <TalkNote key={id} text={read.note} />
        ) : (
          <AgentSaid key={id}>
            <Markdown text={read.text} inCard />
          </AgentSaid>
        );
      })}
    </EntryList>
  );
}

function BodyOf(props: {
  readonly row: CallRow;
  readonly shows: Shows;
  readonly now: string;
}) {
  const { row, shows, now } = props;
  if (shows === "json") return <JsonOfCalls rows={[row]} />;
  if (row.inside.length > 0) return <Helper row={row} now={now} />;
  if (row.stand === "denied") return <RuleOfCall row={row} />;
  if (row.stand === "now")
    return <NewestOfCall text={row.call?.output ?? ""} />;
  return <ResultOfCall row={row} />;
}

/** The line of a call that runs or was refused begins with that, and any other with what it did. */
function LineOf(props: {
  readonly row: CallRow;
  readonly words: DidWords;
  readonly why: string | undefined;
}) {
  const { row, words, why } = props;
  const { stand, call } = row;
  const bare = { ...words, did: "" };
  if (stand === "denied")
    return (
      <>
        Not allowed: <What words={bare} />
        {call?.reason !== undefined && ` · ${call.reason}`}
      </>
    );
  if (stand === "now")
    return (
      <>
        Running <What words={bare} />
      </>
    );
  return (
    <>
      <What words={words} />
      {stand === "failed" && <EntryWhy text={why ?? "failed"} />}
    </>
  );
}

/** The end of a call's row: what came of it, and how long it took or has taken. */
function EndOfCall(props: {
  readonly row: CallRow;
  readonly brief: ReactNode;
  readonly now: string;
}) {
  const { row, brief, now } = props;
  const { stand, call, inside, notKept } = row;
  if (stand === "denied") return setIn(call);
  if (stand === "now")
    return call?.at !== undefined && <Took since={call.at} now={now} />;
  return (
    <EndOf
      parts={{
        calls: inside.length > 0 && plural(callsIn(inside), "call"),
        brief,
        exit: exitOf(row),
        kept: notKept !== undefined && <NotKept why={notKept} />,
        took: tookOf(row),
      }}
    />
  );
}

function CallEntry(props: {
  readonly row: CallRow;
  /** It opens by itself: the newest that failed. */
  readonly newest: boolean;
  readonly now: string;
}) {
  const { row, newest, now } = props;
  const { stand, inside } = row;
  const element = useRef<HTMLLIElement>(null);
  const seen = useSeen(element, WINDOW);
  const why = useWhy(row, seen);
  const brief = useBrief(row, seen);
  const opensUp = opens(row);
  const writes = stand === "now" && inside.length === 0;
  const names = useMemo(() => [row.id], [row.id]);
  const chosen = useShows(names, opensUp && (newest || writes), inside);
  const { result, json } = chosen;
  // A command that ended has nothing to show until its turn ends too.
  const shows =
    chosen.shows === "result" && !opensUp ? "nothing" : chosen.shows;
  const words = didWords(row);
  return (
    <EntryRow
      ref={element}
      icon={stand === "denied" ? "lock" : words.icon}
      tone={TONE[stand]}
      title={titleOf(words)}
      end={<EndOfCall row={row} brief={brief} now={now} />}
      result={opensUp ? result : undefined}
      json={json}
      body={shows !== "nothing" && <BodyOf row={row} shows={shows} now={now} />}
    >
      <LineOf row={row} words={words} why={why} />
    </EntryRow>
  );
}

function RunEntry(props: { readonly row: RunRow; readonly now: string }) {
  const { row, now } = props;
  const element = useRef<HTMLLIElement>(null);
  const seen = useSeen(element, WINDOW);
  const names = useMemo(() => namesOfRun(row), [row]);
  const { shows, result, json } = useShows(names, false, row.calls);
  const counts = useRunCounts(row, seen);
  const words = runWords(row);
  const [first] = row.calls;
  const lost = row.calls.every(({ notKept }) => notKept !== undefined)
    ? first?.notKept
    : undefined;
  return (
    <EntryRow
      ref={element}
      icon={words.icon}
      title={titleOf(words)}
      end={
        <EndOf
          parts={{
            counts: counts && <Counts {...counts} />,
            kept: lost !== undefined && <NotKept why={lost} />,
          }}
        />
      }
      result={result}
      json={json}
      body={
        shows === "json" ? (
          <JsonOfCalls rows={row.calls} />
        ) : (
          shows === "result" && (
            <EntryList label={titleOf(words)}>
              <Rows rows={row.calls} now={now} />
            </EntryList>
          )
        )
      }
    >
      <What words={words} />
    </EntryRow>
  );
}

/** The finished calls between two thoughts: what they did, and how many or what they changed. */
function FoldEntry(props: { readonly row: FoldRow; readonly now: string }) {
  const { row, now } = props;
  const { calls } = row;
  const element = useRef<HTMLLIElement>(null);
  const seen = useSeen(element, WINDOW);
  const names = useMemo(() => namesOfFold(row), [row]);
  const { shows, result, json } = useShows(names, false, row.rows);
  const changes = calls.filter((call) => runKindOf(call) === "change");
  const counts = useRunCounts({ kind: "change", calls: changes }, seen);
  const parts = foldWords(row);
  const title = parts
    .map(({ text, command }) => [text, command].filter(Boolean).join(" "))
    .join(", ");
  const [first] = calls;
  const lost = calls.every(({ notKept }) => notKept !== undefined)
    ? first?.notKept
    : undefined;
  return (
    <EntryRow
      ref={element}
      icon="stack"
      title={title}
      end={
        counts === undefined ? (
          <EndOf
            parts={{
              calls: plural(calls.length, "call"),
              kept: lost !== undefined && <NotKept why={lost} />,
              took: foldTook(calls),
            }}
          />
        ) : (
          <Counts {...counts} />
        )
      }
      result={result}
      json={json}
      body={
        shows === "json" ? (
          <JsonOfCalls rows={calls} />
        ) : (
          shows === "result" && (
            <EntryList label={title}>
              <Rows rows={row.rows} now={now} />
            </EntryList>
          )
        )
      }
    >
      {parts.map(({ text, command }, at) => (
        <Fragment key={text}>
          {at > 0 && ", "}
          {text}
          {command !== undefined && (
            <>
              {" "}
              <code>{command}</code>
            </>
          )}
        </Fragment>
      ))}
    </EntryRow>
  );
}

function TodoEntry({ row }: { readonly row: Extract<Row, { row: "todo" }> }) {
  const element = useRef<HTMLLIElement>(null);
  const seen = useSeen(element, WINDOW);
  const names = useMemo(() => [row.id], [row.id]);
  const { shows, result, json } = useShows(names, false);
  const { list } = row.entry;
  const text = textOf(useContents(row.of, [list], seen));
  const items = text === undefined ? undefined : todosOf(text);
  const done = items?.filter(({ stand }) => stand === "done").length ?? 0;
  return (
    <EntryRow
      ref={element}
      icon="list"
      title="To-do list"
      end={
        list.notKept === undefined
          ? items && `${done} of ${items.length} done`
          : "Result not kept"
      }
      result={list.notKept === undefined ? result : undefined}
      json={json}
      body={
        shows !== "nothing" &&
        (text === undefined ? (
          <ResultNote text={list.notKept?.text ?? "Loading…"} />
        ) : shows === "json" ? (
          <ResultText
            label="JSON"
            text={JSON.stringify(asRecorded(text), null, 2)}
            mono
          />
        ) : items === undefined ? (
          <ResultText label="To-do list" text={text} />
        ) : (
          <ResultTodos items={items} />
        ))
      }
    >
      To-do list
    </EntryRow>
  );
}

/** One entry. `newest` is the id of the call that opens by itself. */
export function RowEntry(props: {
  readonly row: Row;
  readonly newest: string | undefined;
  readonly now: string;
}) {
  const { row, newest, now } = props;
  if (row.row === "thought") return <ThoughtEntry row={row} now={now} />;
  if (row.row === "todo") return <TodoEntry row={row} />;
  if (row.row === "run") return <RunEntry row={row} now={now} />;
  if (row.row === "fold") return <FoldEntry row={row} now={now} />;
  return <CallEntry row={row} newest={row.id === newest} now={now} />;
}

/** The entries inside a row. */
function Rows(props: { readonly rows: readonly Row[]; readonly now: string }) {
  const newest = newestFailed(props.rows);
  return props.rows.map((row) => (
    <RowEntry key={row.id} row={row} newest={newest} now={props.now} />
  ));
}
