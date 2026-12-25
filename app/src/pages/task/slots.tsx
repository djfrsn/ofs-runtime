/**
 * The two places of a task's page that plugins add to (docs/design/contributions.md, "a task"): one
 * line under the task's name for each view's summary, and before what happened each view's body as
 * a panel, then what plugins observed of the task. Both are drawn by `app/src/contributions`, from
 * what the host stored: this page asks no plugin, waits for none, and is whole without them. An
 * empty place is absent.
 */
import {
  TaskDetailPlace,
  TaskSummaryPlace,
} from "../../contributions/places.tsx";

/** Which task the places are of. */
interface Of {
  readonly factory: string;
  readonly task: string;
}

export const taskViews = (task: {
  readonly id: string;
  readonly factory: { readonly id: string };
}): Of => ({ factory: task.factory.id, task: task.id });

/** The summary slot: what each view says of the task in one line. */
export const SummarySlot = ({ views }: { readonly views: Of }) => (
  <TaskSummaryPlace factory={views.factory} task={views.task} />
);

/** The detail slot: each view as a panel, the plugins by id, and the plugins' observations. */
export const DetailSlot = ({ views }: { readonly views: Of }) => (
  <TaskDetailPlace factory={views.factory} task={views.task} />
);
