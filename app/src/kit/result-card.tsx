/**
 * What a comparison came to, in one card: on the left what is named first, in a sentence with its
 * number and the facts of the comparison; on the right, one under the other, what else is named.
 * It writes the words it is given and works out none.
 */
import type { ReactNode } from "react";
import "./card.css";
import "./result-card.css";

export const ResultCard = (props: {
  readonly children: ReactNode;
  /** The right column, under its own heading. */
  readonly side: ReactNode;
  readonly sideTitle: string;
}) => (
  <div className="kit-box ofs-result">
    <div className="ofs-result-main">{props.children}</div>
    <section className="ofs-result-side" aria-label={props.sideTitle}>
      <h2 className="ofs-result-title">{props.sideTitle}</h2>
      {props.side}
    </section>
  </div>
);

/** What is named first: an identifier with its mark and its number, or in words that nothing is. */
export const ResultLead = (props: {
  readonly label: string;
  /** Before the name: the box of an agent. */
  readonly before?: ReactNode;
  readonly name: string;
  /** The name is an identifier. */
  readonly mono?: boolean;
  /** At the line's end, with what it is under it: `0.89` `Overall`. */
  readonly value?: { readonly text: string; readonly label: string };
  readonly text: string;
}) => {
  const { label, before, name, mono, value, text } = props;
  return (
    <div className="ofs-result-lead" role="group" aria-label={label}>
      <span className="ofs-result-label">{label}</span>
      <div className="ofs-result-line">
        {before}
        <h2 className="ofs-result-name" data-mono={mono || undefined}>
          {name}
        </h2>
        {value !== undefined && (
          <p className="ofs-result-value">
            <strong>{value.text}</strong> <span>{value.label}</span>
          </p>
        )}
      </div>
      <p className="ofs-result-text">{text}</p>
    </div>
  );
};

/** The scale reaches a little past the farther end, in steps of a tenth, as far on either side. */
const reachOf = (low: number, high: number) =>
  (Math.floor(Math.max(-low, high) * 10 + 1e-9) + 1) / 10;

const points = (value: number) => Math.round(Math.abs(value) * 100);

/** Where on the scale, from its left end. */
const placeOn = (value: number, reach: number) =>
  `${Math.min(100, Math.max(0, ((value + reach) / (2 * reach)) * 100))}%`;

/**
 * How far the difference of two things may go: a line from `left` better through `Same` to `right`
 * better, with the likely range on it. The sentence over it has the numbers.
 */
export function LeadRange(props: {
  readonly left: string;
  readonly right: string;
  /** Under 0, `left` is better by so much; over 0, `right`. */
  readonly low: number;
  readonly high: number;
}) {
  const { left, right, low, high } = props;
  const reach = reachOf(low, high);
  const from = placeOn(low, reach);
  const end = (value: number) =>
    points(value) === 0
      ? "the same"
      : `${value < 0 ? left : right} better by ${points(value)}`;
  return (
    <div
      className="ofs-lead"
      role="img"
      aria-label={`The likely range of the difference: from ${end(low)} to ${end(high)}`}
    >
      <div className="ofs-lead-scale">
        <span
          className="ofs-lead-range"
          style={{ left: from, right: `calc(100% - ${placeOn(high, reach)})` }}
        />
      </div>
      <div className="ofs-lead-words" aria-hidden="true">
        <span>{left} better</span>
        <span>Same</span>
        <span>{right} better</span>
      </div>
    </div>
  );
}

interface ResultFact {
  readonly label: string;
  /** Undefined where nothing is recorded: a dash. */
  readonly value: string | undefined;
  /** A quieter line under it. */
  readonly under?: string | undefined;
}

export const ResultFacts = (props: {
  readonly facts: readonly ResultFact[];
}) => (
  <dl className="ofs-result-facts">
    {props.facts.map(({ label, value, under }) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>
          {value ?? (
            <>
              <span aria-hidden="true">–</span>
              <span className="kit-spoken">not recorded</span>
            </>
          )}
        </dd>
        {under !== undefined && under !== "" && (
          <dd data-at="under">{under}</dd>
        )}
      </div>
    ))}
  </dl>
);

/** One thing in the right column: what it is named for, its name with its numbers, and why. */
export const ResultPick = (props: {
  readonly label: string;
  /** Before the name: the mark of an agent. */
  readonly before?: ReactNode;
  /** An identifier; undefined where nothing is named, and the text says why. */
  readonly name?: string | undefined;
  readonly value?: string | undefined;
  readonly text: string;
  /** More that follows from it, a line each. */
  readonly lines?: readonly string[];
}) => {
  const { label, before, name, value, text, lines = [] } = props;
  return (
    <div className="ofs-result-pick" role="group" aria-label={label}>
      <span className="ofs-result-label">{label}</span>
      {name !== undefined && (
        <p className="ofs-result-named">
          <span>
            {before}
            {name}
          </span>
          <strong>{value}</strong>
        </p>
      )}
      <p>{text}</p>
      {lines.length > 0 && (
        <ul>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
};
