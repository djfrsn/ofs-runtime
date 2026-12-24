import { useId } from "react";
import { numberText } from "./format.ts";
import "./progress.css";

/** With more steps than this a segment is no longer told from the next, and a bar is drawn. */
const MOST_SEGMENTS = 24;

/**
 * How much of a known amount is done, as a bar or as one segment for each step. The words beside
 * it say the same. Without a total the bar stays empty and the words say that it is not known.
 */
export function Progress(props: {
  readonly label: string;
  readonly done: number;
  readonly total: number | null;
  readonly look?: "bar" | "segments";
}) {
  const { label, total } = props;
  const id = useId();
  const countable =
    total !== null &&
    Number.isInteger(total) &&
    total > 0 &&
    total <= MOST_SEGMENTS;
  const steps = props.look === "segments" && countable ? total : 0;
  const done = Math.max(0, Math.min(props.done, total ?? props.done));
  const said =
    total === null
      ? `${numberText(done)}, total not known`
      : `${numberText(done)} of ${numberText(total)}`;
  const share = total === null || total <= 0 ? 0 : done / total;
  return (
    <div className="ofs-progress">
      <span id={id} className="ofs-progress-label">
        {label}
      </span>
      <span className="ofs-progress-said">{said}</span>
      <div
        className="ofs-progress-track"
        data-look={steps === 0 ? "bar" : "segments"}
        role="progressbar"
        aria-labelledby={id}
        aria-valuetext={said}
        aria-valuemin={0}
        aria-valuemax={total ?? undefined}
        aria-valuenow={total === null ? undefined : done}
      >
        {steps === 0 ? (
          <span
            className="ofs-progress-fill"
            style={{ transform: `translateX(${(share - 1) * 100}%)` }}
          />
        ) : (
          Array.from({ length: steps }, (_, step) => step + 1).map((step) => (
            <span
              key={step}
              className="ofs-progress-segment"
              data-done={step <= done}
            />
          ))
        )}
      </div>
    </div>
  );
}

/**
 * How much of a thing is somewhere, as a bar alone: the words beside it say the same, so it is
 * hidden from who hears them. `share` is of one; a share that is not nothing is seen.
 */
export const ShareBar = (props: {
  readonly share: number;
  /** In a row of a list, at the width its place has. */
  readonly small?: boolean;
}) => (
  <span className="ofs-share-bar" data-small={props.small} aria-hidden="true">
    <span
      style={{
        width: `${Math.max(1, Math.min(1, Math.max(0, props.share)) * 100)}%`,
      }}
    />
  </span>
);
