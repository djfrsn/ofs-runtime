/** How many of a thing are in each state: a line that wraps where it must, or two columns. */
import { useRef } from "react";
import { numberText } from "./format.ts";
import { addressOf, type Place } from "./place.ts";
import type { State } from "./state-mark.tsx";
import "./state-counts.css";
import { Tooltip } from "./tooltip.tsx";

export interface StateCount {
  /** `none` is what waits for its turn, `blocked` what cannot go on. */
  readonly state: State | "none" | "blocked";
  readonly label: string;
  /** What the label means, as its title. */
  readonly detail?: string | undefined;
  /** Undefined where nobody can say. */
  readonly count: number | undefined;
  /** The list of what is counted; without it the count is text. */
  readonly to?: Place | undefined;
  /** A state that nothing counts yet: its place is kept, off, with a dash, and it says so. */
  readonly notBuilt?: boolean;
}

/** The square, the label and the number: what is in the link, or stands alone. */
const Words = ({ state, label, count, notBuilt = false }: StateCount) => (
  <>
    <span className="ofs-counts-mark" data-state={state} aria-hidden="true" />
    <span className="ofs-counts-label">{label}</span>{" "}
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
  </>
);

/**
 * Every count that is given, a zero too, so that the counts of one thing stand under those of
 * another. Each has a small square in the colour of its state, which its label always names, and
 * leads to the list of what it counts where there is one.
 */
export function StateCounts(props: {
  readonly counts: readonly StateCount[];
  /** In two columns, for a place too narrow for the line: a count that grows moves no other. */
  readonly columns?: boolean;
}) {
  // The list cuts what passes its edge, so a tooltip is drawn beside it.
  const beside = useRef<HTMLSpanElement>(null);
  return (
    <>
      <ul className="ofs-counts" data-columns={props.columns}>
        {props.counts.map((one) => {
          const address = one.to === undefined ? undefined : addressOf(one.to);
          return (
            <li key={one.label} className="ofs-counts-one" title={one.detail}>
              {one.notBuilt === true ? (
                <Tooltip text="Not built yet" within={beside}>
                  <button
                    type="button"
                    className="ofs-counts-in"
                    aria-disabled="true"
                  >
                    <Words {...one} />
                  </button>
                </Tooltip>
              ) : address === undefined ? (
                <span className="ofs-counts-in">
                  <Words {...one} />
                </span>
              ) : (
                <a className="ofs-counts-in" href={address}>
                  <Words {...one} />
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <span ref={beside} className="kit-tooltip-place" />
    </>
  );
}
