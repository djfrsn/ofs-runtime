/** The tasks of one worker, as a table. */
import { useQuery } from "@tanstack/react-query";
import { Empty, InPlace } from "../../kit/data-state.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Text } from "../../kit/text.tsx";
import {
  PlainLink,
  PlainMono,
  PlainOff,
  PlainTable,
} from "../../kit/worker-parts.tsx";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { tasksQuery, type WorkerData } from "./reads.ts";
import { stagesOf, taskRow, tasksAt } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

/** Rows that are shown; Tasks has all of them. */
const MOST = 50;

export function TasksTab(props: {
  readonly factory: string;
  readonly worker: WorkerData;
}) {
  const { factory, worker } = props;
  const { ask } = useServices();
  const { data: tasks, isError } = useQuery(tasksQuery(ask, factory));
  const all = tasksAt(stagesOf(worker), tasks);
  if (tasks === undefined)
    return (
      <InPlace
        state={
          isError
            ? { kind: "error", message: "The tasks cannot be read." }
            : { kind: "loading" }
        }
        empty=""
      />
    );
  if (all.length === 0)
    return (
      <Empty
        what="No task stands at a stage this worker staffs."
        next="A task is listed here by the stage it is at, or ended at."
      />
    );
  return (
    <Stack gap="snug">
      <PlainTable
        label="Tasks this worker staffed"
        widths="tasks"
        columns={[
          { label: "Task" },
          { label: "Stage" },
          { label: "Attempts", end: true },
          { label: "Cost", end: true },
          { label: "Started", end: true },
        ]}
        rows={all.slice(0, MOST).map((task) => {
          const row = taskRow(task, factory, tasks.now);
          return {
            id: task.id,
            cells: [
              <PlainLink
                key="task"
                to={taskAddress(factory, task.id)}
                of={row.title}
              />,
              <PlainMono
                key="stage"
                text={stageName(task.stage ?? "")}
                known={task.stage}
              />,
              <PlainOff
                key="attempts"
                about={`Attempts of ${row.title.text}`}
              />,
              row.cost,
              row.age,
            ],
          };
        })}
      />
      {all.length > MOST && (
        <Text
          look="note"
          text={`The ${MOST} that changed last, of ${all.length}. Tasks has all of them.`}
        />
      )}
    </Stack>
  );
}
