/** The page's words, as pure functions of what the server said: the rows, and the lines over them. */
import { costValue } from "../../kit/board-words.ts";
import type { CaseKind, CaseRow, CaseState } from "../../kit/case-list.tsx";
import type { Amount, Meter } from "../../kit/meter-list.tsx";
import { pageAddress } from "../../shell/address.ts";
import type { ImprovementData, PatternData, RowData } from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

export const many = (count: number, one: string, more = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

/** `3 signals in 2 tasks`. */
export const evidenceText = (signals: number, tasks: number) =>
  `${many(signals, "signal")} in ${many(tasks, "task")}`;

/** The plugin a kind of signal is of (`<plugin id>/<its kind>`, docs/improve.md); none for the log's. */
export const pluginOf = (kind: string) =>
  kind.includes("/") ? kind.split("/")[0] : undefined;

/** What kind of signal it is, in words. */
export function kindText(kind: string): string {
  const plugin = pluginOf(kind);
  return plugin === undefined
    ? kind.replaceAll("-", " ")
    : `${kind.slice(plugin.length + 1).replaceAll("-", " ")}, from the plugin ${plugin}`;
}

/** The states of a proposal of an older version, each with its mark, its word and what it means. */
const STATES = {
  open: {
    state: "warn",
    word: "Waiting for you",
    detail: "A person has not merged or dismissed it yet",
  },
  merged: {
    state: "ok",
    word: "Merged",
    detail: "Its commit is in the repository's current branch",
  },
  dismissed: {
    state: "none",
    word: "Dismissed",
  },
  refused: {
    state: "fail",
    word: "Refused",
    detail:
      "The runtime refused every turn, because each would loosen a control. Nothing was kept",
  },
} satisfies Record<string, CaseState>;

/** The states of a proposal that is a task (docs/improve.md). */
const TASK_STATES = {
  proposing: { state: "run", word: "Proposing" },
  waiting: {
    state: "warn",
    word: "Waiting for you",
    detail: "It goes on when a person answers",
  },
  "sent-back": {
    state: "run",
    word: "Sent back",
    detail: "The agent is at work on your note",
  },
  rejected: { state: "none", word: "Rejected" },
  "in-flight": {
    state: "run",
    word: "In flight",
    detail: "Its task makes the change",
  },
  "at-gate": {
    state: "warn",
    word: "At a gate",
    detail: "Its task waits for your answer",
  },
  merged: { state: "ok", word: "Merged", detail: "The change of its task" },
  completed: { state: "ok", word: "Completed", detail: "Its task ended well" },
  done: { state: "ok", word: "Done", detail: "On this machine, by a person" },
  nothing: { state: "none", word: "Nothing in common" },
  ended: {
    state: "fail",
    word: "Ended",
    detail: "Its task failed or was cancelled",
  },
} satisfies Record<string, CaseState>;

/** A state this page does not know is no state: its own word, as the server gave it. */
export function stateOf({
  state,
  change,
}: Pick<RowData, "state" | "change">): CaseState {
  const states: Readonly<Record<string, CaseState>> =
    change === undefined ? STATES : TASK_STATES;
  const known = Object.hasOwn(states, state) ? states[state] : undefined;
  if (known === undefined) return { state: "none", word: state };
  const stage = change?.task?.stage;
  return state === "at-gate" && stage !== undefined
    ? { ...known, word: `At the ${stageName(stage).toLowerCase()} gate` }
    : known;
}

/** Whether a proposal waits for a person. */
export const toReview = ({ state }: RowData) =>
  state === "open" || state === "waiting";

const FLYING = new Set(["proposing", "sent-back", "in-flight", "at-gate"]);

/** Whether an agent is at work for it, or the task that makes its change is. */
export const inFlight = ({ state }: RowData) => FLYING.has(state);

const KINDS: ReadonlySet<string> = new Set<CaseKind>([
  "factory",
  "code",
  "machine",
  "nothing",
]);
const isKind = (kind: string): kind is CaseKind => KINDS.has(kind);

/** What it changes. An older proposal is of the factory's files. */
export function kindOf({ change }: Pick<RowData, "change">): CaseKind {
  if (change === undefined) return "factory";
  const { kind } = change;
  return kind !== undefined && isKind(kind) ? kind : "unknown";
}

/** What a proposal is called: the first line of what the agent said, or its pattern. */
export const titleOf = (row: RowData) =>
  row.summary.trim() || row.pattern.label || row.id;

/** Where its change is kept, in words. */
function keptText({ where, change }: RowData): string {
  if (change !== undefined) return "";
  if (where.kind === "branch")
    return where.commit === undefined
      ? `branch ${where.branch}, removed`
      : `branch ${where.branch}`;
  return where.kind === "patch" ? "a patch file" : "nothing kept";
}

/** The address of a proposal's own page. */
const proposalAddress = (factory: string, id: string) =>
  pageAddress(factory, "improvement", id);

/** A proposal as a row of a card. */
export function caseRow(row: RowData, factory: string): CaseRow {
  const said = row.summary.trim() !== "";
  return {
    id: row.id,
    to: proposalAddress(factory, row.id),
    kind: kindOf(row),
    title: titleOf(row),
    state: stateOf(row),
    facts: [
      row.evidence === undefined
        ? ""
        : evidenceText(row.evidence.signals, row.evidence.tasks),
      said ? row.pattern.label : "",
    ],
    start: keptText(row),
    at: row.createdAt === "" ? null : row.createdAt,
    action: toReview(row) ? "Review" : undefined,
  };
}

/** Whether a word is a place on the machine the server runs on. */
const isPath = (word: string) => /^(?:\/|~|[A-Za-z]:[\\/])/.test(word);

/** Whether a command names a place on that machine: the page shows no such place. */
export const namesPath = (command: string) =>
  command.split(/[\s'"=]+/).some(isPath);

/** A repository or a file by its name alone, without the folders it is in. */
export const nameOf = (path: string) =>
  path.split(/[\\/]/).findLast((part) => part !== "") ?? path;

/** What follows from a pattern as it stands, and more of that. */
function nextOf(pattern: PatternData): Pick<Meter, "line" | "note"> {
  const [open] = pattern.openProposals;
  if (open !== undefined)
    return {
      line: "Nothing to start",
      note: `Its signals are in proposal ${open}, which is open.`,
    };
  if (pattern.candidate)
    return { line: "A candidate: Run now starts a proposal" };
  return { line: "Under the threshold" };
}

/** Where a pattern was seen, as an identifier: its stage, its worker, its plugin, or its kind alone. */
function seenAt({ stage, worker, kind }: PatternData): string {
  if (stage !== undefined) return `stage ${stageName(stage)}`;
  if (worker !== undefined) return `worker ${worker}`;
  const plugin = pluginOf(kind);
  return plugin === undefined ? kind : `plugin ${plugin}`;
}

/** A pattern as how far it is towards being a candidate. */
export function meterOf(
  pattern: PatternData,
  { minSignals, minTasks }: ImprovementData["settings"],
): Meter {
  const { line, note } = nextOf(pattern);
  return {
    id: pattern.id,
    name: seenAt(pattern),
    known: pattern.stage,
    kind: pattern.kind.split("/").at(-1) ?? pattern.kind,
    bar: {
      done: pattern.signals,
      total: minSignals,
      start: `${many(pattern.signals, "signal")}, ${minSignals} needed`,
      end: `${many(pattern.tasks, "task")}, ${minTasks} needed`,
    },
    line,
    note: [pattern.label, note].filter((part) => part).join(". "),
  };
}

/** What was left out of the count, or nothing. */
export function leftOut({
  excluded,
}: Pick<ImprovementData, "excluded">): string {
  const parts = [
    excluded.used > 0 &&
      `${many(excluded.used, "signal")} used by a proposal that was answered`,
    excluded.beforeSince > 0 &&
      `${many(excluded.beforeSince, "signal")} from before the time asked for`,
    excluded.otherTasks > 0 &&
      `${many(excluded.otherTasks, "signal")} of other tasks`,
  ].filter((part) => part !== false);
  return parts.length === 0 ? "" : `Not counted: ${parts.join(", ")}.`;
}

/** How many signals were counted, those of the log apart from those plugins gave. */
export function countedText({
  signals,
  patterns,
}: Pick<ImprovementData, "signals" | "patterns">): string {
  // A roll-up holds the signals of its members once more.
  const given = patterns
    .filter(({ kind, rollup }) => !rollup && pluginOf(kind) !== undefined)
    .reduce((all, pattern) => all + pattern.signals, 0);
  const logged = `${many(signals - given, "signal")} counted in the log`;
  return given === 0 ? logged : `${logged}, ${given} given by plugins`;
}

/** Why the signals of plugins are not in the count, or nothing. */
export const pluginsLeftOut = ({
  pluginProblem: why,
}: Pick<ImprovementData, "pluginProblem">) =>
  why === undefined ? "" : `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;

/** The scorers whose failing scores are not counted, each with what may be said of it, or nothing. */
export function judgesLeftOut({
  hiddenJudges = [],
}: Pick<ImprovementData, "hiddenJudges">): string {
  if (hiddenJudges.length === 0) return "";
  const each = hiddenJudges.map(
    ({ slug, graded, labelled, needs, cost }) =>
      `${slug} (${many(graded, "task")} graded, cost ${costValue(cost) ?? "not reported"}, ${labelled} of ${needs} labels done)`,
  );
  return `Failing scores count once their scorer is validated. Not validated: ${each.join(", ")}.`;
}

/** A cost as the server writes it (`$0.0463`), in dollars; undefined for one it did not report. */
const dollarsOf = (cost: string) =>
  /^(?:≥ )?\$\d+(?:\.\d+)?$/.test(cost)
    ? Number(cost.slice(cost.indexOf("$") + 1))
    : undefined;

/**
 * What proposing the listed proposals cost together. Where one reported no cost, or a part of it,
 * the sum is a lower bound, and says so.
 */
export function sessionsCost(rows: readonly RowData[]): Amount {
  const label = "Proposing";
  const costs = rows.map(({ cost }) => dollarsOf(cost));
  const reported = costs.filter((cost) => cost !== undefined);
  if (reported.length === 0)
    return { label, value: rows.length === 0 ? "$0" : "not reported" };
  const sum = reported.reduce((all, cost) => all + cost, 0);
  const text = `$${sum.toFixed(2)}`;
  const whole = rows.every(({ cost }) => cost.startsWith("$"));
  return whole
    ? { label, value: text }
    : { label, value: `≥ ${text}`, note: "lower bound" };
}

/** A word of a command, quoted for a shell where it has to be. */
export const shellWord = (word: string) =>
  /^[\w.@:/-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

/** The command that starts a proposal, from what is chosen in the page. */
export function startCommand(asked: {
  readonly factory: string;
  readonly pattern: string | undefined;
  readonly task: string;
}): string {
  const task = asked.task.trim();
  const words = ["ofs", "improve"];
  if (task !== "") words.push("--task", shellWord(task));
  else if (asked.pattern !== undefined)
    words.push("--pattern", shellWord(asked.pattern));
  words.push("--factory", shellWord(asked.factory));
  return words.join(" ");
}
