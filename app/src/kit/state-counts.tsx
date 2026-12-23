/** How many of a thing are in each state: a line that wraps where it must, or two columns. */
import { numberText } from "./format.ts";
import type { State } from "./state-mark.tsx";
import "./state-counts.css";

export interface StateCount {
  /** `none` is what waits for its turn, `blocked` what cannot go on. */
  readonly state: State | "none" | "blocked";
  readonly label: string;
  /** Undefined where nobody can say. */
  readonly count: number | undefined;
  /** A state that nothing counts yet: its place is kept, with a dash and why as its title. */
  readonly notBuilt?: boolean;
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
    {props.counts.map(({ state, label, count, notBuilt = false }) => (
      <li
        key={label}
        className="ofs-counts-one"
        data-off={notBuilt || undefined}
        aria-disabled={notBuilt || undefined}
        title={notBuilt ? "Not built yet" : undefined}
      >
        <span
          className="ofs-counts-mark"
          data-state={state}
          aria-hidden="true"
        />
        <span>{label}</span>{" "}
        {notBuilt ? (
          <span className="ofs-counts-count">
            <span aria-hidden="true">–</span>
            <span className="kit-spoken"> not built yet</span>
          </span>
        ) : (
          <span className="ofs-counts-count">
            {count === undefined ? "not available" : numberText(count)}
          </span>
        )}
      </li>
    ))}
  </ul>
);
