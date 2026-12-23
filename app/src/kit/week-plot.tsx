/**
 * An amount week by week, as the design's Spend and Efficiency boards draw it: a line with a dot
 * on each week, or a column for each, over a scale from nothing to a round amount above the
 * highest. Pointing at a week, or the arrow keys, says its amount and what was counted with it. A
 * table that is not drawn holds the same numbers for who does not see the picture.
 */
import { type KeyboardEvent, type PointerEvent, useState } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import "./trend.css";
import "./week-plot.css";

export interface PlotWeek {
  /** The week's name under the plot: `Nov 16`. */
  readonly name: string;
  /** What is drawn; `null` where there is nothing to draw, which is a gap and never a zero. */
  readonly value: number | null;
  /** The value as it is said: `≥ $4.26`, or the words for none. */
  readonly said: string;
  /** Another count of the week, said with it and not drawn. */
  readonly count?: string | undefined;
  /** Drawn lighter: the week is still running. */
  readonly running?: boolean | undefined;
}

const STEPS = [1, 2, 5];

/** The scale of a plot: its highest value, and the values its lines stand at, highest first. */
interface Scale {
  readonly top: number;
  readonly ticks: readonly number[];
}

/** The scale: a round step, and as many of them as reach a fifth above the highest value. */
function scaleOf(values: readonly (number | null)[]): Scale {
  const most = Math.max(0, ...values.map((value) => value ?? 0));
  if (most === 0) return { top: 1, ticks: [1, 0] };
  const size = 10 ** Math.floor(Math.log10(most));
  const step =
    [size / 10, size, size * 10]
      .flatMap((ten) => STEPS.map((one) => one * ten))
      .find((candidate) => most / candidate <= 4) ?? size * 10;
  const count = Math.max(1, Math.ceil((most * 1.2) / step));
  const ticks = Array.from({ length: count + 1 }, (_, at) =>
    Number(((count - at) * step).toPrecision(12)),
  );
  return { top: count * step, ticks };
}

const downOf = (value: number, top: number) => (1 - value / top) * 100;

/** How far along a week stands, in percent: a point of a line, or the middle of a column. */
const alongOf = (index: number, count: number, columns: boolean) =>
  columns
    ? ((index + 0.5) / count) * 100
    : count < 2
      ? 50
      : (index / (count - 1)) * 100;

/** A column takes this share of its week's room. */
const COLUMN = 0.636;

function Marks(props: {
  readonly weeks: readonly PlotWeek[];
  readonly top: number;
  readonly ticks: readonly number[];
  readonly columns: boolean;
  readonly at: number | null;
}) {
  const { weeks, top, ticks, columns, at } = props;
  const points = weeks.flatMap(({ value }, index) =>
    value === null
      ? []
      : [`${alongOf(index, weeks.length, columns)} ${downOf(value, top)}`],
  );
  let drawing = false;
  const line = weeks
    .map(({ value }, index) => {
      if (value === null) {
        drawing = false;
        return "";
      }
      const point = `${drawing ? "L" : "M"}${alongOf(index, weeks.length, false)} ${downOf(value, top)}`;
      drawing = true;
      return point;
    })
    .join("");
  const room = 100 / weeks.length;
  return (
    <svg
      className="ofs-trend-lines"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {ticks.map((tick) => (
        <path
          key={tick}
          className="ofs-trend-grid"
          data-base={tick === 0 || undefined}
          d={`M0 ${downOf(tick, top)}H100`}
        />
      ))}
      {at !== null && !columns && (
        <path
          className="ofs-trend-at"
          d={`M${alongOf(at, weeks.length, false)} 0V100`}
        />
      )}
      {columns ? (
        weeks.map(({ name, value, running }, index) =>
          value === null ? null : (
            <rect
              key={name}
              className="ofs-week-column"
              data-running={running || undefined}
              data-at={at === index || undefined}
              x={(index + (1 - COLUMN) / 2) * room}
              y={downOf(value, top)}
              width={COLUMN * room}
              height={100 - downOf(value, top)}
            />
          ),
        )
      ) : (
        <>
          <path className="ofs-week-line" d={line} />
          <path
            className="ofs-week-halo"
            d={points.map((point) => `M${point}h0`).join("")}
          />
          <path
            className="ofs-week-dot"
            d={points.map((point) => `M${point}h0`).join("")}
          />
        </>
      )}
    </svg>
  );
}

function Values(props: {
  readonly week: PlotWeek;
  readonly valued: string;
  readonly counted: string | undefined;
  readonly along: number;
}) {
  const { week, valued, counted, along } = props;
  return (
    <div
      className="ofs-trend-values"
      data-side={along > 55 ? "before" : "after"}
      style={{ left: `${along}%` }}
      aria-hidden="true"
    >
      <span className="ofs-trend-time">Week of {week.name}</span>
      <span className="ofs-trend-value">
        <span className="ofs-trend-swatch" data-series={1} />
        <span className="ofs-trend-value-name">{valued}</span>
        <strong>{week.said}</strong>
      </span>
      {counted !== undefined && week.count !== undefined && (
        <span className="ofs-trend-value">
          <span className="ofs-trend-swatch" />
          <span className="ofs-trend-value-name">{counted}</span>
          <strong>{week.count}</strong>
        </span>
      )}
    </div>
  );
}

/** The same numbers, a row for each week, for who does not see the picture. */
const Numbers = (props: {
  readonly title: string;
  readonly weeks: readonly PlotWeek[];
  readonly valued: string;
  readonly counted: string | undefined;
}) => (
  <div className="kit-spoken">
    <table>
      <caption>{props.title}: the numbers</caption>
      <thead>
        <tr>
          <th scope="col">Week of</th>
          <th scope="col">{props.valued}</th>
          {props.counted !== undefined && <th scope="col">{props.counted}</th>}
        </tr>
      </thead>
      <tbody>
        {props.weeks.map((week) => (
          <tr key={week.name}>
            <th scope="row">{week.name}</th>
            <td>{week.said}</td>
            {props.counted !== undefined && <td>{week.count ?? "–"}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Every other week is named under the plot when they are many. */
const namedWeeks = (weeks: readonly PlotWeek[]) => {
  const every = Math.max(1, Math.ceil(weeks.length / 7));
  return weeks.flatMap(({ name }, index) =>
    index % every === 0 ? [{ name, index }] : [],
  );
};

export function WeekPlot(props: {
  /** What is drawn: the accessible name of the plot and of its table. */
  readonly title: string;
  readonly kind: "line" | "columns";
  /** Oldest first. */
  readonly weeks: readonly PlotWeek[];
  /** What a value is, said beside it: `Cost per merged PR`. */
  readonly valued: string;
  /** What the count is, when the weeks have one: `Merged PRs`. */
  readonly counted?: string;
  /** How a step of the scale is written: `$8`. */
  readonly tick: (value: number) => string;
  readonly state?: DataState;
  /** Why there may be nothing to draw. */
  readonly empty: string;
}) {
  const { title, kind, weeks, valued, counted, state = READY } = props;
  const [at, setAt] = useState<number | null>(null);
  const columns = kind === "columns";
  const ready =
    state.kind === "ready" && weeks.some(({ value }) => value !== null);
  if (!ready)
    return (
      <div
        className="ofs-week-none"
        data-kind={kind}
        aria-busy={state.kind === "loading"}
      >
        <InPlace state={state} empty={props.empty} />
      </div>
    );
  const { top, ticks } = scaleOf(weeks.map(({ value }) => value));
  const last = weeks.length - 1;
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / Math.max(1, box.width);
    const index = columns
      ? Math.floor(share * weeks.length)
      : Math.round(share * last);
    setAt(Math.min(last, Math.max(0, index)));
  };
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const from = at ?? (by > 0 ? -1 : weeks.length);
    setAt(Math.min(last, Math.max(0, from + by)));
  };
  const shown = at === null ? undefined : weeks[at];
  return (
    <div className="ofs-trend-plot ofs-week-plot" data-kind={kind}>
      <div className="ofs-trend-ticks" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick} style={{ top: `${downOf(tick, top)}%` }}>
            {props.tick(tick)}
          </span>
        ))}
      </div>
      {/* It takes the focus: the keyboard's way to the weeks of the plot. */}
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
        <Marks
          weeks={weeks}
          top={top}
          ticks={ticks}
          columns={columns}
          at={at}
        />
        {at !== null && shown !== undefined && (
          <Values
            week={shown}
            valued={valued}
            counted={counted}
            along={alongOf(at, weeks.length, columns)}
          />
        )}
        <span className="kit-spoken" role="status">
          {shown === undefined
            ? ""
            : `Week of ${shown.name}: ${valued} ${shown.said}${
                counted !== undefined && shown.count !== undefined
                  ? `, ${counted} ${shown.count}`
                  : ""
              }`}
        </span>
        <Numbers
          title={title}
          weeks={weeks}
          valued={valued}
          counted={counted}
        />
      </div>
      <div className="ofs-trend-times" aria-hidden="true">
        {namedWeeks(weeks).map(({ name, index }) => (
          <span
            key={name}
            data-at={
              columns || weeks.length < 2
                ? undefined
                : index === 0
                  ? "first"
                  : index === last
                    ? "last"
                    : undefined
            }
            style={{ left: `${alongOf(index, weeks.length, columns)}%` }}
          >
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}
