/**
 * How a share of several things went, week by week: a line each in its colour, named at its end,
 * over a scale that begins a little under the lowest of them. The chips over it take a line away
 * and bring it back; pointing at a week, or the arrow keys, says every line's value of that week.
 * A table that is not drawn holds the same numbers for who does not see the lines.
 */
import { type KeyboardEvent, type PointerEvent, useState } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { Icon } from "./icon.tsx";
import "./trend.css";

export interface TrendSeries {
  readonly label: string;
  /** In percent, a value for each time; null where there is none. */
  readonly values: readonly (number | null)[];
  /** Drawn as a dashed line: the second kind of thing in the chart. */
  readonly dashed?: boolean;
}

/** Another count of each time, said with the lines' values and not drawn: `Tasks scored`. */
export interface TrendCount {
  readonly label: string;
  readonly values: readonly (number | null)[];
}

const STEP = 10;

/** Where the scale begins: the ten under the lowest value, and a ten more when that is close. */
function floorOf(series: readonly TrendSeries[]): number {
  const known = series.flatMap(({ values }) =>
    values.filter((value) => value !== null),
  );
  if (known.length === 0) return 0;
  const lowest = Math.min(...known);
  return Math.max(0, Math.floor((lowest - STEP / 2) / STEP) * STEP);
}

const TOP = 100;

/** Five lines or so across, from the floor to a hundred. */
function ticksOf(floor: number): number[] {
  const span = TOP - floor;
  const step = span > 60 ? 25 : span > 50 ? 20 : STEP;
  const ticks: number[] = [];
  for (let tick = TOP; tick >= floor; tick -= step) ticks.push(tick);
  return ticks;
}

/** How far down a value stands, in percent of the plot's height. */
const downOf = (value: number, floor: number) =>
  ((TOP - value) / (TOP - floor)) * 100;

/** How far along a time stands, in percent of the plot's width. */
const alongOf = (index: number, count: number) =>
  count < 2 ? 50 : (index / (count - 1)) * 100;

/** The line over a field of 100 by 100, broken where a value is missing. */
function pathOf(values: readonly (number | null)[], floor: number): string {
  let drawing = false;
  return values
    .map((value, index) => {
      if (value === null) {
        drawing = false;
        return "";
      }
      const point = `${drawing ? "L" : "M"}${alongOf(index, values.length)} ${downOf(value, floor)}h0`;
      drawing = true;
      return point;
    })
    .join("");
}

/** A name's height in percent of the plot, so that two names do not stand in each other. */
const NAME_ROOM = 6.5;

/** Where each line's name stands at the plot's end: at its last value, pushed off its neighbour. */
function endsOf(
  series: readonly { readonly at: number; readonly last: number | null }[],
  floor: number,
): Map<number, number> {
  const wanted = series
    .flatMap(({ at, last }) =>
      last === null ? [] : [{ at, down: downOf(last, floor) }],
    )
    .toSorted((a, b) => a.down - b.down);
  const placed = new Map<number, number>();
  let free = -Infinity;
  for (const { at, down } of wanted) {
    const here = Math.max(down, free);
    placed.set(at, here);
    free = here + NAME_ROOM;
  }
  return placed;
}

const percent = (value: number | null) =>
  value === null ? "–" : `${Math.round(value)}%`;

function Values(props: {
  readonly named: string;
  readonly time: string;
  readonly lines: readonly {
    readonly label: string;
    readonly at: number;
    readonly value: number | null;
  }[];
  readonly count:
    | { readonly label: string; readonly value: number | null }
    | undefined;
  readonly side: "before" | "after";
  readonly along: number;
}) {
  const { named, time, lines, count, side, along } = props;
  return (
    <div
      className="ofs-trend-values"
      data-side={side}
      style={{ left: `${along}%` }}
      aria-hidden="true"
    >
      <span className="ofs-trend-time">
        {named} {time}
      </span>
      {lines.map(({ label, at, value }) => (
        <span key={label} className="ofs-trend-value">
          <span className="ofs-trend-swatch" data-series={at + 1} />
          <span className="ofs-trend-value-name">{label}</span>
          <strong>{percent(value)}</strong>
        </span>
      ))}
      {count !== undefined && (
        <span className="ofs-trend-value">
          <span className="ofs-trend-swatch" />
          <span className="ofs-trend-value-name">{count.label}</span>
          <strong>{count.value ?? "–"}</strong>
        </span>
      )}
    </div>
  );
}

/** The same numbers, a row for each time, for who does not see the lines. */
const Numbers = (props: {
  readonly title: string;
  readonly named: string;
  readonly times: readonly string[];
  readonly series: readonly TrendSeries[];
  readonly count: TrendCount | undefined;
}) => (
  <div className="kit-spoken">
    <table>
      <caption>{props.title}: the numbers</caption>
      <thead>
        <tr>
          <th scope="col">{props.named}</th>
          {props.series.map(({ label }) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
          {props.count !== undefined && (
            <th scope="col">{props.count.label}</th>
          )}
        </tr>
      </thead>
      <tbody>
        {props.times.map((time, index) => (
          <tr key={time}>
            <th scope="row">{time}</th>
            {props.series.map(({ label, values }) => (
              <td key={label}>{percent(values[index] ?? null)}</td>
            ))}
            {props.count !== undefined && (
              <td>{props.count.values[index] ?? "–"}</td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Every other time is named under the plot when they are many; the first and the last always. */
const namedTimes = (times: readonly string[]) => {
  const every = times.length > 8 ? 2 : 1;
  return times.flatMap((time, index) =>
    index % every === 0 ? [{ time, index }] : [],
  );
};

interface Shown extends TrendSeries {
  /** Its place among all the series, hidden ones too: its colour. */
  readonly at: number;
}

/** The grid, a line for each series shown, and the dots: on every time, or on the one pointed at. */
function Lines(props: {
  readonly shown: readonly Shown[];
  readonly floor: number;
  readonly at: number | null;
  readonly each: boolean;
}) {
  const { shown, floor, at, each } = props;
  const length = shown[0]?.values.length ?? 0;
  const along = at === null ? 0 : alongOf(at, length);
  return (
    <svg
      className="ofs-trend-lines"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {ticksOf(floor).map((tick) => (
        <path
          key={tick}
          className="ofs-trend-grid"
          d={`M0 ${downOf(tick, floor)}H100`}
        />
      ))}
      {at !== null && <path className="ofs-trend-at" d={`M${along} 0V100`} />}
      {shown.map(({ label, values, dashed = false, at: place }) => (
        <path
          key={label}
          className="ofs-trend-line"
          data-series={place + 1}
          data-dashed={dashed || undefined}
          d={pathOf(values, floor)}
        />
      ))}
      {each &&
        shown.map(({ label, values, at: place }) => (
          <path
            key={label}
            className="ofs-trend-dot"
            data-series={place + 1}
            data-each
            d={values
              .map((value, index) =>
                value === null
                  ? ""
                  : `M${alongOf(index, values.length)} ${downOf(value, floor)}h0`,
              )
              .join("")}
          />
        ))}
      {at !== null &&
        shown.map(({ label, values, at: place }) => {
          const value = values[at] ?? null;
          return value === null ? null : (
            <path
              key={label}
              className="ofs-trend-dot"
              data-series={place + 1}
              d={`M${along} ${downOf(value, floor)}h0`}
            />
          );
        })}
    </svg>
  );
}

function Plot(props: {
  readonly title: string;
  readonly named: string;
  readonly times: readonly string[];
  readonly series: readonly TrendSeries[];
  readonly hidden: ReadonlySet<string>;
  readonly count: TrendCount | undefined;
  readonly ends: boolean;
}) {
  const { title, named, times, series, hidden, count, ends } = props;
  const [at, setAt] = useState<number | null>(null);
  const floor = floorOf(series);
  const shown: readonly Shown[] = series
    .map((one, index) => ({ ...one, at: index }))
    .filter(({ label }) => !hidden.has(label));
  const names = endsOf(
    shown.map(({ at: place, values }) => ({
      at: place,
      last: values.findLast((value) => value !== null) ?? null,
    })),
    floor,
  );
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / Math.max(1, box.width);
    const index = Math.round(share * (times.length - 1));
    setAt(Math.min(times.length - 1, Math.max(0, index)));
  };
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const from = at ?? (by > 0 ? -1 : times.length);
    setAt(Math.min(times.length - 1, Math.max(0, from + by)));
  };
  const along = at === null ? 0 : alongOf(at, times.length);
  return (
    <div className="ofs-trend-plot" data-ends={ends || undefined}>
      <div className="ofs-trend-ticks" aria-hidden="true">
        {ticksOf(floor).map((tick) => (
          <span key={tick} style={{ top: `${downOf(tick, floor)}%` }}>
            {tick}%
          </span>
        ))}
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard's way to the weeks of the plot */}
      <div
        className="ofs-trend-field"
        role="group"
        aria-label={`${title}: the arrow keys step through the weeks`}
        tabIndex={0}
        onPointerMove={point}
        onPointerLeave={() => setAt(null)}
        onKeyDown={step}
        onBlur={() => setAt(null)}
      >
        <Lines shown={shown} floor={floor} at={at} each={!ends} />
        {ends &&
          shown.map(({ label, at: place }) => {
            const down = names.get(place);
            return down === undefined ? null : (
              <span
                key={label}
                className="ofs-trend-end"
                data-series={place + 1}
                style={{ top: `${down}%` }}
                aria-hidden="true"
              >
                {label}
              </span>
            );
          })}
        {at !== null && (
          <Values
            named={named}
            time={times[at] ?? ""}
            lines={shown.map(({ label, values, at: place }) => ({
              label,
              at: place,
              value: values[at] ?? null,
            }))}
            count={
              count === undefined
                ? undefined
                : { label: count.label, value: count.values[at] ?? null }
            }
            side={along > 55 ? "before" : "after"}
            along={along}
          />
        )}
        <span className="kit-spoken" role="status">
          {at === null
            ? ""
            : `${named} ${times[at]}: ${shown
                .map(
                  ({ label, values }) =>
                    `${label} ${percent(values[at] ?? null)}`,
                )
                .join(", ")}`}
        </span>
      </div>
      <div className="ofs-trend-times" aria-hidden="true">
        {namedTimes(times).map(({ time, index }) => (
          <span
            key={time}
            data-at={
              index === 0
                ? "first"
                : index === times.length - 1
                  ? "last"
                  : undefined
            }
            style={{ left: `${alongOf(index, times.length)}%` }}
          >
            {time}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Trend(props: {
  /** What the lines are of: the accessible name of the plot and of its table. */
  readonly title: string;
  /** What a time is, before its name: `Week of`. */
  readonly named: string;
  /** The name of each time, oldest first. */
  readonly times: readonly string[];
  readonly series: readonly TrendSeries[];
  /** Said with the values of a time, not drawn. */
  readonly count?: TrendCount;
  /** A chip for each line, which takes it away and brings it back, and its name at its end. */
  readonly several?: boolean;
  readonly state?: DataState;
  /** Why there may be nothing to draw. */
  readonly empty?: string;
}) {
  const { title, named, times, series, count, state = READY } = props;
  const { several = false } = props;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const ready =
    state.kind === "ready" &&
    times.length > 0 &&
    series.some(({ values }) => values.some((value) => value !== null));
  const toggle = (label: string) => {
    const next = new Set(hidden);
    if (!next.delete(label)) next.add(label);
    setHidden(next);
  };
  return (
    <div className="ofs-trend" aria-busy={state.kind === "loading"}>
      {several && ready && (
        <div className="ofs-trend-chips" role="group" aria-label="Lines shown">
          {series.map(({ label }, index) => (
            <button
              key={label}
              type="button"
              className="ofs-trend-chip"
              title={label}
              aria-pressed={!hidden.has(label)}
              data-series={index + 1}
              onClick={() => toggle(label)}
            >
              <span className="ofs-trend-box">
                <Icon name="check" size="micro" />
              </span>
              <span className="ofs-trend-chip-name">{label}</span>
            </button>
          ))}
        </div>
      )}
      {ready ? (
        <>
          <Plot
            title={title}
            named={named}
            times={times}
            series={series}
            hidden={hidden}
            count={count}
            ends={several}
          />
          <Numbers
            title={title}
            named={named}
            times={times}
            series={series}
            count={count}
          />
        </>
      ) : (
        <div className="ofs-trend-none">
          <InPlace state={state} empty={props.empty ?? "Nothing recorded"} />
        </div>
      )}
    </div>
  );
}
