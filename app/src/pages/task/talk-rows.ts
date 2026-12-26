/**
 * The rows of a conversation, made of its entries: a thought, a to-do list, a call, or several
 * calls of one kind in a row as one. What a helper agent did is inside the row of the call that
 * started it. A row that failed, was refused or runs stands by itself.
 */
import type { CallData } from "./activity-reads.ts";
import type {
  CallEntryData,
  EntryData,
  TalkOf,
  TalkTurnData,
} from "./talk-reads.ts";
import { between } from "./words.ts";

/** How a call stands: it runs, it was not allowed, it failed, or it ended well. */
type Stand = "now" | "denied" | "failed" | "done";

/** What a run of calls is counted as; `same` is of calls with one title. */
export type RunKind = "read" | "change" | "command" | "search" | "same";

export interface CallRow {
  readonly row: "call";
  readonly id: string;
  readonly of: TalkOf;
  readonly entry: CallEntryData;
  readonly call: CallData | undefined;
  readonly stand: Stand;
  /** Why nothing of what came back is there, for a turn or a call whose result was not kept. */
  readonly notKept: string | undefined;
  /** What the helper agent it started did, oldest first. */
  readonly inside: readonly Row[];
}

export interface RunRow {
  readonly row: "run";
  readonly id: string;
  readonly kind: RunKind;
  readonly calls: readonly CallRow[];
}

export interface ThoughtRow {
  readonly row: "thought";
  readonly id: string;
  readonly of: TalkOf;
  readonly entry: Extract<EntryData, { type: "thinking" }>;
  /** Until what came next; undefined where nothing says when that was. */
  readonly ms: number | undefined;
}

interface TodoRow {
  readonly row: "todo";
  readonly id: string;
  readonly of: TalkOf;
  readonly entry: Extract<EntryData, { type: "todo" }>;
}

export type Row = CallRow | RunRow | ThoughtRow | TodoRow;

function standOf({ call, result }: CallEntryData, running: boolean): Stand {
  if (call?.decision === "denied") return "denied";
  if (running && call?.endedAt === undefined && result === undefined)
    return "now";
  const exit = result?.kind === "output" ? (result.exitCode ?? 0) : 0;
  return call?.status === "failed" || exit !== 0 ? "failed" : "done";
}

function whyNot(
  { result }: CallEntryData,
  turn: TalkTurnData["notKept"],
): string | undefined {
  if (result === undefined) return turn?.text;
  const [first] = result.parts;
  return result.parts.every(({ notKept }) => notKept !== undefined)
    ? first?.notKept?.text
    : undefined;
}

const CHANGES = new Set(["edit", "delete", "move"]);

/** What the call is counted as in a run of its kind; a picture is never counted away. */
export function runKindOf({ entry, call }: CallRow): RunKind {
  const came = entry.result?.kind;
  const kind = call?.kind;
  if (came === "change" || CHANGES.has(kind ?? "")) return "change";
  if (came === "output" || kind === "execute") return "command";
  if (came === "matches" || kind === "search") return "search";
  if (came === "file" || kind === "read") return "read";
  return "same";
}

const joins = (one: CallRow, next: CallRow) =>
  runKindOf(one) === runKindOf(next) &&
  (runKindOf(one) !== "same" || one.call?.title === next.call?.title) &&
  [one, next].every(
    ({ stand, inside, entry }) =>
      stand === "done" &&
      inside.length === 0 &&
      entry.result?.kind !== "picture",
  );

/** The name of the row of several that begins with this call: it keeps it while the row grows. */
export const runIdOf = (id: string): string => `${id}-run`;

/** Calls of one kind that follow each other as one row, and only the newest of lists in a row. */
function gathered(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (row.row === "todo" && last?.row === "todo") out[out.length - 1] = row;
    else if (row.row !== "call") out.push(row);
    else if (last?.row === "call" && joins(last, row))
      out[out.length - 1] = {
        row: "run",
        id: runIdOf(last.id),
        kind: runKindOf(row),
        calls: [last, row],
      };
    else if (last?.row === "run" && last.calls.every((one) => joins(one, row)))
      out[out.length - 1] = { ...last, calls: [...last.calls, row] };
    else out.push(row);
  }
  return out;
}

/** The entries under each call that started a helper agent, and those of the turn's own under 0. */
function byParent(entries: readonly EntryData[]) {
  const under = new Map<number, EntryData[]>([[0, []]]);
  for (const entry of entries) {
    // Only a call that is listed before it can have started it.
    const parent = under.has(entry.of ?? 0) ? (entry.of ?? 0) : 0;
    under.get(parent)?.push(entry);
    if (entry.type === "call" && !under.has(entry.n)) under.set(entry.n, []);
  }
  return under;
}

/** The rows of one turn, oldest first. `live` says that a runner is at work on it. */
export function rowsOf(
  task: string,
  { turn, event, entries, notKept }: TalkTurnData,
  live: boolean,
): readonly Row[] {
  const of: TalkOf = { task, event };
  const under = byParent(entries);
  const running = live && turn.running;
  const listed = (parent: number, end: string | undefined): Row[] => {
    const mine = under.get(parent) ?? [];
    return gathered(
      mine.map((entry, at): Row => {
        // Thoughts and lists are there only once the turn has ended, and then their places stay.
        const id = `turn-${turn.seq}/${parent}/${at + 1}`;
        if (entry.type === "todo") return { row: "todo", id, of, entry };
        if (entry.type === "thinking") {
          const next = mine[at + 1]?.at ?? end;
          const ms =
            entry.at === undefined || next === undefined
              ? undefined
              : between(entry.at, next);
          return { row: "thought", id, of, entry, ms };
        }
        const { call, n } = entry;
        return {
          row: "call",
          // Its number is the same while the turn runs and after it, wherever it then stands.
          id: `turn-${turn.seq}/call-${n}`,
          of,
          entry,
          call,
          stand: standOf(entry, running),
          notKept: whyNot(entry, notKept),
          inside: n === 0 ? [] : listed(n, call?.endedAt),
        };
      }),
    );
  };
  return listed(0, turn.endedAt);
}

/** The newest call of a list that failed: it is open from the start. */
export const newestFailed = (rows: readonly Row[]): string | undefined =>
  rows.findLast((row) => row.row === "call" && row.stand === "failed")?.id;
