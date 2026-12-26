/** A few rows of numbers under their names, and rows that open to show what was counted. */
import { type ReactNode, useId, useState } from "react";
import { Icon } from "./icon.tsx";
import { Figure, MetricEmpty } from "./metric.tsx";
import { type Share, ShareBar } from "./metric-bars.tsx";
import { addressOf, type Place } from "./place.ts";
import { PullNamed, type ShownPull } from "./pull-mark.tsx";
import { Sparkline } from "./sparkline.tsx";
import { ShellText } from "./syntax-text.tsx";
import { type Titled, TitleLink } from "./title.tsx";
import "./metric.css";

/** What stands in a cell: words, a number that may lead somewhere, or the parts of a whole. */
export type FigureCell =
  | { readonly kind: "text"; readonly text: string }
  | {
      readonly kind: "mono";
      readonly text: string;
      /** Before the words, in their line: the mark of an agent. */
      readonly before?: ReactNode;
    }
  /** What a thing is called, with its identifier as the title. */
  | { readonly kind: "name"; readonly text: string; readonly known: string }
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
    }
  /** Words on one line, cut where the cell ends; a link with a place, after a quiet lead. */
  | {
      readonly kind: "line";
      readonly lead?: string | undefined;
      readonly text: string;
      /** Its identifier, where that is not its text: the title of it. */
      readonly known?: string;
      readonly to?: Place | undefined;
      /** Quiet words after it: `merged`. */
      readonly aside?: string | undefined;
      /** A name as it is written in a file or a log: in the fixed-width face. */
      readonly mono?: boolean;
    }
  /** What a task is called, as the way to it. */
  | { readonly kind: "title"; readonly of: Titled; readonly to: Place }
  /** A line the size of a word: how the number of the row went. */
  | {
      readonly kind: "trend";
      readonly values: readonly (number | null)[];
    }
  /** A pull request, by its mark. */
  | { readonly kind: "pull"; readonly pull: ShownPull }
  /** An amount, set strong at the end of its row. */
  | { readonly kind: "amount"; readonly text: string };

export interface FigureColumn {
  readonly id: string;
  /** Empty for a column that needs no name, when a screen reader is told what it is: `said`. */
  readonly label: string;
  readonly said?: string;
  /** At the end of its column, as numbers stand. */
  readonly end?: boolean;
  /** Its share of the table's width, in percent; the columns then keep their widths. */
  readonly share?: number;
}

export interface FigureRow {
  readonly id: string;
  readonly cells: Readonly<Record<string, FigureCell>>;
}

type LineCell = Extract<FigureCell, { kind: "line" }>;

function LineView(props: LineCell) {
  const { lead, text, known = text, to, aside, mono } = props;
  const address = to === undefined ? undefined : addressOf(to);
  return (
    <span className="ofs-figure-line" data-mono={mono}>
      {lead !== undefined && <span className="ofs-figure-lead">{lead}</span>}
      {address === undefined ? (
        <span title={known}>{text}</span>
      ) : (
        <a
          href={address}
          title={known}
          // A place outside opens in a tab that cannot reach back to this page.
          {...(to?.kind === "outside" && {
            target: "_blank",
            rel: "noopener noreferrer",
          })}
        >
          {text}
          {to?.kind === "outside" && (
            <span className="kit-spoken"> (opens in a new tab)</span>
          )}
        </a>
      )}
      {aside !== undefined && <span className="ofs-figure-lead">{aside}</span>}
    </span>
  );
}

function CellView({ cell }: { readonly cell: FigureCell }) {
  if (cell.kind === "figure") return <Figure text={cell.text} to={cell.to} />;
  if (cell.kind === "shares")
    return <ShareBar label={cell.label} parts={cell.parts} size="small" />;
  if (cell.kind === "trend") return <Sparkline values={cell.values} />;
  if (cell.kind === "line") return <LineView {...cell} />;
  if (cell.kind === "title")
    return (
      <TitleLink
        of={cell.of}
        className="ofs-figure-title"
        href={addressOf(cell.to)}
      />
    );
  if (cell.kind === "pull") return <PullNamed pull={cell.pull} />;
  if (cell.kind === "name") return <span title={cell.known}>{cell.text}</span>;
  if (cell.kind === "mono")
    return (
      <>
        {cell.before}
        {cell.text}
      </>
    );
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
      <table
        aria-label={label}
        data-fixed={columns.some(({ share }) => share !== undefined)}
      >
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.id}
                scope="col"
                data-end={column.end}
                style={
                  column.share === undefined
                    ? undefined
                    : { width: `${column.share}%` }
                }
              >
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
  /** Those of the lines that are shell commands: their words are coloured. */
  readonly commands?: readonly string[];
}

function Opening(props: {
  readonly row: OpeningRow;
  readonly head: readonly [string, string, string];
}) {
  const { row, head } = props;
  const [open, setOpen] = useState(false);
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
          <li key={line}>
            {row.commands?.includes(line) ? (
              <ShellText text={line} shown={open} />
            ) : (
              line
            )}
          </li>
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
  readonly empty: string;
}) {
  const { head, rows } = props;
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
          <Opening key={row.id} row={row} head={head} />
        ))}
      </ul>
    </div>
  );
}
