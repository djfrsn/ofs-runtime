/** A few rows of numbers under their names, and rows that open to show what was counted. */
import { useId, useState } from "react";
import { Icon } from "./icon.tsx";
import { Figure, MetricEmpty } from "./metric.tsx";
import { type Share, ShareBar } from "./metric-bars.tsx";
import type { Place } from "./place.ts";
import "./metric.css";

/** What stands in a cell: words, a number that may lead somewhere, or the parts of a whole. */
export type FigureCell =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "mono"; readonly text: string }
  | { readonly kind: "quiet"; readonly text: string }
  | {
      readonly kind: "figure";
      readonly text: string;
      readonly to?: Place | undefined;
    }
  | {
      readonly kind: "shares";
      readonly label: string;
      readonly parts: readonly Share[];
    };

export interface FigureColumn {
  readonly id: string;
  /** Empty for a column that needs no name, when a screen reader is told what it is: `said`. */
  readonly label: string;
  readonly said?: string;
  /** At the end of its column, as numbers stand. */
  readonly end?: boolean;
}

export interface FigureRow {
  readonly id: string;
  readonly cells: Readonly<Record<string, FigureCell>>;
}

function CellView({ cell }: { readonly cell: FigureCell }) {
  if (cell.kind === "figure") return <Figure text={cell.text} to={cell.to} />;
  if (cell.kind === "shares")
    return <ShareBar label={cell.label} parts={cell.parts} size="small" />;
  return cell.text;
}

/** A few rows of numbers under their names: no order to choose and no pages. */
export function FigureTable(props: {
  /** What the rows are: the table's accessible name. */
  readonly label: string;
  readonly columns: readonly FigureColumn[];
  readonly rows: readonly FigureRow[];
  /** Why there may be no rows. */
  readonly empty: string;
}) {
  const { label, columns, rows } = props;
  if (rows.length === 0) return <MetricEmpty text={props.empty} />;
  return (
    <div className="ofs-figure-table">
      <table aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.id} scope="col" data-end={column.end}>
                {column.label}
                {column.said !== undefined && (
                  <span className="kit-spoken">{column.said}</span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map(({ id, end }) => {
                const cell = row.cells[id];
                return (
                  <td key={id} data-end={end} data-look={cell?.kind}>
                    {cell !== undefined && <CellView cell={cell} />}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface OpeningRow {
  readonly id: string;
  readonly name: string;
  /** The count, as it is written, and where what was counted is listed. */
  readonly count: string;
  readonly to?: Place | undefined;
  /** In what: `6 tasks`. */
  readonly within: string;
  /** What the row shows when it is open, a line each. */
  readonly lines: readonly string[];
}

function Opening(props: {
  readonly row: OpeningRow;
  readonly head: readonly [string, string, string];
  readonly first: boolean;
}) {
  const { row, head } = props;
  const [open, setOpen] = useState(props.first);
  const id = useId();
  return (
    <li data-open={open}>
      <div className="ofs-opening-row">
        <button
          type="button"
          className="ofs-opening-name"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          <Icon name="chevron" size="small" />
          <span>{row.name}</span>
        </button>
        <span className="ofs-opening-end">
          <span className="kit-spoken">{head[1]} </span>
          <Figure text={row.count} to={row.to} />
        </span>
        <span className="ofs-opening-in">
          <span className="kit-spoken">{head[2]} </span>
          {row.within}
        </span>
      </div>
      <ul id={id} hidden={!open}>
        {row.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </li>
  );
}

/** Rows that open: a name, its count and in how many, and under it a few of what was counted. */
export function OpeningRows(props: {
  /** The names of the three columns. */
  readonly head: readonly [string, string, string];
  readonly rows: readonly OpeningRow[];
  /** Open from the start, by the row's id. */
  readonly open?: readonly string[];
  readonly empty: string;
}) {
  const { head, rows, open = [] } = props;
  if (rows.length === 0) return <MetricEmpty text={props.empty} />;
  return (
    <div className="ofs-opening-rows">
      <div className="ofs-opening-head" aria-hidden="true">
        <span>{head[0]}</span>
        <span className="ofs-opening-end">{head[1]}</span>
        <span className="ofs-opening-end">{head[2]}</span>
      </div>
      <ul>
        {rows.map((row) => (
          <Opening
            key={row.id}
            row={row}
            head={head}
            first={open.includes(row.id)}
          />
        ))}
      </ul>
    </div>
  );
}
