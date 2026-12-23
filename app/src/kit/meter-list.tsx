/**
 * Small lists for a card beside the page's own: how far each of several things is towards a
 * threshold, and amounts with what they are of.
 */
import "./meter-list.css";

export interface Meter {
  readonly id: string;
  /** What is counted, as an identifier. */
  readonly name: string;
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
  const { name, kind, bar, line, note } = meter;
  const share = bar === undefined || bar.total <= 0 ? 0 : bar.done / bar.total;
  return (
    <li className="kit-meter">
      <div className="kit-meter-name">
        <span title={name}>{name}</span>
        <span className="kit-meter-kind">{kind}</span>
      </div>
      {bar !== undefined && (
        <>
          <div
            className="kit-meter-track"
            role="img"
            aria-label={`${bar.start}, ${bar.end}`}
          >
            <div
              className="kit-meter-fill"
              style={{
                inlineSize: `${Math.min(1, Math.max(0, share)) * 100}%`,
              }}
            />
          </div>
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
        title={value === undefined ? "Not built yet" : undefined}
      >
        <dt>{label}</dt>
        <dd>
          {value === undefined ? (
            <>
              <span aria-hidden="true">–</span>
              <span className="kit-spoken">not built yet</span>
            </>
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
