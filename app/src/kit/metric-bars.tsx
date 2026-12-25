/** Counts as bars: the parts of a whole in one bar, and counts by name, each with a bar of its own. */
import { numberText } from "./format.ts";
import { Figure, MetricEmpty } from "./metric.tsx";
import type { Place } from "./place.ts";
import "./metric.css";

/** One part of a whole. Its tone is how its tasks ended. */
export interface Share {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly tone: "ok" | "fail" | "off";
  readonly to?: Place | undefined;
}

const percent = (count: number, of: number) =>
  `${Math.round((100 * count) / of)}%`;

/** The parts as one bar, each as long as its share. Without a part that counts it is an empty track. */
export const ShareBar = (props: {
  /** What the bar says, for a screen reader: `330 completed, 20 failed, 8 cancelled`. */
  readonly label: string;
  readonly parts: readonly Share[];
  readonly size?: "small";
}) => (
  <div
    className="ofs-shares-bar"
    role="img"
    aria-label={props.label}
    data-size={props.size}
  >
    {props.parts
      .filter(({ count }) => count > 0)
      .map(({ id, count, tone }) => (
        <span key={id} data-tone={tone} style={{ flexGrow: count }} />
      ))}
  </div>
);

/** The parts of a whole: one bar, and under it each part with its count and its share. */
export function Shares(props: { readonly parts: readonly Share[] }) {
  const { parts } = props;
  const of = parts.reduce((sum, { count }) => sum + count, 0);
  const said = parts
    .map(({ label, count }) => `${numberText(count)} ${label.toLowerCase()}`)
    .join(", ");
  return (
    <div>
      <ShareBar label={said} parts={parts} />
      <ul className="ofs-shares-legend">
        {parts.map((part) => (
          <li key={part.id}>
            <span className="ofs-shares-mark" data-tone={part.tone} />
            {part.label}
            <Figure text={numberText(part.count)} to={part.to} />
            {of > 0 && (
              <span className="ofs-shares-share">
                {percent(part.count, of)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface BarRow {
  readonly id: string;
  readonly name: string;
  /** Its identifier, where that is not its name: the title of it. */
  readonly known?: string | undefined;
  readonly count: number;
  readonly to?: Place | undefined;
}

/** Counts by name, most first as they are given, each with a bar as long as it is of the largest. */
export function BarRows(props: {
  /** What the rows are: the list's accessible name. */
  readonly label: string;
  readonly rows: readonly BarRow[];
  /** What the counts are of: rework, or something that failed. */
  readonly tone?: "fail";
  /** More room for the names. */
  readonly names?: "wide";
  /** Why there may be no rows. */
  readonly empty: string;
}) {
  const { rows } = props;
  if (rows.length === 0) return <MetricEmpty text={props.empty} />;
  const most = Math.max(1, ...rows.map(({ count }) => count));
  return (
    <ul
      className="ofs-bar-rows"
      aria-label={props.label}
      data-tone={props.tone}
      data-names={props.names}
    >
      {rows.map(({ id, name, known, count, to }) => (
        <li key={id}>
          <span className="ofs-bar-name" title={known ?? name}>
            {name}
          </span>
          <span className="ofs-bar-track" aria-hidden="true">
            <span style={{ width: `${(100 * count) / most}%` }} />
          </span>
          <span className="ofs-bar-count">
            <Figure text={numberText(count)} to={to} />
          </span>
        </li>
      ))}
    </ul>
  );
}
