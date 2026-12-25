import { rangeText } from "./series.ts";
import "./sparkline.css";

/** The line as an SVG path over a square of 100, broken where a value is missing. */
export function pathOf(values: readonly (number | null)[]): string {
  const known = values.filter((value) => value !== null);
  const low = Math.min(...known);
  const span = Math.max(...known) - low;
  const step = 100 / Math.max(1, values.length - 1);
  let drawing = false;
  return values
    .map((value, index) => {
      if (value === null) {
        drawing = false;
        return "";
      }
      // A line that never changes runs through the middle.
      const y = span === 0 ? 50 : 100 - ((value - low) / span) * 100;
      // A point alone between two gaps is a line of no length, which its round ends make a dot.
      const point = `${drawing ? "L" : "M"}${index * step} ${y}h0`;
      drawing = true;
      return point;
    })
    .join("");
}

/** Where the last value that is known stands, as a line of no length: its round ends make a dot. */
function endOf(values: readonly (number | null)[]): string {
  const at = values.findLastIndex((value) => value !== null);
  const parts = pathOf(values).split(/(?=[ML])/);
  const last = parts.at(-1);
  return at < 0 || last === undefined ? "" : `M${last.slice(1)}`;
}

/** The ground under each unbroken stretch of the line, down to the foot of the square. */
function areaOf(values: readonly (number | null)[]): string {
  return pathOf(values)
    .split(/(?=M)/)
    .map((stretch) => {
      const points = stretch.split(/(?=[ML])/);
      const first = points[0]?.slice(1).split(" ")[0];
      const last = points.at(-1)?.slice(1).split(" ")[0];
      return points.length < 2 ? "" : `${stretch}L${last} 100L${first} 100Z`;
    })
    .join("");
}

/**
 * A trend the size of a word. Its accessible name says the range and the last value. With
 * `series` it is one of several things and has that one's colour, a tint under the line and a dot
 * at its end, and is as high as a card's line of it; `dashed` as its line is in the chart. As
 * `small` it stands right after the number it leads to: in the accent, with the dot and no tint.
 */
export function Sparkline(props: {
  readonly values: readonly (number | null)[];
  readonly series?: number;
  readonly dashed?: boolean;
  readonly small?: boolean;
  /** The range in words, for values that are not read as they are (milliseconds). */
  readonly label?: string | undefined;
}) {
  const { values, series, dashed = false, small = false } = props;
  return (
    <svg
      className="ofs-sparkline"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Trend: ${props.label ?? rangeText(values)}`}
      data-series={series}
      data-dashed={dashed || undefined}
      data-small={small || undefined}
    >
      {series !== undefined && (
        <path className="ofs-sparkline-area" d={areaOf(values)} />
      )}
      <path className="ofs-sparkline-line" d={pathOf(values)} />
      {(series !== undefined || small) && (
        <path className="ofs-sparkline-end" d={endOf(values)} />
      )}
    </svg>
  );
}
