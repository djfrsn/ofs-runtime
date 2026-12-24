/**
 * Amounts of money by name, as the design's Spend and Efficiency boards have them: a row for each
 * with a bar in its own colour as long as its amount is of the largest; an amount that was
 * estimated and one that was not reported are drawn as such. With them, the marks of a legend and
 * the parts of a cost that are not recorded.
 */
import { Figure, MetricEmpty } from "./metric.tsx";
import type { Place } from "./place.ts";
import { Tooltip } from "./tooltip.tsx";
import "./metric-money.css";

export interface AmountRow {
  readonly id: string;
  readonly name: string;
  /** A name as it is written in a file or a log: in the fixed-width face. */
  readonly mono?: boolean;
  /** Quiet words after the name: `384 tasks`. */
  readonly aside?: string | undefined;
  /** What a reader must know of the name, on a line of its own under it, never cut short. */
  readonly under?: string | undefined;
  /** The amount as it is written; a few words where there is none. */
  readonly amount: string;
  /** How long its bar is, of 1. */
  readonly share: number;
  /** `estimated`: worked out, not reported. `none`: nothing to draw a length from. */
  readonly look?: "estimated" | "none" | undefined;
  /** Its colour among the rows: the place of a series, from 1. */
  readonly series: number;
  /** Where the things behind the amount are listed. */
  readonly to?: Place | undefined;
}

/** One more line under the rows, apart from them: a name, what it is, and its amount. */
interface AmountFoot {
  readonly name: string;
  readonly words: string;
  readonly amount: string;
  readonly to?: Place | undefined;
}

const percent = (share: number) =>
  `${Math.round(Math.min(1, Math.max(0, share)) * 1000) / 10}%`;

/** Amounts by name, as they are given, each with a bar as long as its share of the largest. */
export function AmountRows(props: {
  /** What the rows are: the list's accessible name. */
  readonly label: string;
  readonly rows: readonly AmountRow[];
  readonly foot?: AmountFoot | undefined;
  /** Why there may be no rows. */
  readonly empty: string;
}) {
  const { rows, foot } = props;
  if (rows.length === 0 && foot === undefined)
    return <MetricEmpty text={props.empty} />;
  return (
    <div className="ofs-amounts">
      {rows.length === 0 ? (
        <MetricEmpty text={props.empty} />
      ) : (
        <ul className="ofs-amount-rows" aria-label={props.label}>
          {rows.map((row) => (
            <li key={row.id} data-look={row.look}>
              <span
                className="ofs-amount-name"
                data-mono={row.mono}
                title={row.name}
              >
                {row.name}
                {row.aside !== undefined && (
                  <span className="ofs-amount-aside"> · {row.aside}</span>
                )}
                {row.under !== undefined && (
                  <span className="ofs-amount-under">{row.under}</span>
                )}
              </span>
              <span
                className="ofs-amount-track"
                data-series={row.series}
                aria-hidden="true"
              >
                {row.look !== "none" && (
                  <span style={{ width: percent(row.share) }} />
                )}
              </span>
              <span className="ofs-amount-value">
                <Figure text={row.amount} to={row.to} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {foot !== undefined && (
        <div className="ofs-amount-foot">
          <span className="ofs-amount-name">{foot.name}</span>
          <span className="ofs-amount-words">{foot.words}</span>
          <span className="ofs-amount-value">
            <Figure text={foot.amount} to={foot.to} />
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * The parts a board divides a cost into, which the runtime does not record: their legend, there
 * and off.
 */
export const PartsLegendOff = (props: {
  readonly parts: readonly string[];
}) => (
  <Tooltip text="Not built yet">
    <button type="button" className="ofs-parts-legend" aria-disabled="true">
      {props.parts.map((part, index) => (
        <span key={part}>
          <span className="ofs-parts-mark" data-series={index + 1} />
          {part}
        </span>
      ))}
    </button>
  </Tooltip>
);

/** The bar of those parts in a row, there and off, and under it what is recorded in its place. */
export const PartsOff = (props: {
  /** What the bar would say: `the share of tokens, tools and compute`. */
  readonly label: string;
  /** What is recorded: `16.4M in · 318K out`; nothing without it. */
  readonly recorded?: string | undefined;
}) => (
  <div className="ofs-parts-off">
    <Tooltip text="Not built yet">
      <button type="button" className="ofs-parts-bar" aria-disabled="true">
        <span className="ofs-parts-track" />
        <span className="kit-spoken">{props.label}</span>
      </button>
    </Tooltip>
    {props.recorded !== undefined && (
      <span className="ofs-parts-recorded">{props.recorded}</span>
    )}
  </div>
);
