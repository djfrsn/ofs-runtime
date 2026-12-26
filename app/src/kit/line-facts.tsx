/**
 * The facts behind one line, each a label with its value: what the line leaves out so that it says
 * one thing. They stand in the card of a `Tooltip` (`facts`), or under a line that is open.
 */
import type { ReactNode } from "react";
import "./line-facts.css";

export interface LineFact {
  /** No two of a line have the same. */
  readonly label: string;
  readonly value: ReactNode;
}

export const LineFacts = (props: { readonly facts: readonly LineFact[] }) => (
  <dl className="ofs-line-facts">
    {props.facts.map(({ label, value }) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);
