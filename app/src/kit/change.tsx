/**
 * A change to files, as a diff says it: each file with how many lines were put in and taken away,
 * and its hunks line by line, each with its number before and after. What a file holds is text and
 * is drawn as text; its words take the colours of the file's language once the highlighter is here.
 */
import { useMemo } from "react";
import "./change.css";
import { Icon } from "./icon.tsx";
import { languageOf, type SyntaxPiece, useHighlight } from "./syntax.ts";
import { Pieces } from "./syntax-text.tsx";

interface ChangeLine {
  readonly kind: "same" | "removed" | "added";
  readonly before?: number | undefined;
  readonly after?: number | undefined;
  readonly text: string;
  /** How many more characters it has than are given. */
  readonly more?: number | undefined;
}

export interface ChangeHunk {
  /** What is said over its lines; nothing for one that has no name. */
  readonly header: string;
  /** What tells it from the others, where two may have one header. */
  readonly id?: string;
  readonly lines: readonly ChangeLine[];
}

export interface ChangeFile {
  readonly name: string;
  /** Its name before, for one that was renamed. */
  readonly from?: string | undefined;
  readonly change: "changed" | "added" | "removed" | "renamed";
  readonly added: number;
  readonly removed: number;
  /** Not text: it has no lines to show. */
  readonly binary?: boolean;
  readonly hunks: readonly ChangeHunk[];
}

const SIGN = { same: "", removed: "−", added: "+" } as const;
/** What a mark says, for who does not see it. */
const SPOKEN = {
  same: "",
  removed: "taken away: ",
  added: "put in: ",
} as const;

const WHAT = {
  changed: undefined,
  added: "new file",
  removed: "removed",
  renamed: "renamed",
} as const;

/** Reads lines as one text of the file's language; undefined where the lines stay plain. */
type Read = (
  lines: readonly string[],
) => readonly (readonly SyntaxPiece[])[] | undefined;

/**
 * A change with more lines than this is drawn plain, all of it. The server cuts a change at as many,
 * so all it sends whole has colours: 2,000 lines of TypeScript took a third of a second on a laptop,
 * in steps the page stays usable between, and the time grows with the lines.
 */
export const MOST_LINES = 2000;

const linesOf = (files: readonly ChangeFile[]) =>
  files
    .flatMap(({ hunks }) => hunks)
    .reduce((sum, { lines }) => sum + lines.length, 0);

/**
 * The pieces of each line of a hunk. The hunk before the change and the hunk after it are two texts,
 * each read whole, so a comment or a string over several lines keeps its colour, and one that was
 * taken away does not reach into what was put in its place. A line that is in both is drawn as it
 * reads after the change.
 */
function piecesOf(lines: readonly ChangeLine[], read: Read) {
  const pieces = new Map<ChangeLine, readonly SyntaxPiece[]>();
  for (const side of ["removed", "added"] as const) {
    if (!lines.some(({ kind }) => kind === side)) continue;
    const text = lines.filter(({ kind }) => kind === side || kind === "same");
    const drawn = read(text.map((line) => line.text));
    for (const [at, line] of text.entries()) {
      const of = drawn?.[at];
      if (of !== undefined) pieces.set(line, of);
    }
  }
  return pieces;
}

function Line(props: {
  readonly line: ChangeLine;
  readonly pieces: readonly SyntaxPiece[] | undefined;
}) {
  const { line, pieces } = props;
  return (
    <div className="kit-change-line" data-kind={line.kind} role="row">
      <span className="kit-change-number" role="cell">
        {line.before}
      </span>
      <span className="kit-change-number" role="cell">
        {line.after}
      </span>
      <span className="kit-change-sign" role="cell" aria-hidden="true">
        {SIGN[line.kind]}
      </span>
      <span className="kit-change-text kit-syntax" role="cell">
        <span className="kit-spoken">{SPOKEN[line.kind]}</span>
        <Pieces text={line.text} pieces={pieces} />
        {line.more !== undefined && (
          <span className="kit-change-more">
            … {line.more.toLocaleString("en-US")} more characters
          </span>
        )}
      </span>
    </div>
  );
}

/** Reads the lines of a file with that name, once the highlighter is here. */
function useRead(
  name: string,
  highlight: ReturnType<typeof useHighlight>,
): Read | undefined {
  const language = languageOf(name);
  return useMemo(
    () =>
      highlight === undefined || language === undefined
        ? undefined
        : (lines) => highlight(lines, language),
    [highlight, language],
  );
}

/** Its lines can be scrolled with the keyboard, as any region that scrolls. */
const Lines = (props: {
  readonly name: string;
  readonly hunks: readonly ChangeHunk[];
  readonly read: Read | undefined;
}) => (
  <div
    className="kit-change-lines"
    role="table"
    aria-label={`The lines of ${props.name}`}
    tabIndex={0}
  >
    <div className="kit-change-table" role="rowgroup">
      {props.hunks.map((hunk, at) => (
        <HunkLines
          key={hunk.id ?? hunk.header}
          hunk={hunk}
          first={at === 0}
          read={props.read}
        />
      ))}
    </div>
  </div>
);

/** The lines of one file, whose name and counts stand elsewhere. */
export function ChangeLines(props: {
  readonly name: string;
  readonly hunks: readonly ChangeHunk[];
}) {
  const { name, hunks } = props;
  const language = languageOf(name);
  const highlight = useHighlight(language === undefined ? [] : [language]);
  return <Lines name={name} hunks={hunks} read={useRead(name, highlight)} />;
}

function File(props: {
  readonly file: ChangeFile;
  readonly highlight: ReturnType<typeof useHighlight>;
}) {
  const { file, highlight } = props;
  const read = useRead(file.name, highlight);
  const what = WHAT[file.change];
  const shown = file.hunks.some((hunk) => hunk.lines.length > 0);
  return (
    <li className="kit-change-file">
      <div className="kit-change-head">
        <Icon name="file" size="small" />
        <span className="kit-change-name">
          {file.change === "renamed" && file.from !== undefined
            ? `${file.from} → ${file.name}`
            : file.name}
        </span>
        {what !== undefined && <span className="kit-change-what">{what}</span>}
        <span className="kit-change-counts">
          <span data-kind="added">
            +{file.added}
            <span className="kit-spoken"> lines put in</span>
          </span>
          <span data-kind="removed">
            −{file.removed}
            <span className="kit-spoken"> lines taken away</span>
          </span>
        </span>
      </div>
      {shown ? (
        <Lines name={file.name} hunks={file.hunks} read={read} />
      ) : (
        <p className="kit-change-none">
          {file.binary
            ? "Not text: its lines are not shown."
            : "No line of it changed."}
        </p>
      )}
    </li>
  );
}

function HunkLines(props: {
  readonly hunk: ChangeHunk;
  /** Over the first one no line parts it from another. */
  readonly first: boolean;
  readonly read: Read | undefined;
}) {
  const { hunk, first, read } = props;
  const { header, lines } = hunk;
  // One that grows by parts is read again as a whole, so only its beginning has colours.
  const pieces = useMemo(
    () =>
      read === undefined
        ? undefined
        : piecesOf(lines.slice(0, MOST_LINES), read),
    [lines, read],
  );
  return (
    <>
      {(header !== "" || !first) && (
        <div className="kit-change-line" data-kind="hunk" role="row">
          <span className="kit-change-number" role="cell" />
          <span className="kit-change-number" role="cell" />
          <span className="kit-change-sign" role="cell" />
          <span className="kit-change-text" role="cell">
            {header}
          </span>
        </div>
      )}
      {lines.map((line) => (
        <Line
          key={`${line.kind} ${line.before ?? ""} ${line.after ?? ""}`}
          line={line}
          pieces={pieces?.get(line)}
        />
      ))}
    </>
  );
}

export function ChangeFiles(props: {
  readonly label: string;
  readonly files: readonly ChangeFile[];
}) {
  const { label, files } = props;
  const highlight = useHighlight(
    linesOf(files) > MOST_LINES
      ? []
      : files.flatMap(({ name }) => languageOf(name) ?? []),
  );
  return (
    <ul className="kit-change" aria-label={label}>
      {files.map((file) => (
        <File key={file.name} file={file} highlight={highlight} />
      ))}
    </ul>
  );
}
