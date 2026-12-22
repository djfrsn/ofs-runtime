import { type ReactNode, useState } from "react";
import { Button, IconButton } from "./button.tsx";
import { type DataState, InPlace, LoadingWord, READY } from "./data-state.tsx";
import { numberText } from "./format.ts";
import { Icon } from "./icon.tsx";
import { addressOf } from "./place.ts";
import {
  type Column,
  nextSort,
  type Sort,
  sorted,
  type TableRow,
} from "./table-order.ts";
import { ValueView, wordsOf } from "./value.tsx";
import "./table.css";

/** How many rows a table that loads holds the height of, when it is not told. */
const ROWS_HELD = 5;

function HeaderCell(props: {
  readonly column: Column;
  readonly sort: Sort | null;
  readonly onSort: () => void;
}) {
  const { column, sort, onSort } = props;
  const { label, type, size = "fill" } = column;
  if (type === "sparkline")
    return (
      <th scope="col" data-size={size}>
        {label}
      </th>
    );
  const direction = sort?.column === column.id ? sort.direction : "none";
  return (
    <th scope="col" aria-sort={direction} data-type={type} data-size={size}>
      <button type="button" className="ofs-table-sort" onClick={onSort}>
        <span>{label}</span>
        <span className="ofs-table-arrow" data-direction={direction}>
          <Icon name={direction === "descending" ? "down" : "up"} />
        </span>
      </button>
    </th>
  );
}

function BodyRow(props: {
  readonly row: TableRow;
  readonly columns: readonly Column[];
}) {
  const { row, columns } = props;
  const address = row.to && addressOf(row.to);
  const outside = row.to?.kind === "outside";
  const carrier = columns.find(({ type }) => type !== "link")?.id;
  return (
    <tr data-link={address !== undefined && carrier !== undefined}>
      {columns.map(({ id, type }) => {
        const value = row.cells[id];
        const shown = <ValueView value={value} />;
        return (
          <td
            key={id}
            data-type={type}
            title={value && (wordsOf(value) || undefined)}
          >
            {address !== undefined && id === carrier ? (
              <a
                className="ofs-table-link"
                href={address}
                target={outside ? "_blank" : undefined}
                rel={outside ? "noopener noreferrer" : undefined}
              >
                <span className="ofs-table-words">{shown}</span>
                {outside && (
                  <span className="kit-spoken">(opens in a new tab)</span>
                )}
              </a>
            ) : (
              <div className="ofs-table-words">{shown}</div>
            )}
          </td>
        );
      })}
    </tr>
  );
}

const rowsHigh = (rows: number) => `calc(${rows} * var(--ofs-size-row))`;

/** Rows' height without rows: while they load, and under a page that is not full. */
function Held(props: { readonly rows: number; readonly columns: number }) {
  return (
    <tr aria-hidden="true">
      <td
        className="ofs-table-held"
        colSpan={props.columns}
        style={{ height: rowsHigh(props.rows) }}
      />
    </tr>
  );
}

function PageButton(props: {
  readonly direction: "previous" | "next";
  readonly off: boolean;
  readonly onPress: () => void;
}) {
  const { direction, off, onPress } = props;
  return (
    // Not `disabled`, which would drop the keyboard's place when the last page is reached.
    <IconButton
      label={`${direction === "next" ? "Next" : "Previous"} page`}
      icon={<Icon name={direction} />}
      aria-disabled={off}
      onClick={off ? undefined : onPress}
    />
  );
}

function Pager(props: {
  readonly page: number;
  readonly pages: number;
  readonly onPage: (page: number) => void;
}) {
  const { page, pages, onPage } = props;
  return (
    <>
      <PageButton
        direction="previous"
        off={page === 0}
        onPress={() => onPage(page - 1)}
      />
      <span className="ofs-table-page">
        Page {numberText(page + 1)} of {numberText(pages)}
      </span>
      <PageButton
        direction="next"
        off={page === pages - 1}
        onPress={() => onPage(page + 1)}
      />
    </>
  );
}

/** How many rows a page lacks to be as high as a full one, where it is to be so. */
function unfilledRows(page: {
  readonly pages: number;
  readonly pageSize: number;
  readonly steady: boolean;
  readonly shown: number;
}): number {
  const { pages, pageSize, steady, shown } = page;
  return pages > 1 || (steady && shown > 0) ? pageSize - shown : 0;
}

/** With long text in full a column is no wider than its part of the place the table has. */
const wholeWidth = (size: "small" | "medium" | "large", columns: number) =>
  `min(var(--ofs-size-column-${size}), max(var(--ofs-size-column-small), 100cqi / ${columns}))`;

/** What the line under the rows says, also to a screen reader when it changes. */
function saidOf(shown: {
  readonly state: DataState;
  readonly first: number;
  readonly last: number;
  readonly count: number;
  readonly sort: Sort | null;
  readonly columns: readonly Column[];
}): ReactNode {
  const { state, first, last, count, sort, columns } = shown;
  if (state.kind === "loading") return <LoadingWord label="Loading rows" />;
  if (state.kind === "error") return "No rows to show";
  if (count === 0) return "0 rows";
  const rows = `${numberText(count)} ${count === 1 ? "row" : "rows"}`;
  const part =
    last - first + 1 === count
      ? rows
      : `${numberText(first)} to ${numberText(last)} of ${rows}`;
  const by = columns.find(({ id }) => id === sort?.column);
  return sort === null || by === undefined
    ? part
    : `${part}, sorted by ${by.label}, ${sort.direction}`;
}

/** Rows of typed columns, which it sorts and pages itself. */
export function Table(props: {
  /** What the rows are; the table's accessible name. */
  readonly label: string;
  readonly columns: readonly Column[];
  readonly rows: readonly TableRow[];
  readonly pageSize?: number;
  /** As high as a full page whatever it holds, so rows that come or go move nothing below it. */
  readonly steady?: boolean;
  readonly firstSort?: Sort;
  /** Long text is shown in full from the start. */
  readonly firstWhole?: boolean;
  readonly state?: DataState;
  /** How many rows to hold the height of while they load; a page without it. */
  readonly holds?: number;
  /** Why there may be no rows. */
  readonly empty?: string;
}) {
  const { label, columns, rows, state = READY, empty = "No rows" } = props;
  const [sort, setSort] = useState<Sort | null>(props.firstSort ?? null);
  const [wanted, setWanted] = useState(0);
  const [whole, setWhole] = useState(props.firstWhole === true);

  const given = state.kind === "ready" ? rows : [];
  const count = given.length;
  const pageSize = Math.max(1, props.pageSize ?? count);
  const pages = Math.max(1, Math.ceil(count / pageSize));
  // Rows may have gone since the page was chosen.
  const page = Math.min(wanted, pages - 1);
  const start = page * pageSize;
  const shown = sorted(given, sort).slice(start, start + pageSize);
  const steady = props.steady === true;
  const held =
    state.kind === "loading"
      ? Math.max(1, props.holds ?? props.pageSize ?? ROWS_HELD)
      : unfilledRows({ pages, pageSize, steady, shown: shown.length });
  const cuttable = columns.some(
    ({ type }) => type === "text" || type === "link",
  );

  return (
    <div className="ofs-table">
      <div className="ofs-table-scroller">
        <table
          aria-label={label}
          aria-busy={state.kind === "loading"}
          data-whole={whole}
        >
          <colgroup>
            {columns.map(({ id, size = "fill" }) => (
              <col
                key={id}
                data-size={size}
                style={
                  whole && size !== "fill"
                    ? { width: wholeWidth(size, columns.length) }
                    : undefined
                }
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((column) => (
                <HeaderCell
                  key={column.id}
                  column={column}
                  sort={sort}
                  onSort={() => {
                    setSort(nextSort(sort, column.id));
                    setWanted(0);
                  }}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <BodyRow key={row.id} row={row} columns={columns} />
            ))}
            {held > 0 && <Held rows={held} columns={columns.length} />}
            {held === 0 && count === 0 && (
              <tr>
                <td
                  className="ofs-table-notice"
                  colSpan={columns.length}
                  style={steady ? { height: rowsHigh(pageSize) } : undefined}
                >
                  <div>
                    <InPlace state={state} empty={empty} />
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="ofs-table-foot">
        <p role="status" className="ofs-table-said">
          {saidOf({
            state,
            first: start + 1,
            last: start + shown.length,
            count,
            sort,
            columns,
          })}
        </p>
        {cuttable && (
          <Button dense aria-pressed={whole} onClick={() => setWhole(!whole)}>
            Show long text in full
          </Button>
        )}
        {props.pageSize !== undefined && (
          <Pager page={page} pages={pages} onPage={setWanted} />
        )}
      </div>
    </div>
  );
}
