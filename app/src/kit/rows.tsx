/**
 * Rows of one kind of thing under the names of their columns, as the boards of the Scorers and the
 * Benchmarks pages have them: a cell may have a second, quieter line, an identifier, a state or a
 * coloured dot; a row may be a link as a whole, or open in place to say more. It sorts nothing and
 * has no pages: for that there is `Table`.
 */
import { ModelWords } from "./agent-mark.tsx";
import { Fragment, type ReactNode, useState } from "react";
import { Icon } from "./icon.tsx";
import { Link } from "./link.tsx";
import { StatusPill } from "./pill.tsx";
import "./card.css";
import "./rows.css";
import type { State } from "./state-mark.tsx";
import { type Titled, TitleLink } from "./title.tsx";

export interface RowsColumn {
  readonly id: string;
  readonly label: string;
  /** How much of the width it takes, in percent; the columns without one share the rest. */
  readonly share?: number;
  /** A number: it stands at the column's end. */
  readonly end?: boolean;
  /** The rows are in the order of this column, the most first: its name says so. */
  readonly sorted?: boolean;
}

interface RowsCell {
  /** What stands there; undefined where nothing is recorded, which is a dash. */
  readonly text: string | undefined;
  /** Before the text, in its line: the mark of an agent. */
  readonly before?: ReactNode;
  /** Its identifier, where that is not its text: the title of it. */
  readonly known?: string;
  /** Why there is a dash, as its title. */
  readonly why?: string;
  /** An identifier. */
  readonly mono?: boolean;
  /** The name of the row: darker, and where a row is a link, the link. */
  readonly strong?: boolean;
  /** The text is what a task is called: this, with its ticket under it. */
  readonly of?: Titled;
  /** One of several things: a dot in its colour before the text. */
  readonly series?: number;
  /** In place of plain text: its state in a pill with a dot; `bare`, without the dot. */
  readonly state?: State;
  readonly bare?: boolean;
  /** A quieter line under the text: `Worker:` and an identifier. */
  readonly under?: {
    readonly label?: string;
    readonly text: string;
    /** Its identifier, where that is not its text: the title of it. */
    readonly known?: string;
    readonly mono?: boolean;
  };
  /** Under all of that: the way to what the row is of. */
  readonly way?: { readonly text: string; readonly to: string };
}

export interface RowsRow {
  readonly id: string;
  /** The address the whole row opens. */
  readonly to?: string;
  readonly cells: Readonly<Record<string, RowsCell | undefined>>;
  /** What the row says when it is opened in place. */
  readonly more?: ReactNode;
}

const Way = (props: {
  readonly way: NonNullable<RowsCell["way"]>;
  readonly of: string;
}) => (
  <span className="ofs-rows-under">
    <Link
      text={props.way.text}
      to={{ kind: "inside", path: props.way.to }}
      detail={`${props.way.text}: ${props.of}`}
      small
    />
  </span>
);

const Under = (props: NonNullable<RowsCell["under"]>) => (
  <span className="ofs-rows-under">
    {props.label !== undefined && `${props.label} `}
    <span data-mono={props.mono || undefined} title={props.known}>
      {props.text}
    </span>
  </span>
);

function Cell({ cell, to }: { readonly cell: RowsCell; readonly to?: string }) {
  const { text, known, before, why, mono, strong, series } = cell;
  const { state, bare, under, of, way } = cell;
  if (text === undefined)
    return (
      <span className="ofs-rows-none" title={why ?? "Not recorded"}>
        <span aria-hidden="true">–</span>
        <span className="kit-spoken">{why ?? "not recorded"}</span>
      </span>
    );
  const words =
    state === undefined ? (
      <span
        className="ofs-rows-text"
        data-mono={mono || undefined}
        data-strong={strong || undefined}
        title={known ?? text}
      >
        {before}
        {text}
      </span>
    ) : (
      <StatusPill
        state={state}
        word={text}
        detail={why ?? text}
        mark="dot"
        {...(bare === true && { bare })}
      />
    );
  return (
    <>
      <span className="ofs-rows-line">
        {series !== undefined && (
          <span className="ofs-rows-dot" data-series={series} />
        )}
        {to === undefined ? (
          words
        ) : of !== undefined ? (
          <TitleLink of={of} className="ofs-rows-link" href={to} />
        ) : (
          <a className="ofs-rows-link" href={to}>
            {words}
          </a>
        )}
      </span>
      {under !== undefined && <Under {...under} />}
      {way !== undefined && <Way way={way} of={text} />}
    </>
  );
}

const NONE: RowsCell = { text: undefined };

export function Rows(props: {
  /** What the rows are: the accessible name of the table. */
  readonly label: string;
  readonly columns: readonly RowsColumn[];
  readonly rows: readonly RowsRow[];
  /** `wide` is a card by itself, with more room at the sides of a cell. */
  readonly look?: "wide";
  /** The line under a text is a sentence: whole, and each row begins at its top. */
  readonly whole?: boolean;
  /** The rows that are open from the start. */
  readonly firstOpen?: readonly string[];
  /** Why there may be no row. */
  readonly empty?: string;
}) {
  const { label, columns, rows, look, firstOpen = [] } = props;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(firstOpen));
  const opens = rows.some(({ more }) => more !== undefined);
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  const [first] = columns;
  const table = (
    <table
      className="ofs-rows"
      aria-label={label}
      data-look={look}
      data-whole={props.whole || undefined}
      data-single={columns.length === 1 || undefined}
    >
      <colgroup>
        {opens && <col className="ofs-rows-opens" />}
        {columns.map(({ id, share }) => (
          <col
            key={id}
            style={share === undefined ? undefined : { width: `${share}%` }}
          />
        ))}
      </colgroup>
      <thead>
        <tr>
          {opens && (
            <th scope="col">
              <span className="kit-spoken">Open</span>
            </th>
          )}
          {columns.map(({ id, label: name, end, sorted = false }) => (
            <th
              key={id}
              scope="col"
              data-end={end || undefined}
              aria-sort={sorted ? "descending" : undefined}
            >
              {name}
              {sorted && <span aria-hidden="true"> ↓</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td className="ofs-rows-empty" colSpan={columns.length}>
              {props.empty ?? "Nothing recorded"}
            </td>
          </tr>
        )}
        {rows.map(({ id, to, cells, more }) => {
          const shown = open.has(id);
          return (
            <Fragment key={id}>
              <tr
                data-link={to === undefined ? undefined : true}
                data-opens={more === undefined ? undefined : true}
                data-open={shown || undefined}
                onClick={more === undefined ? undefined : () => toggle(id)}
              >
                {opens && (
                  <td className="ofs-rows-toggle">
                    {more !== undefined && (
                      <button
                        type="button"
                        aria-expanded={shown}
                        aria-label={`${shown ? "Close" : "Open"} ${cells[first?.id ?? ""]?.text ?? id}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggle(id);
                        }}
                      >
                        <Icon name={shown ? "open" : "next"} size="small" />
                      </button>
                    )}
                  </td>
                )}
                {columns.map((column, index) => (
                  <td key={column.id} data-end={column.end || undefined}>
                    <Cell
                      cell={cells[column.id] ?? NONE}
                      {...(index === 0 && to !== undefined && { to })}
                    />
                  </td>
                ))}
              </tr>
              {more !== undefined && shown && (
                <tr className="ofs-rows-more">
                  <td />
                  <td colSpan={columns.length}>{more}</td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
  return look === "wide" ? (
    <div className="kit-box ofs-rows-box">{table}</div>
  ) : (
    <div className="ofs-rows-scroll">{table}</div>
  );
}

/** One fact of an opened row: a quiet name and what is so, an identifier where it is one. */
export const RowFact = (props: {
  readonly label: string;
  readonly value: string | undefined;
  readonly mono?: boolean;
  /** Quiet words after the value. */
  readonly after?: string;
  /** Why there is a dash. */
  readonly why?: string;
}) => (
  <span className="ofs-rows-fact">
    {props.label}{" "}
    {props.value === undefined ? (
      <span title={props.why ?? "Not recorded"}>–</span>
    ) : (
      <strong data-mono={props.mono || undefined}>
        <ModelWords text={props.value} />
      </strong>
    )}
    {props.after !== undefined && ` ${props.after}`}
  </span>
);

/** The facts of an opened row, side by side. */
export const RowFacts = (props: { readonly children: ReactNode }) => (
  <div className="ofs-rows-facts">{props.children}</div>
);
