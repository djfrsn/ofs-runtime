/**
 * How the series of a chart are told apart: each has a colour and a shape of its own, a pattern
 * where it is a bar and a dash where it is a line. Both follow the place of the series.
 */
import { useState } from "react";
import { tokenPx } from "./token.ts";

const COLOURS = [
  "var(--ofs-chart-blue)",
  "var(--ofs-chart-orange)",
  "var(--ofs-chart-purple)",
  "var(--ofs-chart-green)",
  "var(--ofs-chart-pink)",
];

/** A colour is never used twice in a chart, so this many series are drawn. */
export const MOST_SERIES = COLOURS.length;

export const colourOf = (index: number) => COLOURS[index] ?? "none";

const patternId = (chart: string, index: number) => `${chart}-${index}`;

export const fillOf = (chart: string, index: number) =>
  `url(#${patternId(chart, index)})`;

/** Within a tile of 1 by 1: the first is solid, the others leave a part of the tile light. */
const TILES = [
  "M0 0h1v1H0z",
  "M0 0h.5v1H0z",
  "M0 0h1v.5H0z",
  "M.25 .25h.5v.5h-.5z",
  "M0 0h1v.25H.25V1H0z",
];
const TURNS = [0, 45, 0, 45, 0];

/** The patterns of a chart, for its bars and for its legend. */
export function Patterns(props: {
  readonly chart: string;
  readonly count: number;
}) {
  const { chart, count } = props;
  const [tile] = useState(() => tokenPx("size-chart-hatch"));
  return (
    <svg className="ofs-chart-patterns" aria-hidden="true">
      <defs>
        {TILES.slice(0, count).map((path, index) => (
          <pattern
            key={path}
            id={patternId(chart, index)}
            width="1"
            height="1"
            patternUnits="userSpaceOnUse"
            patternTransform={`rotate(${TURNS[index] ?? 0}) scale(${tile})`}
          >
            <path
              className="ofs-chart-tile"
              d="M0 0h1v1H0z"
              fill={colourOf(index)}
            />
            <path d={path} fill={colourOf(index)} />
          </pattern>
        ))}
      </defs>
    </svg>
  );
}

/**
 * Names each series that is drawn beside its mark, and sends a reader to the table for the others.
 * The words keep the colour of text.
 */
export function Legend(props: {
  readonly chart: string;
  /** Every series of the chart. */
  readonly labels: readonly string[];
  readonly line: boolean;
  /** The table is there: a chart that loads, failed or is empty has none. */
  readonly table: boolean;
}) {
  const { chart, labels, line, table } = props;
  const undrawn = table ? labels.length - MOST_SERIES : 0;
  return (
    <ul className="ofs-chart-legend">
      {labels.slice(0, MOST_SERIES).map((label, index) => (
        <li key={label}>
          <svg className="ofs-chart-swatch" aria-hidden="true">
            {line ? (
              <line
                className="ofs-chart-stroke"
                data-series={index + 1}
                x1="0"
                x2="100%"
                y1="50%"
                y2="50%"
                stroke={colourOf(index)}
              />
            ) : (
              <rect
                width="100%"
                height="100%"
                fill={fillOf(chart, index)}
                stroke={colourOf(index)}
              />
            )}
          </svg>
          <span className="ofs-chart-label" title={label}>
            {label}
          </span>
        </li>
      ))}
      {undrawn > 0 && <li>{undrawn} more, not drawn: see the table</li>}
    </ul>
  );
}
