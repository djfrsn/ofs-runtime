/**
 * One number over a list, as the boards of the Scorers and the Benchmarks pages have it: its name
 * with what it means behind an "i", the number with its sign at the number's size, and a line of
 * what it is counted over. One that nothing counts yet is a dash, off, at its place.
 */
import { Icon } from "./icon.tsx";
import "./score-kpi.css";
import { Tooltip } from "./tooltip.tsx";

export function ScoreKpi(props: {
  readonly label: string;
  /** What the number means, behind the "i" beside its name. */
  readonly info?: string;
  /** As it is read: `81%`, `≥ $13.86`. Null where nothing is recorded. */
  readonly value: string | null;
  /** Smaller words after the number: `of 6`. */
  readonly unit?: string;
  readonly note?: string;
  /** A number of the design that nothing counts yet. */
  readonly notBuilt?: boolean;
  /** One of several in a card: a step smaller, and no "i". */
  readonly small?: boolean;
}) {
  const { label, info, value, unit, note } = props;
  const { notBuilt = false, small = false } = props;
  const absent = notBuilt ? "not built yet" : "not recorded";
  return (
    <div
      className="ofs-score-kpi"
      role="group"
      aria-label={label}
      aria-disabled={notBuilt || undefined}
      data-off={notBuilt || undefined}
      data-small={small || undefined}
    >
      <span className="ofs-score-kpi-label">
        <span className="ofs-score-kpi-name">{label}</span>
        {info !== undefined && (
          <Tooltip text={info} stays>
            <button
              type="button"
              className="ofs-score-kpi-info"
              aria-label={`About ${label}: ${info}`}
            >
              <Icon name="info" />
            </button>
          </Tooltip>
        )}
      </span>
      <span
        className="ofs-score-kpi-value"
        title={notBuilt ? "Not built yet" : undefined}
      >
        {value === null ? (
          <>
            <span aria-hidden="true">–</span>
            <span className="kit-spoken">{absent}</span>
          </>
        ) : (
          value
        )}
        {value !== null && unit !== undefined && (
          <span className="ofs-score-kpi-unit">{unit}</span>
        )}
      </span>
      {note !== undefined && (
        <span className="ofs-score-kpi-note" title={note}>
          {note}
        </span>
      )}
    </div>
  );
}
