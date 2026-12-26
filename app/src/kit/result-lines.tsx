/**
 * What came back from a call and has lines: what a command wrote, the text of a file, what a
 * search found by file, and a change to a file. A line is text and is drawn as text.
 */
import { useState } from "react";
import { ChangeLines, type ChangeHunk } from "./change.tsx";
import { ResultMore } from "./result.tsx";
import { languageOf, useHighlight } from "./syntax.ts";
import { Pieces } from "./syntax-text.tsx";
import "./result.css";

const many = (count: number, one: string) =>
  `${count.toLocaleString("en-US")} more ${one}${count === 1 ? "" : "s"}`;

/** As much of one line as is drawn until a press shows the rest. */
const LONGEST = 2000;

const cut = (text: string) => text.slice(0, LONGEST);

/** After the drawn part of a long line: the way to the rest of it, and then the rest. */
function Cut({ text }: { readonly text: string }) {
  const [open, setOpen] = useState(false);
  if (text.length <= LONGEST) return null;
  if (open) return text.slice(LONGEST);
  return (
    <button
      type="button"
      className="ofs-result-cut"
      onClick={() => setOpen(true)}
    >
      … {many(text.length - LONGEST, "character")}
    </button>
  );
}

interface Said {
  /** Its place in the output, from 1. */
  readonly n: number;
  readonly text: string;
  /** It says what went wrong. */
  readonly wrong: boolean;
}

interface Stretch {
  readonly shown: boolean;
  readonly lines: readonly Said[];
}

const Stretched = ({ lines }: { readonly lines: readonly Said[] }) => (
  <>
    {lines.map(({ n, text, wrong }) => (
      <div key={n} data-wrong={wrong || undefined}>
        {cut(text) || " "}
        <Cut text={text} />
      </div>
    ))}
  </>
);

/** What is out of sight between two shown parts. Open it is one text, however long it is. */
function Between({ lines }: { readonly lines: readonly Said[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ResultMore
        text={open ? "Show fewer" : many(lines.length, "line")}
        open={open}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <pre role="group" aria-label="The lines between" tabIndex={0}>
          {lines.map(({ text }) => text).join("\n")}
        </pre>
      )}
    </>
  );
}

/** What a command wrote: its shown lines, and how many are out of sight between them. */
export const ResultOutput = (props: {
  readonly label: string;
  readonly parts: readonly Stretch[];
}) => (
  <div
    role="group"
    className="ofs-result ofs-result-output"
    aria-label={props.label}
    tabIndex={0}
  >
    {props.parts.map(({ shown, lines }) =>
      shown ? (
        <div key={lines[0]?.n} className="ofs-result-stretch">
          <Stretched lines={lines} />
        </div>
      ) : (
        <Between key={lines[0]?.n} lines={lines} />
      ),
    )}
  </div>
);

/** How many lines of a file, a change or a search are drawn at first, and with each press. */
const FIRST_LINES = 40;
const MORE_LINES = 1000;
/** Up to here words have their colours: the time to read them grows with the lines. */
const COLOURED = 2000;

function useMost() {
  const [most, setMost] = useState(FIRST_LINES);
  return [
    most,
    () => setMost(most === FIRST_LINES ? MORE_LINES : most + MORE_LINES),
  ] as const;
}

/** The text of a file, each line with its number. */
export function ResultCode(props: {
  readonly label: string;
  /** The name of the file, which says its language. */
  readonly name: string;
  /** The number of the first line. */
  readonly start: number;
  readonly lines: readonly string[];
}) {
  const { name, start, lines } = props;
  const [most, more] = useMost();
  const language = languageOf(name);
  const highlight = useHighlight(language === undefined ? [] : [language]);
  const shown = lines.slice(0, most).map(cut);
  const read =
    language === undefined
      ? undefined
      : highlight?.(shown.slice(0, COLOURED), language);
  const placed = shown.map((text, at) => ({ n: start + at, at, text }));
  const left = lines.length - shown.length;
  return (
    <div className="ofs-result">
      <div
        role="group"
        className="ofs-result-code"
        aria-label={props.label}
        tabIndex={0}
      >
        {placed.map(({ n, at, text }) => (
          <div key={n}>
            <span className="ofs-result-number" aria-hidden="true">
              {n}
            </span>
            <span className="kit-syntax">
              <Pieces text={text} pieces={read?.[at]} />
              <Cut text={lines[at] ?? ""} />
            </span>
          </div>
        ))}
      </div>
      {left > 0 && <ResultMore text={many(left, "line")} onPress={more} />}
    </div>
  );
}

/** The hunks as far as `most` lines go. */
function firstHunks(hunks: readonly ChangeHunk[], most: number) {
  let left = most;
  return hunks.flatMap((hunk) => {
    const lines = hunk.lines.slice(0, Math.max(0, left)).map((line) =>
      line.text.length > LONGEST
        ? {
            ...line,
            text: cut(line.text),
            more: line.text.length - LONGEST,
          }
        : line,
    );
    left -= hunk.lines.length;
    return lines.length === 0 ? [] : [{ ...hunk, lines }];
  });
}

/** What changed in one file. */
export function ResultChange(props: {
  readonly name: string;
  /** Its name stands over the lines, where the row does not say it. */
  readonly named: boolean;
  readonly hunks: readonly ChangeHunk[];
}) {
  const { name, hunks } = props;
  const [most, more] = useMost();
  const all = hunks.reduce((sum, { lines }) => sum + lines.length, 0);
  return (
    <div className="ofs-result">
      {props.named && <p className="ofs-result-file">{name}</p>}
      <ChangeLines name={name} hunks={firstHunks(hunks, most)} />
      {all > most && (
        <ResultMore text={many(all - most, "line")} onPress={more} />
      )}
    </div>
  );
}

interface Found {
  readonly id: number;
  /** The number of the line in its file, where it is said. */
  readonly line: number | undefined;
  readonly text: string;
}

export interface FoundFile {
  /** Empty where the search did not say which. */
  readonly path: string;
  readonly hits: readonly Found[];
}

/** The files as far as `most` lines go, each name as one line. */
function firstFiles(files: readonly FoundFile[], most: number) {
  let left = most;
  return files.flatMap((file) => {
    if (left <= 0) return [];
    const hits = file.hits.slice(0, left);
    left -= Math.max(1, file.hits.length);
    return [{ ...file, hits }];
  });
}

/** What a search found, by file. */
export function ResultFound(props: {
  readonly label: string;
  readonly files: readonly FoundFile[];
  /** A line in pieces: what was searched for is a `hit`. */
  readonly pieces: (text: string) => readonly {
    readonly from: number;
    readonly text: string;
    readonly hit: boolean;
  }[];
}) {
  const { files, pieces } = props;
  const [most, more] = useMost();
  const all = files.reduce(
    (sum, { hits }) => sum + Math.max(1, hits.length),
    0,
  );
  return (
    <div className="ofs-result">
      <div
        role="group"
        className="ofs-result-code"
        aria-label={props.label}
        tabIndex={0}
      >
        {firstFiles(files, most).map(({ path, hits }) => (
          <div key={path} className="ofs-result-found">
            {path !== "" && <p className="ofs-result-file">{path}</p>}
            {hits.map(({ id, line, text }) => (
              <div key={id}>
                <span className="ofs-result-number">{line}</span>
                <span>
                  {pieces(cut(text)).map((piece) =>
                    piece.hit ? (
                      <mark key={piece.from}>{piece.text}</mark>
                    ) : (
                      piece.text
                    ),
                  )}
                  <Cut text={text} />
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {all > most && (
        <ResultMore text={many(all - most, "line")} onPress={more} />
      )}
    </div>
  );
}
