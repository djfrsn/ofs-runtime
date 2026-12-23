/**
 * The two places of a task's page that a plugin's view attaches to (docs/design/contributions.md,
 * "a task"): one line under the task's name for each view's summary, and a panel under what
 * happened for each view's body. No plugin host gives any view yet, so both are empty, and an empty
 * place is absent. What is drawn there is drawn by the one renderer of views (`app/src/view`).
 */
import { Row, Stack } from "../../kit/layout.tsx";
import type { ViewData } from "../../view/types.ts";
import { View, ViewSummary } from "../../view/view.tsx";

/** The views that attach to tasks. Filled by the plugin host when there is one. */
export const taskViews = (): readonly ViewData[] => [];

const ofTasks = (views: readonly ViewData[]) =>
  views.filter(({ attach }) => attach === "task");

const READY = { kind: "ready" } as const;

/** The summary slot: what each view says of the task in one line. */
export function SummarySlot(props: { readonly views: readonly ViewData[] }) {
  const views = ofTasks(props.views).filter(
    ({ summary }) => summary !== undefined,
  );
  if (views.length === 0) return null;
  return (
    <Row gap="medium">
      {views.map((view) => (
        <ViewSummary key={view.id} view={view} state={READY} />
      ))}
    </Row>
  );
}

/** The detail slot: each view as a panel, the runtime's own first and then plugins by id. */
export function DetailSlot(props: { readonly views: readonly ViewData[] }) {
  const views = ofTasks(props.views).toSorted((a, b) =>
    a.id.localeCompare(b.id),
  );
  if (views.length === 0) return null;
  return (
    <Stack>
      {views.map((view) => (
        <View key={view.id} view={view} state={READY} />
      ))}
    </Stack>
  );
}
