/**
 * What a row of the conversation opens to. The form is chosen by the kind of what came back, never
 * by the name of the tool: a tool nobody has seen shows its text as text and its records as a table.
 */
import { useMemo } from "react";
import {
  ResultChange,
  ResultCode,
  ResultFound,
  ResultOutput,
} from "../../kit/result-lines.tsx";
import {
  ResultLabel,
  ResultNote,
  ResultPairs,
  ResultPicture,
  ResultTable,
  ResultText,
} from "../../kit/result.tsx";
import { lineDiff } from "./line-diff.ts";
import {
  asRecorded,
  askedFor,
  type ChangeData,
  changesOf,
  pairsOf,
  tableOf,
} from "./result-data.ts";
import {
  fileLines,
  hitPieces,
  outputLines,
  outputParts,
  searchedWords,
  searchHits,
} from "./result-text.ts";
import {
  type ContentData,
  contentPath,
  type ContentRead,
  useContents,
} from "./talk-reads.ts";
import { type CallRow, runKindOf } from "./talk-rows.ts";
import { didWords, setIn, titleOf } from "./talk-words.ts";

function Output({ text }: { readonly text: string }) {
  const parts = useMemo(() => outputParts(outputLines(text)), [text]);
  return parts.length === 0 ? (
    <ResultNote text="It wrote nothing." />
  ) : (
    <ResultOutput label="Output" parts={parts} />
  );
}

/** The number of the first line of each change, which the call names in the order of its changes. */
const startOf = ({ entry }: CallRow, { path }: ChangeData, at: number) => {
  const place = entry.locations?.[at];
  return place?.path === path ? place.line : undefined;
};

function Changes(props: { readonly row: CallRow; readonly text: string }) {
  const { row, text } = props;
  const files = useMemo(
    () =>
      changesOf(text)?.map((change, at) => ({
        path: change.path,
        id: `${change.path} ${at + 1}`,
        diff: lineDiff(
          change.oldText,
          change.newText,
          startOf(row, change, at),
        ),
      })),
    [row, text],
  );
  if (files === undefined)
    return <ResultText label="Change" text={text} mono />;
  const named = new Set(files.map(({ path }) => path)).size > 1;
  return files.map(({ path, id, diff }) => (
    <ResultChange key={id} name={path} named={named} hunks={diff.hunks} />
  ));
}

function File(props: { readonly row: CallRow; readonly text: string }) {
  const { row, text } = props;
  const place = row.entry.locations?.[0];
  const { start, lines, note } = useMemo(
    () => fileLines(text, place?.line),
    [text, place],
  );
  return (
    <>
      <ResultCode
        label="File"
        name={place?.path ?? didWords(row).what}
        start={start}
        lines={lines}
      />
      {note !== undefined && <ResultNote text={note} />}
    </>
  );
}

/** The names agents give to what a search looks for. */
const PATTERN = ["pattern", "query", "regex", "glob"];

function Found(props: {
  readonly row: CallRow;
  readonly text: string;
  readonly input: ContentRead;
}) {
  const { row, text, input } = props;
  const asked =
    input !== undefined && "text" in input
      ? askedFor(input.text, PATTERN)
      : undefined;
  const { did, what } = didWords(row);
  const pattern = asked ?? (did === "" ? "" : what);
  const [only, second] = row.entry.locations ?? [];
  const path = second === undefined ? only?.path : undefined;
  const files = useMemo(() => searchHits(text, path), [text, path]);
  const words = useMemo(() => searchedWords(pattern), [pattern]);
  return (
    <ResultFound
      label="Matches"
      files={files}
      pieces={(line) => hitPieces(line, words)}
    />
  );
}

/** One record as its labels, a list of them as a table, and what is neither as text. */
function Records({ text }: { readonly text: string }) {
  const read = useMemo(
    () => ({ table: tableOf(text), pairs: pairsOf(text) }),
    [text],
  );
  if (read.table !== undefined) {
    const { columns, rows, without } = read.table;
    return (
      <>
        <ResultTable label="Records" columns={columns} rows={rows} />
        {without > 0 && (
          <ResultNote text={`View JSON has ${without} more columns.`} />
        )}
      </>
    );
  }
  if (read.pairs !== undefined) return <ResultPairs pairs={read.pairs} />;
  return <ResultText label="Result" text={text} />;
}

function Text(props: {
  readonly row: CallRow;
  readonly text: string;
  readonly input: ContentRead;
}) {
  const { row, text } = props;
  switch (row.entry.result?.kind) {
    case "change":
      return <Changes row={row} text={text} />;
    case "file":
      return <File row={row} text={text} />;
    case "output":
      return <Output text={text} />;
    case "matches":
      return <Found {...props} />;
    case "list":
    case "record":
      return <Records text={text} />;
    default:
      return <ResultText label="Result" text={text} />;
  }
}

function Part(props: {
  readonly row: CallRow;
  readonly part: ContentData;
  readonly read: ContentRead;
  readonly input: ContentRead;
}) {
  const { row, part, read, input } = props;
  const { task, event } = row.of;
  if (part.notKept !== undefined)
    return <ResultNote text={part.notKept.text} />;
  if (part.mime !== undefined)
    return (
      <ResultPicture
        src={contentPath(task, event ?? "", part.id)}
        name={titleOf(didWords(row))}
      />
    );
  if (read === undefined) return <ResultNote text="Loading…" />;
  if ("note" in read) return <ResultNote text={read.note} />;
  return <Text row={row} text={read.text} input={input} />;
}

/** The parts of a result that are read as text; a picture is asked for by its address. */
export const textsOf = (row: CallRow): readonly ContentData[] =>
  row.entry.result?.parts.filter(({ mime }) => mime === undefined) ?? [];

/** A command longer than this, or on several lines, is not whole on its row. */
const LONG_COMMAND = 80;

function Asked(props: { readonly row: CallRow; readonly input: ContentRead }) {
  const { row, input } = props;
  const command = row.call?.command ?? "";
  if (command.length > LONG_COMMAND || command.includes("\n"))
    return <ResultText label="Command" text={command} mono />;
  // A row with a path, a command or a search says what was asked for, unless it did not do it.
  const said = runKindOf(row) !== "same" && row.stand !== "failed";
  if (said || runKindOf(row) === "command") return null;
  if (input === undefined || "note" in input) return null;
  const pairs = pairsOf(input.text);
  return pairs === undefined ? null : (
    <>
      <ResultLabel text="Asked for" />
      <ResultPairs pairs={pairs} />
      <ResultLabel text="Came back" />
    </>
  );
}

export function ResultOfCall({ row }: { readonly row: CallRow }) {
  const { entry, of } = row;
  const texts = textsOf(row);
  const reads = useContents(of, texts, true);
  const [input] = useContents(
    of,
    entry.input === undefined ? [] : [entry.input],
    true,
  );
  return (
    <>
      <Asked row={row} input={input} />
      {entry.result?.parts.map((part) => (
        <Part
          key={part.id}
          row={row}
          part={part}
          read={reads[texts.indexOf(part)]}
          input={input}
        />
      ))}
    </>
  );
}

/** The rule that refused a call, and whose it is. */
export function RuleOfCall({ row: { call } }: { readonly row: CallRow }) {
  const where = setIn(call);
  return (
    <ResultPairs
      pairs={[
        { label: "Rule", value: call?.reason ?? "The record does not say it." },
        ...(where === undefined ? [] : [{ label: "Set in", value: where }]),
      ]}
    />
  );
}

/** What a call that runs wrote last. */
export const NewestOfCall = ({ text }: { readonly text: string }) => (
  <Output text={text} />
);

/** The calls and their results as they were recorded, a text that is JSON as such. */
export function JsonOfCalls({ rows }: { readonly rows: readonly CallRow[] }) {
  const [first] = rows;
  const contents = rows.flatMap((row) => [
    ...(row.entry.input === undefined ? [] : [row.entry.input]),
    ...textsOf(row),
  ]);
  const reads = useContents(
    first?.of ?? { task: "", event: undefined },
    contents,
    true,
  );
  if (contents.some((one, at) => one.notKept === undefined && !reads[at]))
    return <ResultNote text="Loading…" />;
  const recorded = (one: ContentData) => {
    const read = reads[contents.indexOf(one)];
    if (one.mime !== undefined && one.notKept === undefined)
      return { mime: one.mime, size: one.size };
    if (read === undefined) return { notKept: one.notKept?.text };
    return "note" in read ? { notKept: read.note } : asRecorded(read.text);
  };
  const said = rows.map(({ entry, call, notKept }) => ({
    call,
    input: entry.input && recorded(entry.input),
    locations: entry.locations,
    result:
      entry.result === undefined
        ? { notKept }
        : { ...entry.result, parts: entry.result.parts.map(recorded) },
  }));
  return (
    <ResultText
      label="JSON"
      text={JSON.stringify(rows.length === 1 ? said[0] : said, null, 2)}
      mono
    />
  );
}
