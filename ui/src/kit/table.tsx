/**
 * Table: rows of one kind of thing, with a caption that says what they are. Columns are declared
 * once with their header and how to draw a cell; the table scrolls sideways inside its frame
 * rather than making the page do so.
 */
import type { ReactNode } from "react";
import { cx } from "./cx.ts";

export interface Column<Row> {
  readonly key: string;
  readonly header: string;
  /** What the column means, in the header's tooltip. */
  readonly hint?: string;
  readonly numeric?: boolean;
  readonly cell: (row: Row) => ReactNode;
}

export function Table<Row>(props: {
  readonly caption: string;
  readonly columns: readonly Column<Row>[];
  readonly rows: readonly Row[];
  readonly rowKey: (row: Row) => string;
  /** Said in the body when there are no rows. */
  readonly empty: string;
}) {
  return (
    <div
      data-slot="table-frame"
      className="overflow-x-auto rounded-table border-hair border-line bg-surface"
    >
      <table data-slot="table" className="w-full border-collapse text-left">
        <caption
          data-slot="table-caption"
          className="px-md py-xs text-left text-sm text-muted"
        >
          {props.caption}
        </caption>
        <thead data-slot="table-head" className="bg-table-head">
          <tr>
            {props.columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                title={column.hint}
                data-slot="table-header"
                className={cx(
                  "border-b-hair border-line p-cell text-sm font-semibold text-ink-2",
                  column.numeric === true && "text-right",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.length === 0 ? (
            <tr data-slot="table-row">
              <td
                colSpan={props.columns.length}
                data-slot="table-cell"
                className="p-cell text-muted"
              >
                {props.empty}
              </td>
            </tr>
          ) : (
            props.rows.map((row) => (
              <tr
                key={props.rowKey(row)}
                data-slot="table-row"
                className="border-t-hair border-line first:border-t-0 hover:bg-surface-alt"
              >
                {props.columns.map((column) => (
                  <td
                    key={column.key}
                    data-slot="table-cell"
                    className={cx(
                      "p-cell align-top",
                      column.numeric === true && "text-right tabular-nums",
                    )}
                  >
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
