/** How many of a thing are in each state: a line that wraps where it must, or two columns. */
import { numberText } from "./format.ts";
import type { State } from "./state-mark.tsx";
import "./state-counts.css";

export interface StateCount {
  readonly state: State | "none";
  readonly label: string;
  /** Undefined where nobody can say. */
  readonly count: number | undefined;
}

/**
 * Every count that is given, a zero too, so that the counts of one thing stand under those of
 * another. Each has a small square in the colour of its state, which its label always names.
 */
export const StateCounts = (props: {
  readonly counts: readonly StateCount[];
  /** In two columns, for a place too narrow for the line: a count that grows moves no other. */
  readonly columns?: boolean;
}) => (
  <ul className="ofs-counts" data-columns={props.columns}>
    {props.counts.map(({ state, label, count }) => (
      <li key={label} className="ofs-counts-one">
        <span
          className="ofs-counts-mark"
          data-state={state}
          aria-hidden="true"
        />
        {label}{" "}
        <span className="ofs-counts-count">
          {count === undefined ? "not available" : numberText(count)}
        </span>
      </li>
    ))}
  </ul>
);
