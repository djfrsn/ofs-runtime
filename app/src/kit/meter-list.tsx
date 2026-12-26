/**
 * Small lists for a card beside the page's own: how far each of several things is towards a
 * threshold, and amounts with what they are of.
 */
import type { ReactNode } from "react";
import "./meter-list.css";
import { Tooltip } from "./tooltip.tsx";

export interface Meter {
  readonly id: string;
  /** What is counted. */
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  /** Its kind, at the end of the name's line. */
  readonly kind: string;
  /** How far it is: `done` of `total`, and the words for both ends of the bar. */
  readonly bar?:
    | {
        readonly done: number;
        readonly total: number;
        readonly start: string;
        readonly end: string;
      }
    | undefined;
  /** What follows from it. */
  readonly line: string;
  /** More of that, quieter. */
  readonly note?: string | undefined;
}

function MeterRow({ meter }: { readonly meter: Meter }) {
  const { name, known, kind, bar, line, note } = meter;
  const share = bar === undefined || bar.total <= 0 ? 0 : bar.done / bar.total;
  return (
    <li className="kit-meter">
      <div className="kit-meter-name">
        <span title={known ?? name}>{name}</span>
        <span className="kit-meter-kind">{kind}</span>
      </div>
      {bar !== undefined && (
        <>
          <progress
            className="kit-meter-track"
            aria-label={`${bar.start}, ${bar.end}`}
            value={Math.min(share, 1)}
          />
          <div className="kit-meter-ends" aria-hidden="true">
            <span>{bar.start}</span>
            <span>{bar.end}</span>
          </div>
        </>
      )}
      <div className="kit-meter-line">{line}</div>
      {note !== undefined && note !== "" && (
        <p className="kit-meter-note">{note}</p>
      )}
    </li>
  );
}

export function MeterList(props: {
  readonly label: string;
  readonly meters: readonly Meter[];
  readonly empty: string;
}) {
  const { label, meters, empty } = props;
  if (meters.length === 0) return <p className="kit-meters-none">{empty}</p>;
  return (
    <ul className="kit-meters" aria-label={label}>
      {meters.map((meter) => (
        <MeterRow key={meter.id} meter={meter} />
      ))}
    </ul>
  );
}

export interface Amount {
  readonly label: string;
  /** The amount in words; undefined for one that nothing adds up yet. */
  readonly value: string | undefined;
  /** What kind of figure it is: a lower bound, an estimate. */
  readonly note?: string | undefined;
}

/** Amounts, a line each. One that is not built keeps its place, with a dash and why as its title. */
export const AmountList = (props: {
  readonly label: string;
  readonly amounts: readonly Amount[];
}) => (
  <dl className="kit-amounts" aria-label={props.label}>
    {props.amounts.map(({ label, value, note }) => (
      <div
        key={label}
        className="kit-amount"
        aria-disabled={value === undefined || undefined}
      >
        <dt>{label}</dt>
        <dd>
          {value === undefined ? (
            <Tooltip text="Not built yet">
              <span className="kit-amount-off" tabIndex={0}>
                <span aria-hidden="true">–</span>
                <span className="kit-spoken">not built yet</span>
              </span>
            </Tooltip>
          ) : (
            <span className="kit-amount-value">{value}</span>
          )}
          {note !== undefined && (
            <span className="kit-amount-note">{note}</span>
          )}
        </dd>
      </div>
    ))}
  </dl>
);

export interface PairRow {
  readonly label: string;
  readonly value: ReactNode;
  /** The value is an identifier. */
  readonly mono?: boolean;
  /** More of it, quieter, after the value. */
  readonly note?: string | undefined;
}

/** What a record says of a thing, a line each: narrow enough for a card beside the page's own. */
export const PairList = (props: { readonly pairs: readonly PairRow[] }) => (
  <dl className="kit-pair-rows">
    {props.pairs.map(({ label, value, mono, note }) => (
      <div key={label} className="kit-pair-row">
        <dt>{label}</dt>
        <dd>
          <span data-mono={mono}>{value}</span>
          {note !== undefined && (
            <span className="kit-amount-note"> {note}</span>
          )}
        </dd>
      </div>
    ))}
  </dl>
);
