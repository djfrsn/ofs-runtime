/**
 * A card that is one link: one thing among others like it, opened by a press anywhere on it. Its
 * name is an identifier; the number that matters most of it stands at the end of the name's line.
 */
import type { ReactNode } from "react";
import "./card.css";
import "./link-card.css";

export function LinkCard(props: {
  /** The address it opens. */
  readonly to: string;
  readonly name: string;
  /** At the end of the name's line: `84%`. A dash where there is none. */
  readonly value: string | null;
  /** What the value is, for who does not see where it stands: `pass rate`. */
  readonly valueName: string;
  readonly children: ReactNode;
  /** Under a line, at the card's end. */
  readonly foot?: ReactNode;
}) {
  const { to, name, value, valueName, children, foot } = props;
  return (
    <a className="kit-box ofs-link-card" href={to}>
      <span className="ofs-link-card-head">
        <span className="ofs-link-card-name" title={name}>
          {name}
        </span>
        <span className="ofs-link-card-value">
          <span className="kit-spoken">{valueName} </span>
          {value ?? "–"}
        </span>
      </span>
      {children}
      {foot !== undefined && <span className="ofs-link-card-foot">{foot}</span>}
    </a>
  );
}

/** What the thing is, in two lines at most; it holds the room of two. */
export const CardWords = (props: { readonly text: string }) => (
  <span className="ofs-link-card-words" title={props.text}>
    {props.text}
  </span>
);

/** A quiet line in a card: what is counted, or why something is not drawn. */
export const CardNote = (props: { readonly text: string }) => (
  <span className="ofs-link-card-note" title={props.text}>
    {props.text}
  </span>
);
