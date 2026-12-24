/**
 * Day by day: a line of how many of the tasks were done autonomously, over bars of how often a
 * person was needed. A day on which no task ended is a gap in the line and says so. Pointing at a
 * day, or the arrow keys, says its numbers; a table that is not drawn holds the same numbers for
 * who does not see the chart.
 */
import {
  type KeyboardEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { LoadingWord } from "./data-state.tsx";
import { Tooltip } from "./tooltip.tsx";
import "./day-chart.css";

export interface ChartDay {
  /** `Sun Dec 13`: what the day is called where its numbers are said. */
  readonly name: string;
  /** What stands under the day; a chart of many days names some of them. */
  readonly tick?: string | undefined;
  /** Tasks that ended on it. */
  readonly tasks: number;
  /** The share, 0 to 1, over the seven days that end with it. */
  readonly share: number | null;
  /** How often a person was needed. */
  readonly needed: number;
  /** The share of the same day of the period before; not given without a comparison. */
  readonly before?: number | null;
}

const SHARES = [1, 0.75, 0.5, 0.25, 0];
/** Up to so many days, each has room for a word of its own. */
const FEW_DAYS = 14;
/** The least the scale of the bars reaches to, so that one or two do not fill the chart. */
const LEAST = 6;
const MOST_STEPS = 5;
/** How much of a day's place its bar takes, in percent. */
const BAR = 56;

/** The scale of the bars: even steps of 2, 5 or 10, or of ten times those, up to the largest. */
export function neededTicks(most: number): number[] {
  let step = 2;
  for (let ten = 1; most / step > MOST_STEPS; ten *= 10)
    step =
      [2, 5, 10]
        .map((one) => one * ten)
        .find((one) => most / one <= MOST_STEPS) ?? step;
  const top = Math.max(LEAST, Math.ceil(most / step) * step);
  return Array.from(
    { length: Math.round(top / step) + 1 },
    (_, at) => top - at * step,
  );
}

/** The room a letter under the days takes, and the least between two words there, in pixels. */
const LETTER = 6.2;
const APART = 6;
/** The room "No tasks" takes over a day. */
const NONE_ROOM = 8 * LETTER;

/**
 * The words under the days that have room for themselves in a chart so wide; the others are left
 * out. Before the chart is measured every one is there.
 */
export function ticksIn(
  ticks: readonly (string | undefined)[],
  width: number | null,
): (string | undefined)[] {
  if (width === null) return [...ticks];
  let end = Number.NEGATIVE_INFINITY;
  return ticks.map((tick, at) => {
    if (tick === undefined) return undefined;
    const centre = (middle(at, ticks.length) / 100) * width;
    const half = (tick.length * LETTER) / 2;
    if (centre - half < end + APART) return undefined;
    end = centre + half;
    return tick;
  });
}

/** How wide the place of the days is, kept as it changes. */
function useWidth() {
  const place = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = place.current;
    if (element === null) return undefined;
    const measure = () => setWidth(element.clientWidth || null);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return { place, width };
}

/** The middle of a day's place, in percent of the chart's width. */
const middle = (at: number, days: number) => ((at + 0.5) / days) * 100;

const downOf = (share: number) => (1 - share) * 100;

/** The days with a share and none on either side: no line leads to them, so each is a dot. */
const alone = (shares: readonly (number | null)[]) =>
  shares.map((share, at) =>
    (shares[at - 1] ?? null) === null && (shares[at + 1] ?? null) === null
      ? share
      : null,
  );

/** The line, broken where a day has none. */
export function linePath(shares: readonly (number | null)[]): string {
  let drawing = false;
  return shares
    .map((share, at) => {
      if (share === null) {
        drawing = false;
        return "";
      }
      const to = `${drawing ? "L" : "M"}${middle(at, shares.length).toFixed(3)} ${downOf(share).toFixed(3)}h0`;
      drawing = true;
      return to;
    })
    .join("");
}

/** A day without a task has no share: the seven days before it say nothing of that day. */
const shareOf = (day: ChartDay) => (day.tasks === 0 ? null : day.share);

const percent = (share: number | null | undefined) =>
  share === null || share === undefined ? "–" : `${Math.round(share * 100)}%`;

const times = (count: number) =>
  count === 0
    ? "It didn’t need you"
    : `Needed you ${count.toLocaleString("en-US")}×`;

/** What is said of a day, a line each. */
function linesOf(day: ChartDay, beforeName: string | undefined): string[] {
  const before =
    beforeName === undefined ? [] : [`${beforeName}: ${percent(day.before)}`];
  if (day.tasks === 0) return ["No tasks ended. Not counted as 0%.", ...before];
  const ended = `${day.tasks.toLocaleString("en-US")} ${day.tasks === 1 ? "task" : "tasks"} ended`;
  return [
    `${percent(day.share)} done autonomously, 7-day average`,
    `${times(day.needed)} · ${ended}`,
    ...before,
  ];
}

/** The lines across, the bars, the line of the period before and the line of this one. */
function Marks(props: {
  readonly days: readonly ChartDay[];
  readonly top: number;
  readonly compared: boolean;
}) {
  const { days, top, compared } = props;
  const place = 100 / days.length;
  const shares = days.map(shareOf);
  const line = {
    viewBox: "0 0 100 100",
    preserveAspectRatio: "none",
    className: "ofs-day-chart-marks",
  };
  return (
    <>
      <svg className="ofs-day-chart-marks">
        {days.map(({ name, needed }, at) =>
          needed === 0 ? null : (
            <rect
              key={name}
              className="ofs-day-chart-bar"
              x={`${place * (at + (1 - BAR / 100) / 2)}%`}
              y={`${100 - (100 * needed) / top}%`}
              width={`${(place * BAR) / 100}%`}
              height={`${(100 * needed) / top}%`}
            />
          ),
        )}
      </svg>
      <svg {...line}>
        {compared && (
          <path
            className="ofs-day-chart-line"
            data-line="before"
            d={linePath(days.map(({ before = null }) => before))}
          />
        )}
        <path className="ofs-day-chart-line" d={linePath(shares)} />
        <path
          className="ofs-day-chart-line"
          data-line="alone"
          d={linePath(alone(shares))}
        />
      </svg>
    </>
  );
}

/** The same numbers, a row for each day. */
const Numbers = (props: {
  readonly title: string;
  readonly days: readonly ChartDay[];
  readonly beforeName: string | undefined;
}) => (
  <div className="kit-spoken">
    <table>
      <caption>{props.title}: the numbers</caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          <th scope="col">Done autonomously, 7-day average</th>
          <th scope="col">Needed you</th>
          <th scope="col">Tasks that ended</th>
          {props.beforeName !== undefined && (
            <th scope="col">{props.beforeName}</th>
          )}
        </tr>
      </thead>
      <tbody>
        {props.days.map((day) => (
          <tr key={day.name}>
            <th scope="row">{day.name}</th>
            <td>{percent(shareOf(day))}</td>
            <td>{day.needed}</td>
            <td>{day.tasks}</td>
            {props.beforeName !== undefined && <td>{percent(day.before)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** What the marks are. The days on which the factory changed are the design's and not built. */
const Legend = (props: { readonly beforeName: string | undefined }) => (
  <div className="ofs-day-chart-legend">
    <span>
      <span className="ofs-day-chart-swatch" data-of="share" />
      Done autonomously, 7-day average
    </span>
    <span>
      <span className="ofs-day-chart-swatch" data-of="needed" />
      Needed you
    </span>
    {props.beforeName !== undefined && (
      <span>
        <span className="ofs-day-chart-swatch" data-of="before" />
        {props.beforeName}
      </span>
    )}
    <Tooltip text="Not built yet">
      <button type="button" aria-disabled="true">
        <span className="ofs-day-chart-marker" aria-hidden="true">
          1
        </span>
        A change to the factory or the runtime
      </button>
    </Tooltip>
  </div>
);

/** The place of the days, which the pointer and the arrow keys step through. */
function Field(props: {
  readonly title: string;
  readonly days: readonly ChartDay[];
  readonly top: number;
  readonly beforeName: string | undefined;
  readonly shown: number | undefined;
  /** Each day has room for a word of its own. */
  readonly worded: boolean;
}) {
  const { title, days, top, beforeName } = props;
  const [pointed, setAt] = useState<number | null>(null);
  const at = pointed ?? props.shown ?? null;
  const last = days.length - 1;
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / Math.max(1, box.width);
    setAt(Math.min(last, Math.max(0, Math.floor(share * days.length))));
  };
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const from = at ?? (by > 0 ? -1 : days.length);
    setAt(Math.min(last, Math.max(0, from + by)));
  };
  const day = at === null ? undefined : days[at];
  const along = middle(at ?? 0, days.length);
  const place = 100 / days.length;
  const lines = day === undefined ? [] : linesOf(day, beforeName);
  return (
    // It takes the focus: the keyboard's way to the days of the chart.
    <div
      className="ofs-day-chart-field"
      role="group"
      aria-label={`${title}: the arrow keys step through the days`}
      tabIndex={0}
      onPointerMove={point}
      onPointerLeave={() => setAt(null)}
      onKeyDown={step}
      onBlur={() => setAt(null)}
    >
      <div className="ofs-day-chart-grid" aria-hidden="true">
        {SHARES.map((share) => (
          <span key={share} style={{ top: `${downOf(share)}%` }} />
        ))}
        {day !== undefined && (
          <span
            className="ofs-day-chart-at"
            style={{ left: `${along - place / 2}%`, width: `${place}%` }}
          />
        )}
      </div>
      <Marks days={days} top={top} compared={beforeName !== undefined} />
      {props.worded && (
        <div className="ofs-day-chart-each" aria-hidden="true">
          {days.map(({ name, tasks }, index) => (
            <span key={name} data-at={index === at}>
              {tasks === 0 ? "No tasks" : ""}
            </span>
          ))}
        </div>
      )}
      {day !== undefined && (
        <div
          className="ofs-day-chart-values"
          style={
            along > 50 ? { right: `${100 - along}%` } : { left: `${along}%` }
          }
          aria-hidden="true"
        >
          <strong>{day.name}</strong>
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      )}
      <span className="kit-spoken" role="status">
        {day === undefined ? "" : `${day.name}: ${lines.join(". ")}`}
      </span>
    </div>
  );
}

export function DayChart(props: {
  /** What it is of: the accessible name of the chart and of its table. */
  readonly title: string;
  readonly days: readonly ChartDay[];
  /** Drawn in grey: too little is behind it to lean on it. */
  readonly faint?: boolean;
  /** What the period before is called, when it is drawn beside this one: `Previous 30 days`. */
  readonly beforeName?: string | undefined;
  readonly loading?: boolean;
  /** The day whose numbers are shown, for the workbench. */
  readonly at?: number;
}) {
  const { title, days, faint = false, beforeName, loading = false } = props;
  const ticks = neededTicks(Math.max(0, ...days.map(({ needed }) => needed)));
  const top = ticks[0] ?? LEAST;
  const { place, width } = useWidth();
  const worded =
    days.length <= FEW_DAYS &&
    (width === null || width / days.length >= NONE_ROOM);
  const ticksUnder = ticksIn(
    days.map(({ tick }) => tick),
    width,
  );
  return (
    <div className="ofs-day-chart" data-faint={faint} aria-busy={loading}>
      <div className="ofs-day-chart-plot">
        <div
          className="ofs-day-chart-ticks"
          data-side="before"
          aria-hidden="true"
        >
          <span className="ofs-day-chart-head">Done</span>
          {SHARES.map((share) => (
            <span key={share} style={{ top: `${downOf(share)}%` }}>
              {percent(share)}
            </span>
          ))}
        </div>
        {loading || days.length === 0 ? (
          <div className="ofs-day-chart-field" data-empty="true">
            {loading && <LoadingWord label="Loading" />}
          </div>
        ) : (
          <Field
            title={title}
            days={days}
            top={top}
            beforeName={beforeName}
            shown={props.at}
            worded={worded}
          />
        )}
        <div
          className="ofs-day-chart-ticks"
          data-side="after"
          aria-hidden="true"
        >
          <span className="ofs-day-chart-head">Needed you</span>
          {ticks.map((tick) => (
            <span key={tick} style={{ top: `${100 - (100 * tick) / top}%` }}>
              {tick.toLocaleString("en-US")}
            </span>
          ))}
        </div>
        <div ref={place} className="ofs-day-chart-times" aria-hidden="true">
          {days.map(({ name }, index) => {
            const tick = ticksUnder[index];
            return tick === undefined ? null : (
              <span
                key={name}
                style={{ left: `${middle(index, days.length)}%` }}
              >
                {tick}
              </span>
            );
          })}
        </div>
      </div>
      <Legend beforeName={beforeName} />
      <Numbers title={title} days={days} beforeName={beforeName} />
    </div>
  );
}
