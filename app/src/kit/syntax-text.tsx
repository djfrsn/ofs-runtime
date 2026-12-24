/** Text in the colours of its language, once the highlighter is here (`syntax.ts`). */
import { Fragment } from "react";
import { type Language, type SyntaxPiece, useHighlight } from "./syntax.ts";
import "./syntax.css";

/** A line as its pieces; as plain text without them. It stands in an element with `kit-syntax`. */
export const Pieces = (props: {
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

const SHELL: readonly Language[] = ["shellscript"];

/** A shell command, on as many lines as it has. The highlighter is loaded when it is `shown`. */
export function ShellText(props: {
  readonly text: string;
  /** False while it is in the page and hidden. */
  readonly shown?: boolean;
}) {
  const { text, shown = true } = props;
  const highlight = useHighlight(shown ? SHELL : []);
  const lines = text.split("\n");
  const read = highlight?.(lines, "shellscript");
  return (
    <span className="kit-syntax">
      {lines.map((line, at) => (
        <Fragment key={`line ${at + 1}`}>
          {at > 0 && "\n"}
          <Pieces text={line} pieces={read?.[at]} />
        </Fragment>
      ))}
    </span>
  );
}
