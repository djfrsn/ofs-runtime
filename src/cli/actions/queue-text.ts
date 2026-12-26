/** The queue in words, as `ofs queue` prints it for a person. */
import { actorText } from "../../exec/actor.js";
import type { QueueChange } from "../../exec/queue-record.js";
import type {
  QueueDraftView,
  QueueTaskView,
  QueueView,
} from "../../queue/view.js";
import { changeLine, type Written } from "../../queue/write.js";

const plural = (n: number, word: string): string =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

const isOver = ({ state }: QueueTaskView): boolean =>
  state === "landed" || state === "dropped";

/** How a task stands, in words; the first that holds it back leads. */
function standing(task: QueueTaskView): string {
  const { state, taskId, waitsFor, removed, news, was } = task;
  if (removed === true) return "removed";
  if (state === "started") return `started as ${taskId ?? "a task"}`;
  if (state === "landed" || state === "dropped") return state;
  const waits = waitsFor
    .filter(({ landed, dropped }) => !landed && dropped !== true)
    .map(({ key }) => key);
  const words = [
    ...(task.editing === true ? ["agent editing"] : []),
    ...(task.paused ? ["paused"] : []),
    ...(task.needsDetails ? ["needs details"] : []),
    ...(waits.length > 0 ? [`waits for ${waits.join(", ")}`] : []),
    ...(news === undefined ? [] : [news]),
    ...(news === undefined && was !== undefined ? ["changed"] : []),
    ...(task.byPerson ? ["a person does it"] : []),
    ...(task.canStart ? ["can start"] : []),
  ];
  return words.join(", ");
}

function rows(view: QueueView, keys: readonly string[]): string[] {
  const tasks = keys.flatMap(
    (key) => view.tasks.find((task) => task.key === key) ?? [],
  );
  const ended = tasks.filter(isOver).length;
  const lines = tasks
    .filter((task) => !isOver(task))
    .map((task) => {
      const words = standing(task);
      const feature = task.feature === null ? "" : `  [${task.feature}]`;
      return `  ${task.key}  ${task.title}${feature}${words === "" ? "" : `  (${words})`}`;
    });
  if (ended > 0) lines.push(`  ${plural(ended, "task")} landed or dropped`);
  return lines.length === 0 ? ["  empty"] : lines;
}

function draftLine(draft: QueueDraftView): string {
  const { name, tasks, news, editing, editedAt } = draft;
  const changes = (["new", "changed", "removed"] as const)
    .filter((kind) => news[kind] > 0)
    .map((kind) => `${news[kind]} ${kind}`);
  return [
    `  ${name}  ${plural(tasks.length, "task")}`,
    editing ? "agent editing" : `edited ${editedAt}`,
    ...changes,
  ].join(", ");
}

export function listText(factory: string, view: QueueView): string {
  const { slots, lanes, pool, backlog, drafts } = view;
  const lines = [
    `queue of ${factory}, version ${view.version}${view.paused ? ", paused" : ""}`,
    `${plural(slots.total, "slot")}: ${slots.tasks} for tasks, ${slots.benchmarks} for benchmarks, ${slots.automations} for automations, ${slots.repairs} for repairs`,
  ];
  if (pool !== undefined)
    lines.push("", "Queue (no lanes)", ...rows(view, pool.tasks));
  for (const lane of lanes)
    lines.push(
      "",
      `${lane.name}  ${plural(lane.slots, "slot")}${lane.paused ? ", paused" : ""}`,
      ...rows(view, lane.tasks),
    );
  lines.push("", "Backlog", ...rows(view, backlog));
  if (drafts.length > 0) lines.push("", "Drafts", ...drafts.map(draftLine));
  return `${lines.join("\n")}\n`;
}

export function draftText(view: QueueView, draft: QueueDraftView): string {
  const { about, tasks } = draft;
  const lines = [
    `draft${draftLine(draft).slice(1)}, version ${view.version}`,
    ...(about === null ? [] : [about]),
    ...rows(view, tasks),
  ];
  return `${lines.join("\n")}\n`;
}

const section = (name: string, text: string | null): string[] =>
  text === null || text === "" ? [] : ["", name, text];

function whereText({ place }: QueueTaskView): string {
  if (place === undefined) return "in no lane";
  if ("lane" in place) return `lane ${place.lane}, place ${place.at + 1}`;
  if ("draft" in place) return `draft ${place.draft}, place ${place.at + 1}`;
  return `${"pool" in place ? "queue" : "Backlog"}, place ${place.at + 1}`;
}

export function taskText(view: QueueView, task: QueueTaskView): string {
  const { key, title, state, criteria, documents, waitsFor, was } = task;
  const words = standing(task);
  const facts: [string, string | null][] = [
    ["feature", task.feature],
    ["plan", task.plan],
    ["branch", task.branch],
    ["machine", task.on],
    ["files", task.files.join(", ")],
    [
      "after",
      waitsFor
        .map(
          (one) =>
            `${one.key} (${one.landed ? "landed" : one.dropped === true ? "dropped" : "not landed"})`,
        )
        .join(", "),
    ],
    [
      "documents",
      documents.map(({ name, size }) => `${name} (${size} bytes)`).join(", "),
    ],
    ["changed since", was === undefined ? null : Object.keys(was).join(", ")],
  ];
  const lines = [
    `${key}  ${title}`,
    `${state}, ${whereText(task)}${words === "" || words === state ? "" : `, ${words}`}; version ${view.version}`,
    ...facts.flatMap(([name, value]) =>
      value === null || value === "" ? [] : [`${name}: ${value}`],
    ),
    ...section("Note", task.note),
    ...section("Request", task.request),
    ...section(
      "Acceptance criteria",
      criteria.map((text, at) => `${at + 1}. ${text}`).join("\n"),
    ),
  ];
  return `${lines.join("\n")}\n`;
}

export function writtenText(written: Written): string {
  const { summary, version, change, notes, order } = written;
  const lines = [
    change === null ? summary : `${summary} (change ${change})`,
    ...(order === undefined ? [] : [`order now: ${order.join(", ")}`]),
    ...notes.map((note) => `note: ${note}`),
    `version ${version}`,
  ];
  return `${lines.join("\n")}\n`;
}

/** The longest text of a value on one line; `--json` has the whole. */
const MOST = 200;

function valueText(value: QueueChange["diffs"][number]["old"]): string {
  const text = value === null ? "nothing" : JSON.stringify(value);
  return text.length > MOST ? `${text.slice(0, MOST - 1)}…` : text;
}

export function historyText(changes: readonly QueueChange[]): string {
  if (changes.length === 0) return "nothing was changed yet\n";
  return `${changes
    .flatMap((change) => [
      changeLine(change),
      ...change.diffs.map(
        ({ thing, field, old, new: now }) =>
          `    ${thing} ${field}: ${valueText(old)} -> ${valueText(now)}`,
      ),
    ])
    .join("\n")}\n`;
}

/** A change as `ofs queue history --json` gives it. */
export const changeJson = ({ at, actor, ...change }: QueueChange) => ({
  ...change,
  at: new Date(at).toISOString(),
  by: actorText(actor),
  actor,
});
