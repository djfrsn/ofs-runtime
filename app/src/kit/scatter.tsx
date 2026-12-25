/**
 * Things by two numbers of each: where one stands against the others. Each is a dot in its colour
 * with its name and its two numbers beside it, over a grid; across is from nothing to a little past
 * the most, up is from a little under the least to the top of the scale. A table that is not drawn
 * holds the same numbers. Six are drawn; the table has all of them.
 */
import { type DataState, InPlace, READY } from "./data-state.tsx";
import "./scatter.css";

export interface ScatterPoint {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  /** Its colour, by its place among the things of the page; without it, by its place here. */
  readonly series?: number;
  /** Where the number that goes up likely is: a line through the dot, from one to the other. */
  readonly likely?: { readonly low: number; readonly high: number } | undefined;
}

/** One of the two numbers: what it is, and how it is written. */
export interface ScatterAxis {
  readonly label: string;
  readonly write: (value: number) => string;
  /** How the scale writes it, where that is another way: `75%`. */
  readonly tick?: (value: number) => string;
  /** Where up begins; without it, a little under the least. */
  readonly from?: number;
}

const MOST = 6;
const PARTS = 4;

/** A step across: a quarter of a little more than the most, with one digit that counts. */
export function stepOf(most: number): number {
  if (!(most > 0)) return 0.25;
  const raw = (most * 1.15) / PARTS;
  const power = 10 ** Math.floor(Math.log10(raw));
  return Number((Math.ceil(raw / power - 1e-9) * power).toPrecision(12));
}

/** Where up begins and in what steps it goes to the top: tenths, or more when the least is far down. */
export function upOf(least: number, top: number): number[] {
  const tenth = top / 10;
  const floor = Math.max(0, Math.floor((least - tenth / 2) / tenth) * tenth);
  const span = top - floor;
  const step =
    span > 6 * tenth ? 2.5 * tenth : span > 4 * tenth ? 2 * tenth : tenth;
  const ticks: number[] = [];
  for (let tick = top; tick >= floor - 1e-9; tick -= step)
    ticks.push(Number(tick.toPrecision(12)));
  return ticks;
}

const share = (value: number, from: number, to: number) =>
  `${Math.min(100, Math.max(0, ((value - from) / (to - from)) * 100))}%`;

/** `, likely between 0.73 and 0.97`; nothing where there is no range. */
const likelyWords = ({ likely }: ScatterPoint, { write }: ScatterAxis) =>
  likely === undefined
    ? ""
    : `, likely between ${write(likely.low)} and ${write(likely.high)}`;

const wordsOf = (point: ScatterPoint, x: ScatterAxis, y: ScatterAxis) =>
  `${point.label}: ${y.label.toLowerCase()} ${y.write(point.y)}${likelyWords(point, y)}, ${x.label.toLowerCase()} ${x.write(point.x)}`;

function Drawing(props: {
  readonly name: string;
  readonly points: readonly ScatterPoint[];
  readonly x: ScatterAxis;
  readonly y: ScatterAxis;
  readonly top: number;
}) {
  const { name, points, x, y, top } = props;
  const drawn = points.slice(0, MOST);
  const step = stepOf(Math.max(...drawn.map((point) => point.x)));
  const across = Array.from({ length: PARTS + 1 }, (_, at) =>
    Number((at * step).toPrecision(12)),
  );
  const xEnd = step * PARTS;
  const least =
    y.from ?? Math.min(...drawn.map((point) => point.likely?.low ?? point.y));
  const up = upOf(least, top);
  const floor = up.at(-1) ?? 0;
  return (
    <div className="ofs-scatter">
      <span className="ofs-scatter-up" aria-hidden="true">
        {y.label}
      </span>
      <div className="ofs-scatter-ticks" data-axis="y" aria-hidden="true">
        {up.map((tick) => (
          <span key={tick} style={{ top: share(top - tick, 0, top - floor) }}>
            {(y.tick ?? y.write)(tick)}
          </span>
        ))}
      </div>
      <div className="ofs-scatter-field" role="group" aria-label={name}>
        <svg className="ofs-scatter-grid" aria-hidden="true">
          {up.map((tick) => (
            <line
              key={tick}
              x1="0"
              x2="100%"
              y1={share(top - tick, 0, top - floor)}
              y2={share(top - tick, 0, top - floor)}
            />
          ))}
          {across.map((tick) => (
            <line
              key={tick}
              y1="0"
              y2="100%"
              x1={share(tick, 0, xEnd)}
              x2={share(tick, 0, xEnd)}
            />
          ))}
        </svg>
        {drawn.map(
          ({ label, series, likely, x: at }, index) =>
            likely !== undefined && (
              <span
                key={`${label} likely`}
                className="ofs-scatter-likely"
                data-series={series ?? index + 1}
                aria-hidden="true"
                style={{
                  left: share(at, 0, xEnd),
                  top: share(top - likely.high, 0, top - floor),
                  bottom: share(likely.low - floor, 0, top - floor),
                }}
              />
            ),
        )}
        {drawn.map((point, index) => {
          const before = point.x > xEnd / 2;
          return (
            <div
              key={point.label}
              className="ofs-scatter-point"
              data-series={point.series ?? index + 1}
              data-side={before ? "before" : "after"}
              style={{
                left: share(point.x, 0, xEnd),
                top: share(top - point.y, 0, top - floor),
              }}
              role="img"
              aria-label={wordsOf(point, x, y)}
            >
              <span className="ofs-scatter-dot" />
              <span className="ofs-scatter-name" aria-hidden="true">
                <strong>{point.label}</strong>
                <span>
                  {y.write(point.y)} · {x.write(point.x)}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="ofs-scatter-ticks" data-axis="x" aria-hidden="true">
        {across.map((tick) => (
          <span key={tick} style={{ left: share(tick, 0, xEnd) }}>
            {x.write(tick)}
          </span>
        ))}
      </div>
      <span className="ofs-scatter-across" aria-hidden="true">
        {x.label}
      </span>
    </div>
  );
}

const Numbers = (props: {
  readonly title: string;
  readonly named: string;
  readonly points: readonly ScatterPoint[];
  readonly x: ScatterAxis;
  readonly y: ScatterAxis;
}) => (
  <div className="kit-spoken">
    <table>
      <caption>{props.title}: the numbers</caption>
      <thead>
        <tr>
          <th scope="col">{props.named}</th>
          <th scope="col">{props.y.label}</th>
          <th scope="col">{props.x.label}</th>
        </tr>
      </thead>
      <tbody>
        {props.points.map((point) => (
          <tr key={point.label}>
            <th scope="row">{point.label}</th>
            <td>
              {props.y.write(point.y)}
              {likelyWords(point, props.y)}
            </td>
            <td>{props.x.write(point.x)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export function Scatter(props: {
  /** What is drawn: the accessible name of the field and of its table. */
  readonly title: string;
  /** What the things are, the heading of their column in the table: `Configuration`. */
  readonly named: string;
  /** Across, and up. */
  readonly x: ScatterAxis;
  readonly y: ScatterAxis;
  /** Where up ends: 1 for a score. */
  readonly top: number;
  readonly points: readonly ScatterPoint[];
  readonly state?: DataState;
  /** Why there may be nothing to draw. */
  readonly empty?: string;
}) {
  const { title, named, x, y, top, points, state = READY } = props;
  const ready = state.kind === "ready" && points.length > 0;
  const undrawn = points.length - MOST;
  return (
    <div className="ofs-scatter-box" aria-busy={state.kind === "loading"}>
      {ready ? (
        <>
          <Drawing name={title} points={points} x={x} y={y} top={top} />
          {undrawn > 0 && (
            <p className="ofs-scatter-more">
              {undrawn} more, not drawn: the configurations are all in the table
              beside this.
            </p>
          )}
          <Numbers title={title} named={named} points={points} x={x} y={y} />
        </>
      ) : (
        <div className="ofs-scatter-none">
          <InPlace state={state} empty={props.empty ?? "Nothing recorded"} />
        </div>
      )}
    </div>
  );
}
