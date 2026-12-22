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

/** A trend the size of a word. Its accessible name says the range and the last value. */
export function Sparkline(props: {
  readonly values: readonly (number | null)[];
}) {
  const { values } = props;
  return (
    <svg
      className="ofs-sparkline"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Trend: ${rangeText(values)}`}
    >
      <path d={pathOf(values)} />
    </svg>
  );
}
