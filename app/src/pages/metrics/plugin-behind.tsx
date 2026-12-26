/**
 * The tasks behind a number of a plugin's tab: each with its value, or why it has none, and under
 * them what the values come to.
 */
import { ModelWords } from "../../kit/agent-mark.tsx";
import { useQuery } from "@tanstack/react-query";
import { ButtonLink } from "../../kit/button.tsx";
import { MetricCard } from "../../kit/metric.tsx";
import { Table } from "../../kit/table.tsx";
import type { TableRow } from "../../kit/table-order.ts";
import { titledOf, titleLine } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { CLOSED, useChoices, withChoice } from "./choices.ts";
import type { GroupPlace } from "./measures.ts";
import {
  type BehindData,
  type PluginMeasureData,
  type PluginMeasuresData,
  pluginMeasuresQuery,
} from "./plugin-reads.ts";
import { comesTo, scaleOf } from "./plugin-words.ts";
import { workerCell } from "./words.ts";

/** What the cards of the tab are drawn from. */
export interface Shown {
  readonly factory: string;
  readonly data: PluginMeasuresData;
  /** The range in words: `Last 90 days`. */
  readonly range: string;
  /** What the period before is called: `previous 90 days`. Empty where there is none. */
  readonly previous: string;
  /** The numbers of another range or worker are awaited: none of these is shown. */
  readonly loading: boolean;
}

const ROWS_A_PAGE = 10;

function taskRows(
  factory: string,
  { unit, aggregate }: PluginMeasureData,
  { tasks }: BehindData,
): TableRow[] {
  const scale = scaleOf(
    unit,
    tasks.map(({ value }) => value),
  );
  return tasks.map(({ task, at, value, why, ...called }) => ({
    id: task,
    of: titledOf({ ...called, id: task }),
    to: { kind: "inside", path: taskAddress(factory, task) },
    cells: {
      task: {
        type: "text",
        text: titleLine(titledOf({ ...called, id: task })),
      },
      value:
        aggregate === "share" && value !== null
          ? { type: "text", text: value === 0 ? "No" : "Yes" }
          : {
              type: "number",
              value: scale.of(value),
              ...(scale.unit !== undefined && { unit: scale.unit }),
            },
      at: { type: "time", at },
      why: {
        type: "text",
        text: value === null ? (why ?? "The plugin gave no value") : "",
      },
    },
  }));
}

/** The list itself; `behind` is absent until it is read. */
function TaskTable(props: {
  readonly factory: string;
  readonly measure: PluginMeasureData;
  readonly behind: BehindData | undefined;
  readonly failed: boolean;
}) {
  const { factory, measure, behind, failed } = props;
  const tasks = behind?.tasks ?? [];
  const waiting = failed
    ? ({ kind: "error", message: "The tasks could not be read." } as const)
    : ({ kind: "loading" } as const);
  return (
    <Table
      label={`Tasks behind ${measure.label}`}
      columns={[
        { id: "task", label: "Task", type: "text" },
        {
          id: "value",
          label: measure.label,
          type: measure.aggregate === "share" ? "text" : "number",
          size: "small",
        },
        { id: "at", label: "Counted at", type: "time", size: "medium" },
        ...(tasks.some(({ value }) => value === null)
          ? [{ id: "why", label: "Why no value", type: "text" as const }]
          : []),
      ]}
      rows={behind === undefined ? [] : taskRows(factory, measure, behind)}
      {...(tasks.length > ROWS_A_PAGE && { pageSize: ROWS_A_PAGE })}
      state={behind === undefined ? waiting : { kind: "ready" }}
      empty="No task is counted here."
    />
  );
}

/** The tasks behind the number the reader opened, and what their values come to. */
export function TasksBehind(props: {
  readonly shown: Shown;
  readonly group: GroupPlace;
}) {
  const { shown, group } = props;
  const { ask } = useServices();
  const {
    measure: id,
    row,
    range,
    split,
    automation,
    worker,
    address,
  } = useChoices();
  const { data, isError } = useQuery(
    pluginMeasuresQuery(ask, shown.factory, group, {
      range,
      split,
      automation,
      worker,
      measure: id,
      row,
    }),
  );
  const measure = (data ?? shown.data).measures.find((one) => one.id === id);
  if (measure === undefined) return null;
  const behind = data?.behind;
  const made =
    row === "" ? measure : measure.groups?.find(({ key }) => key === row);
  return (
    <MetricCard
      title={`Tasks behind ${measure.label}`}
      under={
        <ModelWords
          text={`${row === "" ? "" : `${split === "worker" ? workerCell(row).text : row} · `}${shown.range}`}
        />
      }
      action={
        <ButtonLink
          text="Close"
          size="small"
          to={{ kind: "inside", path: withChoice(address, CLOSED) }}
        />
      }
      foot={
        behind === undefined || made === undefined
          ? undefined
          : comesTo(measure, made)
      }
    >
      <TaskTable
        // Another number is another list, from its first page.
        key={`${id} ${row}`}
        factory={shown.factory}
        measure={measure}
        behind={behind}
        failed={isError}
      />
    </MetricCard>
  );
}
