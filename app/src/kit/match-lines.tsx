/**
 * What two pieces of work do not share, as two lists side by side: the lines only one has, and the
 * lines only the other has, each under its file. Only the first lines of a list are shown until it
 * is opened. A line is text somebody wrote and is drawn as text; its words take the colours of the
 * file's language once the highlighter is here.
 */
import { useState } from "react";
import { Button } from "./button.tsx";
import { languageOf, type SyntaxPiece, useHighlight } from "./syntax.ts";
import "./match-lines.css";

interface MatchLine {
  /** Its place among those of its file: two may have the same words. */
  readonly at: number;
  readonly kind: "added" | "removed";
  readonly text: string;
}

export interface MatchFile {
  /** Its path, with what else says which file it is. */
  readonly name: string;
  readonly path: string;
  readonly lines: readonly MatchLine[];
  /** In place of its lines, or under them: what is not shown, and why. */
  readonly note?: string | undefined;
}

export interface MatchSide {
  readonly title: string;
  /** What the lines mean for the answer. */
  readonly about: string;
  /** How many lines, all of them: also those that are not here. */
  readonly count: number;
  /** There are at least that many: nothing says how many more. */
  readonly least?: boolean;
  readonly files: readonly MatchFile[];
  /** After the last file: what is not listed at all. */
  readonly note?: string | undefined;
  /** What stands there when there is none. */
  readonly none: string;
}

const SIGN = { added: "+", removed: "−" } as const;
/** What a sign says, for who does not see it. */
const SPOKEN = { added: "put in: ", removed: "taken away: " } as const;

/** The lines of a list that are shown before it is opened. */
const FIRST_LINES = 5;

/** The files as far as `room` lines go: a file with none of its lines left out is whole. */
export function firstLines(files: readonly MatchFile[], room: number) {
  const shown: MatchFile[] = [];
  let left = room;
  let hidden = 0;
  for (const file of files) {
    if (left <= 0) {
      hidden += Math.max(1, file.lines.length);
      continue;
    }
    const lines = file.lines.slice(0, left);
    left -= Math.max(1, lines.length);
    const out = file.lines.length - lines.length;
    hidden += out;
    shown.push(out === 0 ? file : { ...file, lines, note: undefined });
  }
  return { files: shown, hidden };
}

const countText = ({ count, least }: MatchSide) =>
  `${count.toLocaleString("en-US")}${least === true ? "+" : ""}`;
const unitOf = ({ count, least }: MatchSide) =>
  count === 1 && least !== true ? "line" : "lines";

/** What the button opens: every line that is not shown yet, also those nobody kept. */
function moreText({ count }: MatchSide, shown: readonly MatchFile[]): string {
  const more = count - shown.reduce((sum, { lines }) => sum + lines.length, 0);
  return more > 1 ? `${more.toLocaleString("en-US")} more lines` : "Show all";
}

const Pieces = (props: {
  readonly text: string;
  readonly pieces: readonly SyntaxPiece[] | undefined;
}) =>
  props.pieces === undefined
    ? props.text
    : props.pieces.map(({ from, text, token }) =>
        token === undefined ? (
          text
        ) : (
          <span key={from} data-token={token}>
            {text}
          </span>
        ),
      );

function File(props: {
  readonly file: MatchFile;
  readonly highlight: ReturnType<typeof useHighlight>;
}) {
  const { file, highlight } = props;
  const language = languageOf(file.path);
  // The lines are not next to each other in the file, so each is read by itself.
  const read = (line: string) =>
    language === undefined ? undefined : highlight?.([line], language)?.[0];
  return (
    <div className="ofs-match-file">
      <h4>{file.name}</h4>
      {file.lines.map((line) => (
        <div key={line.at} className="ofs-match-code">
          <span aria-hidden="true">{SIGN[line.kind]}</span>
          <code className="kit-syntax">
            <span className="kit-spoken">{SPOKEN[line.kind]}</span>
            <Pieces text={line.text} pieces={read(line.text)} />
          </code>
        </div>
      ))}
      {file.note !== undefined && <p>{file.note}</p>}
    </div>
  );
}

function Side(props: { readonly side: MatchSide; readonly narrow?: boolean }) {
  const { side, narrow = false } = props;
  const [open, setOpen] = useState(false);
  const first = firstLines(side.files, FIRST_LINES);
  // One line behind a button is no shorter than the line.
  const folds = first.hidden > 1;
  const files = open || !folds ? side.files : first.files;
  const highlight = useHighlight(
    side.files.flatMap(({ path }) => languageOf(path) ?? []),
  );
  return (
    <section className="ofs-match-side" data-narrow={narrow}>
      <div className="ofs-match-side-head">
        <h3>{side.title}</h3>
        <span>
          {countText(side)}
          <span className={narrow ? "kit-spoken" : undefined}>
            {" "}
            {unitOf(side)}
          </span>
        </span>
        {!narrow && <p>{side.about}</p>}
      </div>
      <div className="ofs-match-side-body">
        {side.files.length === 0 && <p>{side.none}</p>}
        {files.map((file) => (
          <File key={file.name} file={file} highlight={highlight} />
        ))}
        {(open || !folds) && side.note !== undefined && <p>{side.note}</p>}
        {folds && (
          <Button
            look="link"
            aria-expanded={open}
            onClick={() => setOpen((was) => !was)}
          >
            {open ? "Show fewer" : moreText(side, first.files)}
            <span className="kit-spoken">: {side.title}</span>
          </Button>
        )}
      </div>
    </section>
  );
}

export const MatchSides = (props: {
  readonly sides: readonly MatchSide[];
  /** One under the other, their lines wrapped. */
  readonly narrow?: boolean;
}) => (
  <div className="ofs-match-sides">
    {props.sides.map((side) => (
      <Side key={side.title} side={side} narrow={props.narrow === true} />
    ))}
  </div>
);
