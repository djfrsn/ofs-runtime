/**
 * The few numbers a place leads with, each with its line over the same days: in a bar (`bar`), a
 * label over its number, in a bar they share with more (`slim`), which is one line at any width, or
 * in one line of a card (`line`), a label before it. Pointing at one, the
 * keyboard on it, or a press says what it is. Each keeps its place from the start, so nothing
 * moves when the numbers come.
 */
import { Sparkline } from "./sparkline.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./trend-number.css";

export interface TrendNumber {
  readonly id: string;
  readonly label: string;
  /** Its label where there is little room. */
  readonly short: string;
  /** The number as it is written; undefined while it is not here yet. */
  readonly value: string | undefined;
  /** The value is a word for why there is no number, and no line is drawn. */
  readonly none?: boolean;
  /** A count of a few digits, which needs less room than an amount or a time. */
  readonly count?: boolean;
  /** A value for each day, oldest first; null where there is none. */
  readonly line?: readonly (number | null)[];
  /** The line in words. */
  readonly lineWords?: string;
  /** What it is, in a sentence. */
  readonly about: string;
}

const One = (props: { readonly one: TrendNumber; readonly range: string }) => {
  const { label, short, value, none, count, line, lineWords, about } =
    props.one;
  return (
    <Tooltip text={about} side="bottom" stays>
      <button
        type="button"
        className="ofs-trend-number"
        data-none={none}
        data-count={count}
      >
        <span className="ofs-trend-number-label">{label}</span>
        <span className="ofs-trend-number-label" data-short>
          {short}
        </span>{" "}
        <span className="ofs-trend-number-body">
          {value === undefined ? (
            <span className="kit-spoken">loading</span>
          ) : (
            <span className="ofs-trend-number-value">{value}</span>
          )}{" "}
          {line !== undefined && (
            <Sparkline values={line} small label={lineWords} />
          )}{" "}
          {value !== undefined && (
            <span className="ofs-trend-number-range">{props.range}</span>
          )}
        </span>
      </button>
    </Tooltip>
  );
};

export const TrendNumbers = (props: {
  /** What the numbers are of, for a screen reader. */
  readonly label: string;
  readonly look: "bar" | "slim" | "line";
  /** The days they are of, in a word: `30d`. */
  readonly range: string;
  readonly numbers: readonly TrendNumber[];
}) => (
  <div
    role="group"
    aria-label={props.label}
    aria-busy={props.numbers.some(({ value }) => value === undefined)}
    className="ofs-trend-numbers"
    data-look={props.look}
  >
    {props.numbers.map((one) => (
      <One key={one.id} one={one} range={props.range} />
    ))}
    {props.look === "line" && (
      // Once for the line of them all; each number says it for itself to a screen reader.
      <span className="ofs-trend-numbers-range" aria-hidden="true">
        {props.range}
      </span>
    )}
  </div>
);
