/**
 * Shares of one whole, of each row under each column: a cell has its number, and a fill that is
 * darker the higher it is. The fill only helps the eye along; the number says it. It is a table, so
 * it is read as one.
 */
import type { ReactNode } from "react";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { numberText } from "./format.ts";
import "./heatmap.css";
import { Icon } from "./icon.tsx";

export interface HeatRow {
  readonly label: string;
  /** What tells the row from another of the same label. */
  readonly id?: string;
  /** One for each column, from 0 to 1; `null` where nothing was measured. */
  readonly values: readonly (number | null)[];
  /** One for each column: true where the number has a mark (`*`) that the legend explains. */
  readonly marked?: readonly boolean[];
  /** One for each column: what the cell says in place of the number, `3 of 3`; the fill stays. */
  readonly words?: readonly string[];
  /** One for each column: what the cell opens. */
  readonly to?: readonly (string | undefined)[];
  /** Something is wrong with the row: a sign before its label, and this, which is read out. */
  readonly warn?: string | undefined;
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
  readonly words: string | undefined;
  readonly to: string | undefined;
}) {
  const { share, marked, words, to } = props;
  const opens = (text: ReactNode) =>
    to === undefined ? (
      text
    ) : (
      <a className="ofs-heat-link" href={to}>
        {text}
      </a>
    );
  if (share === null)
    return (
      <td className="ofs-heat-cell">
        {opens(
          <>
            <span aria-hidden="true">–</span>
            <span className="kit-spoken">not recorded</span>
          </>,
        )}
      </td>
    );
  return (
    <td
      className="ofs-heat-cell"
      data-step={props.as === "decimal" ? scoreStepOf(share) : stepOf(share)}
    >
      {opens(
        <>
          {words ?? (props.as === "decimal" ? decimal(share) : percent(share))}
          {marked && (
            <>
              <span aria-hidden="true">*</span>
              <span className="kit-spoken"> with a note</span>
            </>
          )}
        </>,
      )}
    </td>
  );
}

/** The name of a row, with a sign before it where something is wrong with it. */
const RowName = ({ label, warn }: HeatRow) => (
  <th scope="row" title={label}>
    <span className="ofs-heat-name">
      {warn !== undefined && (
        <span className="ofs-heat-warn">
          <Icon name="warning" size="small" />
          <span className="kit-spoken">{warn}: </span>
        </span>
      )}
      {label}
    </span>
  </th>
);

export function Heatmap(props: {
  /** What the numbers are: its caption. */
  readonly title: string;
  /** Beside the title: `Trials passed`. */
  readonly note?: ReactNode;
  /** What the rows are, the heading of their column: `Task`. */
  readonly axis: string;
  readonly columns: readonly string[];
  /** The rows are named by titles and not by identifiers: their column is wider. */
  readonly named?: "title";
  /** A line under the names of the columns, with something of each. */
  readonly under?: {
    readonly label: string;
    readonly values: readonly (string | undefined)[];
  };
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
  const { title, note, axis, columns, rows, under } = props;
  const { state = READY, as = "percent" } = props;
  const ready = state.kind === "ready" && rows.length > 0 && columns.length > 0;
  return (
    <div
      className="ofs-heat"
      data-named={props.named}
      aria-busy={state.kind === "loading"}
    >
      <table>
        <caption>
          {title}
          {note !== undefined && <span className="ofs-heat-note"> {note}</span>}
        </caption>
        {ready && (
          <>
            <thead>
              <tr>
                <th scope="col" className="ofs-heat-axis">
                  <span className={props.named ? undefined : "kit-spoken"}>
                    {axis}
                  </span>
                </th>
                {columns.map((column) => (
                  <th key={column} scope="col" title={column}>
                    <span className="ofs-heat-name">{column}</span>
                  </th>
                ))}
              </tr>
              {under !== undefined && (
                <tr className="ofs-heat-under">
                  <th scope="row">{under.label}</th>
                  {columns.map((column, at) => (
                    <td key={column}>{under.values[at] ?? "–"}</td>
                  ))}
                </tr>
              )}
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id ?? row.label}>
                  <RowName {...row} />
                  {columns.map((column, at) => (
                    <Cell
                      key={column}
                      share={row.values[at] ?? null}
                      as={as}
                      marked={row.marked?.[at] === true}
                      words={row.words?.[at]}
                      to={row.to?.[at]}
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
