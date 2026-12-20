/**
 * Table: rows of one kind of thing, with a caption that says what they are. Columns are declared
 * once with their header and how to draw a cell; the table scrolls sideways inside its frame
 * rather than making the page do so.
 *
 * A header may be a node (a sort button) and say how the column sorts (`aria-sort`); a column may
 * hold the rows' headers (`th scope="row"`); the caption may be hidden from the eye when a heading
 * above already says it; the table and each row take `data-*` attributes, and anything that
 * belongs in the frame under the table (a count, a legend) goes in `footer`.
 */
import type { ReactNode } from "react";
import type { DataAttributes } from "./attributes.ts";
import { cx } from "./cx.ts";

type SortDirection = "ascending" | "descending" | "none";

export interface Column<Row> {
  readonly key: string;
  /** The column's name, shown in its header unless `headerNode` is given. */
  readonly header: string;
  /** What the header shows instead of `header`: a sort button, say. */
  readonly headerNode?: ReactNode;
  /** How the rows are sorted by this column, said to a screen reader on the header. */
  readonly sort?: SortDirection | undefined;
  /** What the column means, in the header's tooltip. */
  readonly hint?: string;
  readonly numeric?: boolean;
  /** The column's cells are the rows' headers (`th scope="row"`). */
  readonly rowHeader?: boolean;
  /** Classes for the header and every cell of the column: a width, say. */
  readonly className?: string;
  /** Classes for one cell, by its row. */
  readonly cellClassName?: (row: Row) => string | false;
  /** A cell's tooltip, by its row. */
  readonly cellTitle?: (row: Row) => string | undefined;
  /** The cells' slot name (`table-cell` by default). */
  readonly cellSlot?: string;
  readonly cellAttributes?: (row: Row) => DataAttributes;
  readonly cell: (row: Row) => ReactNode;
}

const HEADER = "frame-b border-line p-cell text-sm font-semibold text-ink-2";

function HeaderCell<Row>(props: { readonly column: Column<Row> }) {
  const { column } = props;
  return (
    <th
      scope="col"
      title={column.hint}
      aria-sort={column.sort}
      data-slot="table-header"
      className={cx(
        HEADER,
        column.numeric === true && "text-right",
        column.className ?? false,
      )}
    >
      {column.headerNode ?? column.header}
    </th>
  );
}

function BodyCell<Row>(props: {
  readonly column: Column<Row>;
  readonly row: Row;
}) {
  const { column, row } = props;
  const className = cx(
    "p-cell align-top",
    column.numeric === true && "text-right tabular-nums",
    column.rowHeader === true && "text-left font-semibold",
    column.className ?? false,
    column.cellClassName?.(row) ?? false,
  );
  const shared = {
    ...column.cellAttributes?.(row),
    "data-slot": column.cellSlot ?? "table-cell",
    title: column.cellTitle?.(row),
    className,
  };
  return column.rowHeader === true ? (
    <th scope="row" {...shared}>
      {column.cell(row)}
    </th>
  ) : (
    <td {...shared}>{column.cell(row)}</td>
  );
}

export function Table<Row>(
  props: DataAttributes & {
    readonly caption: string;
    /** The caption is read by a screen reader but not shown: a heading above says it already. */
    readonly captionHidden?: boolean;
    readonly columns: readonly Column<Row>[];
    readonly rows: readonly Row[];
    readonly rowKey: (row: Row) => string;
    readonly rowAttributes?: (row: Row) => DataAttributes;
    /** Said in the body when there are no rows. */
    readonly empty: string;
    /** Classes for the table element: a fixed layout or a least width, say. */
    readonly className?: string;
    /** Inside the frame, under the table. */
    readonly footer?: ReactNode;
    /** The table element's slot (`table` by default), for a table of a kind of its own. */
    readonly slot?: string;
  },
) {
  const {
    caption,
    captionHidden,
    columns,
    rows,
    rowKey,
    rowAttributes,
    empty,
    className,
    footer,
    slot,
    ...data
  } = props;
  return (
    <div
      data-slot="table-frame"
      // `relative`: a visually hidden text in a cell is positioned, and a positioned part is cut off
      // only by a frame that is positioned too. Without it, such a text in a column that has
      // scrolled out of a narrow window makes the whole page scroll sideways.
      className="relative overflow-x-auto rounded-table frame border-line bg-surface"
    >
      <table
        {...data}
        data-slot={slot ?? "table"}
        className={cx("w-full border-collapse text-left", className ?? false)}
      >
        <caption
          data-slot="table-caption"
          className={
            captionHidden === true
              ? "sr-only"
              : "px-md py-xs text-left text-sm text-muted"
          }
        >
          {caption}
        </caption>
        <thead data-slot="table-head" className="bg-table-head">
          <tr>
            {columns.map((column) => (
              <HeaderCell key={column.key} column={column} />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr data-slot="table-row">
              <td
                colSpan={columns.length}
                data-slot="table-cell"
                className="p-cell text-muted"
              >
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr
                key={rowKey(row)}
                {...rowAttributes?.(row)}
                data-slot="table-row"
                className="frame-t border-line first:border-t-0 hover:bg-surface-alt focus-within:bg-surface-alt"
              >
                {columns.map((column) => (
                  <BodyCell key={column.key} column={column} row={row} />
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {footer}
    </div>
  );
}
