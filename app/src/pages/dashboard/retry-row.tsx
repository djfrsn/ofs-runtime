/** The button at the end of a failed task's row in the Inbox: the retry of the task's own page. */
import { useTaskAct } from "../task/act.tsx";
import { RetryButton } from "../task/retry.tsx";
import type { NeedRow } from "./needs.ts";

export function RetryRow(props: {
  readonly task: NonNullable<NeedRow["failed"]>;
  /** What the row calls the task. */
  readonly name: string;
  /** Told when the retry is given, before the server has answered. */
  readonly onGiven: () => void;
}) {
  const { task, name, onGiven } = props;
  // A row has no place under its button: a refusal is a toast.
  const acting = useTaskAct(task, "toast");
  return (
    <RetryButton
      task={task.id}
      acting={{
        ...acting,
        give: (act, taken) => {
          onGiven();
          acting.give(act, taken);
        },
      }}
      text="Retry"
      size="small"
      about={name}
    />
  );
}
