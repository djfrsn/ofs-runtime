/** The page's words, as pure functions of what the server said: the rows, and the lines over them. */
import type { CaseRow, CaseState } from "../../kit/case-list.tsx";
import type { Amount, Meter } from "../../kit/meter-list.tsx";
import { pageAddress } from "../../shell/address.ts";
import type { ImprovementData, PatternData, RowData } from "./reads.ts";

const many = (count: number, one: string, more = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

/** `3 signals in 2 tasks`. */
export const evidenceText = (signals: number, tasks: number) =>
  `${many(signals, "signal")} in ${many(tasks, "task")}`;

/** The states the runtime gives a proposal today, each with its mark, its word and what it means. */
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

const known = (state: string): state is keyof typeof STATES =>
  Object.hasOwn(STATES, state);

/** A state this page does not know is no state: its own word, as the server gave it. */
export const stateOf = (state: string): CaseState =>
  known(state) ? STATES[state] : { state: "none", word: state };

/** Whether a proposal waits for a person. */
export const toReview = ({ state }: RowData) => state === "open";

/** What a proposal is called: the first line of what the agent said, or its pattern. */
export const titleOf = (row: RowData) =>
  row.summary.trim() || row.pattern.label || row.id;

/** Where its change is kept, in words. */
function keptText({ where }: RowData): string {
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
    kind: "factory",
    title: titleOf(row),
    state: stateOf(row.state),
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

/** Where a command is run, when it is the repository: said only where the server says so. */
export const inRepository = (place: string | undefined) =>
  place === undefined ? "" : ", in the repository's folder";

/**
 * Where a command is run, when it is the folder of the proposal's record: by its path from the
 * runtime's home, which names no folder of the machine.
 */
export const inRecord = ({
  recordFolder,
}: {
  recordFolder?: string | undefined;
}) =>
  recordFolder === undefined || recordFolder === ""
    ? ", in the folder of the proposal's record"
    : `, in the folder of the proposal's record (${recordFolder} under the runtime's home)`;

/** What follows from a pattern as it stands, and more of that. */
function nextOf(pattern: PatternData): Pick<Meter, "line" | "note"> {
  const [open] = pattern.openProposals;
  if (open !== undefined)
    return {
      line: "Nothing to start",
      note: `Its signals are in proposal ${open}, which waits for you.`,
    };
  if (pattern.candidate)
    return { line: "A candidate: Run now starts a proposal" };
  return { line: "Under the threshold" };
}

/** Where a pattern was seen, as an identifier: its stage, its worker, or its kind alone. */
function seenAt({ stage, worker, kind }: PatternData): string {
  if (stage !== undefined) return `stage ${stage}`;
  return worker === undefined ? kind : `worker ${worker}`;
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
    kind: pattern.kind,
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
      `${many(excluded.used, "signal")} used by a merged or dismissed proposal`,
    excluded.beforeSince > 0 &&
      `${many(excluded.beforeSince, "signal")} from before the time asked for`,
    excluded.otherTasks > 0 &&
      `${many(excluded.otherTasks, "signal")} of other tasks`,
  ].filter((part) => part !== false);
  return parts.length === 0 ? "" : `Not counted: ${parts.join(", ")}.`;
}

export const countedText = ({ signals }: ImprovementData) =>
  `${many(signals, "signal")} counted in the log`;

/** A cost as the server writes it (`$0.0463`), in dollars; undefined for one it did not report. */
const dollarsOf = (cost: string) =>
  /^\$\d+(?:\.\d+)?$/.test(cost) ? Number(cost.slice(1)) : undefined;

/**
 * What the sessions of the listed proposals cost together. Where one reported no cost the sum is
 * a lower bound, and says so.
 */
export function sessionsCost(rows: readonly RowData[]): Amount {
  const label = "Proposal sessions";
  const costs = rows.map(({ cost }) => dollarsOf(cost));
  const reported = costs.filter((cost) => cost !== undefined);
  if (reported.length === 0)
    return { label, value: rows.length === 0 ? "$0" : "not reported" };
  const sum = reported.reduce((all, cost) => all + cost, 0);
  const text = `$${sum.toFixed(2)}`;
  return reported.length === costs.length
    ? { label, value: text }
    : { label, value: `≥ ${text}`, note: "lower bound" };
}

/** A word of a command, quoted for a shell where it has to be. */
const shellWord = (word: string) =>
  /^[\w.@:/-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;

/** The command that starts a proposal, from what is chosen in the page. */
export function startCommand(asked: {
  readonly factory: string;
  readonly pattern: string | undefined;
  readonly task: string;
  readonly unvalidated: boolean;
}): string {
  const task = asked.task.trim();
  const words = ["ofs", "improve"];
  if (task !== "") words.push("--task", shellWord(task));
  else if (asked.pattern !== undefined)
    words.push("--pattern", shellWord(asked.pattern));
  if (asked.unvalidated) words.push("--include-unvalidated");
  words.push("--factory", shellWord(asked.factory));
  return words.join(" ");
}
