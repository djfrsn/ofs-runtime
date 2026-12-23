/** The page's words, as pure functions of what the server said: the rows, and the lines over them. */
import type { RecordRow } from "../../kit/record-list.tsx";
import type { ImprovementData, PatternData, RowData } from "./reads.ts";

const many = (count: number, one: string, more = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : more}`;

/** `3 signals in 2 tasks`. */
const evidenceText = (signals: number, tasks: number) =>
  `${many(signals, "signal")} in ${many(tasks, "task")}`;

/** The states the runtime gives a proposal today, each with its mark, its word and what it means. */
const STATES = {
  open: {
    state: "warn",
    word: "Waiting on you",
    detail: "A person has not merged or dismissed it yet",
  },
  merged: {
    state: "merge",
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
} satisfies Record<string, NonNullable<RecordRow["state"]>>;

const known = (state: string): state is keyof typeof STATES =>
  Object.hasOwn(STATES, state);

/** A state this page does not know is no state: its own word, as the server gave it. */
export const stateOf = (state: string): NonNullable<RecordRow["state"]> =>
  known(state) ? STATES[state] : { state: "none", word: state };

/** Whether a proposal waits for a person. */
export const toReview = ({ state }: RowData) => state === "open";

function whereOf({ where }: RowData): RecordRow["where"] {
  if (where.kind !== "branch") return undefined;
  return { icon: "branch", text: `Branch ${where.branch}` };
}

/**
 * A proposal as a row: the first line of what the agent said, or the pattern where it said nothing
 * (a refused one); under it the id it is answered by, and what stands behind it.
 */
export function proposalRow(row: RowData): RecordRow {
  const said = row.summary.trim() !== "";
  const behind = [
    row.id,
    row.evidence && evidenceText(row.evidence.signals, row.evidence.tasks),
    said ? row.pattern.label : "",
  ];
  return {
    id: row.id,
    icon: "improvement",
    title: said ? row.summary : row.pattern.label || row.id,
    line: behind.filter((part) => part).join(" · "),
    state: stateOf(row.state),
    where: whereOf(row),
    at: row.createdAt === "" ? null : row.createdAt,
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

/** What a pattern is to the loop, in a word. */
function patternWord(pattern: PatternData): string {
  if (pattern.openProposals.length > 0) return "Proposal open";
  return pattern.candidate ? "Candidate" : "Under the threshold";
}

/** A pattern as a row: what repeats, and under it how often and where. */
export function patternRow(pattern: PatternData): RecordRow {
  const { stage, worker } = pattern;
  const behind = [
    evidenceText(pattern.signals, pattern.tasks),
    stage && `stage ${stage}`,
    worker && `worker ${worker}`,
  ];
  return {
    id: pattern.id,
    icon: "pattern",
    title: pattern.label || pattern.id,
    line: behind.filter((part) => part).join(" · "),
    state: { state: "none", word: patternWord(pattern) },
    at: pattern.lastAt === "" ? null : pattern.lastAt,
  };
}

/** What the report left out, in a sentence; nothing where it left nothing out. */
export function leftOut({
  excluded,
}: Pick<ImprovementData, "excluded">): string {
  const parts = [
    excluded.used > 0 &&
      `${many(excluded.used, "signal")} used by a merged or dismissed proposal`,
    excluded.beforeSince > 0 &&
      `${many(excluded.beforeSince, "signal")} outside the time window`,
    excluded.otherTasks > 0 &&
      `${many(excluded.otherTasks, "signal")} of other tasks`,
  ].filter((part) => part !== false);
  return parts.length > 0 ? `Left out: ${parts.join(", ")}.` : "";
}

/** `8 signals counted`. */
export const countedText = ({ signals }: ImprovementData) =>
  `${many(signals, "signal")} counted`;

/** The address of this page with one of its records open, and without. */
export function addressWith(address: string, key: string, id?: string): string {
  const { pathname, searchParams } = new URL(address, "http://page.invalid");
  for (const name of ["proposal", "pattern"]) searchParams.delete(name);
  if (id !== undefined) searchParams.set(key, id);
  const search = searchParams.toString();
  return search === "" ? pathname : `${pathname}?${search}`;
}

/** What the address says is open. */
export function openedIn(address: string) {
  const { searchParams } = new URL(address, "http://page.invalid");
  return {
    proposal: searchParams.get("proposal") ?? undefined,
    pattern: searchParams.get("pattern") ?? undefined,
  };
}
