/** What a row of the list says of its task while it is pointed at or has the focus. */
import { NowCard } from "../../kit/now.tsx";
import type { SaysOfRow } from "../../kit/row-tip.tsx";
import { useStanding } from "../../shell/standing.ts";
import type { TaskData, TasksData } from "./reads.ts";

function TaskCard(props: { readonly task: TaskData; readonly now: string }) {
  return <NowCard words={useStanding(props.task, props.now)} />;
}

/** The card of each task of the answer, by the id of its row. */
export function cardsOf({ tasks, now }: TasksData): SaysOfRow {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return (id) => {
    const task = byId.get(id);
    // Of its own for each task, so that nothing of the last row's is seen on the next one.
    return task && <TaskCard key={id} task={task} now={now} />;
  };
}
