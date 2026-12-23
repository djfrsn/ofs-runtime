/**
 * Shares of one whole, of each row under each column: a cell has its number, and a fill that is
 * darker the higher it is. The fill only helps the eye along; the number says it. It is a table, so
 * it is read as one.
 */
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { numberText } from "./format.ts";
import "./heatmap.css";

export interface HeatRow {
  readonly label: string;
  /** One for each column, from 0 to 1; `null` where nothing was measured. */
  readonly values: readonly (number | null)[];
  /** One for each column: true where the number has a mark (`*`) that the legend explains. */
  readonly marked?: readonly boolean[];
}

/** The ramp has five steps, each a fifth of the whole; the last takes the whole too. */
const STEPS = 5;

export const stepOf = (share: number) =>
  Math.min(STEPS, Math.max(1, Math.floor(share * STEPS) + 1));

/** Where each step of a score begins: under the first is the lightest, from the last the darkest. */
const SCORE_STEPS = [0.5, 0.7, 0.85, 0.95];

/** The step of a score of 0 to 1, as the legend of scores names them. */
export const scoreStepOf = (score: number) =>
  1 + SCORE_STEPS.filter((from) => score >= from).length;

const percent = (share: number) => numberText(Math.round(share * 100), "%");

const decimal = (share: number) => share.toFixed(2);

function Cell(props: {
  readonly share: number | null;
  readonly as: "percent" | "decimal";
  readonly marked: boolean;
}) {
  const { share, marked } = props;
  if (share === null)
    return (
      <td className="ofs-heat-cell">
        <span aria-hidden="true">–</span>
        <span className="kit-spoken">not recorded</span>
      </td>
    );
  return (
    <td
      className="ofs-heat-cell"
      data-step={props.as === "decimal" ? scoreStepOf(share) : stepOf(share)}
    >
      {props.as === "decimal" ? decimal(share) : percent(share)}
      {marked && (
        <>
          <span aria-hidden="true">*</span>
          <span className="kit-spoken"> with a note</span>
        </>
      )}
    </td>
  );
}

export function Heatmap(props: {
  /** What the numbers are: its caption. */
  readonly title: string;
  /** What the rows are, the heading of their column: `Task`. */
  readonly axis: string;
  readonly columns: readonly string[];
  readonly rows: readonly HeatRow[];
  readonly state?: DataState;
  /** Why there may be nothing to draw. */
  readonly empty?: string;
  /**
   * How a share is written: `84%`, or as a `decimal` of one, `0.84`. A decimal is a score, and its
   * fill is of the steps `HeatLegend` names.
   */
  readonly as?: "percent" | "decimal";
}) {
  const { title, axis, columns, rows, state = READY, as = "percent" } = props;
  const ready = state.kind === "ready" && rows.length > 0 && columns.length > 0;
  return (
    <div className="ofs-heat" aria-busy={state.kind === "loading"}>
      <table>
        <caption>{title}</caption>
        {ready && (
          <>
            <thead>
              <tr>
                <th scope="col" className="ofs-heat-axis">
                  <span className="kit-spoken">{axis}</span>
                </th>
                {columns.map((column) => (
                  <th key={column} scope="col" title={column}>
                    <span className="ofs-heat-name">{column}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ label, values, marked = [] }) => (
                <tr key={label}>
                  <th scope="row" title={label}>
                    <span className="ofs-heat-name">{label}</span>
                  </th>
                  {columns.map((column, at) => (
                    <Cell
                      key={column}
                      share={values[at] ?? null}
                      as={as}
                      marked={marked[at] === true}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </>
        )}
      </table>
      {!ready && (
        <InPlace state={state} empty={props.empty ?? "Nothing recorded"} />
      )}
    </div>
  );
}

const RAMP = ["< 0.50", "0.50", "0.70", "0.85", "0.95+"];

/** What the fills of scores mean, lightest first, and beside them what a mark on a number means. */
export const HeatLegend = (props: { readonly note?: string }) => (
  <div className="ofs-heat-legend">
    <ol aria-label="The fills of the scores, lowest first">
      {RAMP.map((from, at) => (
        <li key={from}>
          <span className="ofs-heat-cell" data-step={at + 1} />
          {from}
        </li>
      ))}
    </ol>
    {props.note !== undefined && <p>* {props.note}</p>}
  </div>
);
