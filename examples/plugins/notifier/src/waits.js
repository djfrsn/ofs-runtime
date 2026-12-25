// What the notifier knows: the record an event leaves, and the list of what waits as a view.
// Both are functions of what they are given: the process ends after a delivery and remembers nothing.

/** The host refuses an answer with a longer text, and pauses a plugin that keeps giving one. */
const TEXT_CHARS = 2000;

/** Together these keep the view under the 64 KB a view may have. */
const LISTED = 100;
const CELL_CHARS = 100;

const DONE = "wait.done";

/** What the plugin declares. The body is a record of its own, which this example does not send. */
export const VIEW = {
  id: "example.notifier/waiting",
  attach: "page",
  title: "Waiting",
  components: 0,
};

/** What an event says about its task: the kind of the record, its status and its words. */
function stateOf(event) {
  if (event.type === "gate.opened")
    return [
      "wait.gate",
      "pending",
      `the gate ${event.gate} of stage ${event.stage} waits for an answer`,
    ];
  if (event.type === "gate.answered")
    return [
      DONE,
      "good",
      `the gate ${event.gate} of stage ${event.stage} was answered`,
    ];
  if (event.outcome !== "failed")
    return [DONE, "neutral", `the task ended: ${event.outcome}`];
  return event.resolved
    ? [DONE, "good", "the failed task was resolved"]
    : ["wait.failed", "bad", "the task failed"];
}

/**
 * The record an event leaves. Its id is the task's, so a task has one record, the newest event
 * decides what it says, and the same event delivered twice changes nothing.
 */
export function waitOf(event) {
  const { id, ticket, name } = event.task;
  const [kind, status, words] = stateOf(event);
  return {
    record: "observation",
    id,
    task: id,
    time: event.time,
    kind,
    status,
    text: `${ticket ?? name ?? id}: ${words}`.slice(0, TEXT_CHARS),
  };
}

/** The view with its body: what still waits at `now`, oldest first, and for how long. */
export function waitingView(records, now) {
  const waiting = records
    .filter(({ kind }) => kind !== DONE)
    .toSorted((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const table = {
    type: "table",
    label: "Tasks that wait on a person",
    columns: [
      { id: "task", label: "Task", type: "link", size: "small" },
      { id: "what", label: "What waits", type: "text" },
      { id: "since", label: "Since", type: "time" },
      { id: "waited", label: "Waited", type: "number", size: "small" },
    ],
    rows: waiting.slice(0, LISTED).map(({ task, text, time }) => ({
      id: task,
      cells: {
        task: {
          type: "link",
          text: task,
          to: { kind: "inside", path: `/tasks/${task}` },
        },
        what: { type: "text", text: text.slice(0, CELL_CHARS) },
        since: { type: "time", at: time },
        waited: {
          type: "number",
          value: Math.max(0, Math.floor((now - Date.parse(time)) / 60_000)),
          unit: "min",
        },
      },
    })),
    empty: "Nothing waits on a person.",
  };
  const more = waiting.length - LISTED;
  const rest = { type: "text", text: `Not listed, and newer: ${more}.` };
  return { ...VIEW, body: more > 0 ? [table, rest] : [table] };
}
