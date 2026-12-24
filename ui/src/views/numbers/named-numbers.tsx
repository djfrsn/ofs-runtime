/**
 * Numbers about named things — stage visits above one by stage, failed checks by name, refused
 * requests by the class of the request — each as a bar chart and the table it draws, the table
 * being what the keyboard and a screen reader read. Each count links to the tasks behind it.
 * Refused requests are one row per class, with why they were refused under the class; a row opens
 * on up to three of the requests as asked.
 */
import type {
  DenialMeasureView,
  NamedMeasureView,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { type Column, Table } from "../../kit/table.tsx";
import { Disclosure, Verbatim } from "../../kit/text.tsx";
import { BarChart } from "../../kit/charts.tsx";
import { tasksHref } from "./controls.ts";
import { countText } from "./numbers-format.ts";

function CountCell(props: { readonly row: NamedMeasureView }) {
  const { row } = props;
  const value = countText(row);
  if (row.tasks.length === 0) return value;
  return (
    <a
      href={tasksHref(row.tasks)}
      aria-label={`${row.name}: ${value}. Show the tasks behind it.`}
      className="focus-ring"
    >
      {value}
    </a>
  );
}

function bars(rows: readonly NamedMeasureView[]) {
  return rows.map((row) => ({
    key: row.name,
    label: row.name,
    value: row.value,
  }));
}

function Empty(props: { readonly id: string; readonly text: string }) {
  return (
    <p data-number={props.id} className="m-0 text-sm text-muted">
      {props.text}
    </p>
  );
}

function countColumn<Row extends NamedMeasureView>(): Column<Row> {
  return {
    key: "count",
    header: "Count",
    numeric: true,
    cell: (row) => <CountCell row={row} />,
  };
}

function namedColumns(nameHead: string): readonly Column<NamedMeasureView>[] {
  return [
    {
      key: "name",
      header: nameHead,
      rowHeader: true,
      cell: (row) => (
        <span className="font-mono font-normal break-all">
          <Verbatim>{row.name}</Verbatim>
        </span>
      ),
    },
    countColumn(),
  ];
}

/** A count by name: a chart, then its table. */
export function NamedNumbers(props: {
  readonly id: string;
  readonly rows: readonly NamedMeasureView[];
  /** What the rows are, said as the chart's name and the table's caption. */
  readonly caption: string;
  readonly nameHead: string;
  readonly emptyText: string;
}) {
  if (props.rows.length === 0) {
    return <Empty id={props.id} text={props.emptyText} />;
  }
  const columns = namedColumns(props.nameHead);
  return (
    <div data-number={props.id} data-slot="numbers-named" className="max-w-190">
      <BarChart title={props.caption} data={bars(props.rows)} />
      <Table
        caption={props.caption}
        captionHidden
        columns={columns}
        rows={props.rows}
        rowKey={(row) => row.name}
        empty={props.emptyText}
      />
    </div>
  );
}

function DenialName(props: { readonly row: DenialMeasureView }) {
  const { row } = props;
  return (
    <>
      <span
        title={row.name}
        data-slot="denial-name"
        className="block max-w-120 truncate font-mono"
      >
        <Verbatim>{row.name}</Verbatim>
      </span>
      {(row.reasons ?? []).map(({ reason, count }) => (
        <span
          key={reason}
          data-slot="denial-reason"
          className="block text-sm text-muted"
        >
          {count} × {reason}
        </span>
      ))}
      {row.examples.length > 0 ? (
        <Disclosure summary={plural(row.examples.length, "example")}>
          <ul
            data-slot="denial-examples"
            className="m-0 mt-3xs pl-lg font-mono text-sm"
          >
            {row.examples.map((example) => (
              <li key={example} className="break-all">
                <Verbatim>{example}</Verbatim>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </>
  );
}

const DENIAL_COLUMNS: readonly Column<DenialMeasureView>[] = [
  { key: "name", header: "Request", cell: (row) => <DenialName row={row} /> },
  countColumn(),
];

const DENIAL_CAPTION = "Permission denials by the class of the request";
const NO_DENIAL = "No tool request was refused in this range.";

/** Refused requests by the class of the request: a chart, then its table. */
export function DenialNumbers(props: {
  readonly rows: readonly DenialMeasureView[];
}) {
  if (props.rows.length === 0) return <Empty id="denials" text={NO_DENIAL} />;
  return (
    <div data-number="denials" data-slot="numbers-named" className="max-w-190">
      <BarChart title={DENIAL_CAPTION} data={bars(props.rows)} />
      <Table
        caption={DENIAL_CAPTION}
        captionHidden
        columns={DENIAL_COLUMNS}
        rows={props.rows}
        rowKey={(row) => row.name}
        empty={NO_DENIAL}
      />
    </div>
  );
}
