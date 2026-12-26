/** What the row of a call says: what was done and to what, how long it took, and what came of it. */
import type { RecordIconName } from "../../kit/record-icon.tsx";
import type { CallData } from "./activity-reads.ts";
import { plural } from "./event-parts.ts";
import type { CallEntryData } from "./talk-reads.ts";
import {
  type CallRow,
  type FoldRow,
  type RunKind,
  type RunRow,
  runKindOf,
} from "./talk-rows.ts";
import { between, durationText } from "./words.ts";

export interface DidWords {
  readonly icon: RecordIconName;
  /** `Read`, `Ran`. */
  readonly did: string;
  /** What it was done to: a path, a command. */
  readonly what: string;
  /** After it, in the same line. */
  readonly rest?: string | undefined;
  /** Before all of it: the server of a connected tool. */
  readonly by?: string | undefined;
  /** `what` is words, and no path or command. */
  readonly plain?: boolean;
}

/** What an agent calls a look at a file, or a change of one: `Read src/a.ts (1 - 5)`. */
const OF_FILE =
  /^(?<did>Read|Edit|Write)(?: file)? '?(?<path>[^\s']+)'?(?<rest> \(.*\))?$/;
const QUOTED = /["'`](?<words>[^"'`]+)["'`]/;
/** A tool of a server the worker declares, as adapters name it. */
const CONNECTED = /^mcp__(?<server>.+?)__(?<tool>.+)$/;

const spaced = (name: string) => name.replace(/[_-]+/g, " ").trim();

const CHANGED: ReadonlyMap<string | undefined, [RecordIconName, string]> =
  new Map([
    ["delete", ["minus", "Deleted"]],
    ["move", ["outside", "Moved"]],
  ]);

function pathOf({ locations }: CallEntryData, title: string) {
  const file = OF_FILE.exec(title)?.groups;
  const paths = [...new Set(locations?.map(({ path }) => path))];
  const [only] = paths;
  return {
    path: paths.length > 1 ? undefined : (only ?? file?.["path"]),
    count: paths.length,
    rest: file?.["rest"],
    wrote: file?.["did"] === "Write",
  };
}

function changeWords(entry: CallEntryData, call: CallData | undefined) {
  const title = call?.title ?? "";
  const { path, count, wrote } = pathOf(entry, title);
  const [icon, did] = CHANGED.get(call?.kind) ?? [
    "edit",
    wrote ? "Wrote" : "Edited",
  ];
  if (count > 1) return { icon, did, what: plural(count, "file"), plain: true };
  return path === undefined
    ? { icon, did: "", what: title, plain: true }
    : { icon, did, what: path };
}

function otherWords(title: string, kind: string | undefined): DidWords {
  const tool = CONNECTED.exec(title)?.groups;
  if (tool !== undefined)
    return {
      icon: "plug",
      did: "",
      by: spaced(tool["server"] ?? ""),
      what: spaced(tool["tool"] ?? ""),
      plain: true,
    };
  return {
    icon: kind === "fetch" ? "globe" : "plug",
    did: "",
    what: title,
    plain: true,
  };
}

function searchWords(title: string): DidWords {
  const words = QUOTED.exec(title)?.groups?.["words"];
  return words === undefined
    ? { icon: "find", did: "", what: title, plain: true }
    : { icon: "find", did: "Searched for", what: words };
}

function readWords(entry: CallEntryData, title: string): DidWords {
  const { path, rest } = pathOf(entry, title);
  return path === undefined
    ? { icon: "file", did: "", what: title, plain: true }
    : { icon: "file", did: "Read", what: path, rest };
}

const pictureWords = (
  entry: CallEntryData,
  call: CallData | undefined,
): DidWords => ({
  ...(call?.kind === "read"
    ? readWords(entry, call.title)
    : otherWords(call?.title ?? "Picture", call?.kind)),
  icon: "image",
});

/** What a call did, in the past; `did` is not said of one that runs or was refused. */
export function didWords(row: CallRow): DidWords {
  const { entry, call, inside } = row;
  const title = call?.title ?? `Call ${entry.n}`;
  if (inside.length > 0)
    return {
      icon: "worker",
      did: "",
      by: "Helper agent",
      what: title,
      plain: true,
    };
  if (entry.result?.kind === "picture") return pictureWords(entry, call);
  switch (runKindOf(row)) {
    case "change":
      return changeWords(entry, call);
    case "command":
      return { icon: "terminal", did: "Ran", what: call?.command ?? title };
    case "search":
      return searchWords(title);
    case "read":
      return readWords(entry, title);
    default:
      return otherWords(title, call?.kind);
  }
}

/** The whole of what it did, on one line: a command may have several. */
export const titleOf = ({ did, by, what, rest }: DidWords): string =>
  [by, did, what + (rest ?? "")].filter(Boolean).join(" ").replace(/\s+/g, " ");

const SECOND = 1000;

/** How long it took: of a command always, and of others from a second on. */
export function tookOf({ entry, call }: CallRow): string | undefined {
  if (call?.at === undefined || call.endedAt === undefined) return undefined;
  const ms = between(call.at, call.endedAt);
  if (ms >= SECOND) return durationText(ms);
  return entry.result?.kind === "output" ? "<1s" : undefined;
}

/** `exit 1`; undefined where the agent did not say it. */
export const exitOf = ({ entry: { result } }: CallRow): string | undefined =>
  result?.kind === "output" && result.exitCode !== undefined
    ? `exit ${result.exitCode}`
    : undefined;

const RUN_ICON = {
  read: "file",
  change: "edit",
  command: "terminal",
  search: "find",
  same: "plug",
} as const satisfies Record<RunKind, RecordIconName>;

const times = (count: number) => `${count.toLocaleString("en-US")} times`;

/** What several calls of one kind did: `Read 6 files`, or one file that many times. */
export function runWords({ kind, calls }: RunRow): DidWords {
  const icon = RUN_ICON[kind];
  const [first] = calls;
  const one = first === undefined ? undefined : didWords(first);
  const things = new Set(calls.map((call) => didWords(call).what)).size;
  if (things === 1 && one !== undefined)
    return { ...one, rest: ` ${times(calls.length)}` };
  if (kind === "command")
    return {
      icon,
      did: "Ran",
      what: plural(calls.length, "command"),
      plain: true,
    };
  if (kind === "search")
    return { icon, did: "Searched", what: times(calls.length), plain: true };
  return {
    icon,
    did: kind === "read" ? "Read" : "Changed",
    what: plural(things, "file"),
    plain: true,
  };
}

/** One thing several calls did, and the command where it names one. */
interface FoldPart {
  readonly text: string;
  readonly command?: string;
}

/** A longer command is not named: nothing else would be read on the line. */
const SHORT_COMMAND = 32;

type FoldKind = RunKind | "helper" | "page";

function foldKindOf(row: CallRow): FoldKind {
  if (row.inside.length > 0) return "helper";
  const kind = runKindOf(row);
  return kind === "same" && row.call?.kind === "fetch" ? "page" : kind;
}

/** `a web page`, `3 web pages`. */
const some = (count: number, one: string) =>
  count === 1 ? `a ${one}` : plural(count, one);

/** How many files these calls were about, each counted once. */
function filesText(calls: readonly CallRow[]): string {
  const files = calls.flatMap((row) => {
    const paths = row.entry.locations?.map(({ path }) => path) ?? [];
    return paths.length === 0 ? [didWords(row).what] : paths;
  });
  return plural(new Set(files).size, "file");
}

function commandPart(calls: readonly CallRow[]): FoldPart {
  const [command = "", ...others] = calls.map((row) => didWords(row).what);
  return others.length === 0 &&
    command.length <= SHORT_COMMAND &&
    !command.includes("\n")
    ? { text: "ran", command }
    : { text: `ran ${some(calls.length, "command")}` };
}

function toolsText(calls: readonly CallRow[]): string {
  const [one = "", ...others] = new Set(
    calls.map((row) => titleOf(didWords(row))),
  );
  return `used ${others.length === 0 ? one : plural(others.length + 1, "tool")}`;
}

function foldPart(kind: FoldKind, calls: readonly CallRow[]): FoldPart {
  const count = calls.length;
  switch (kind) {
    case "read":
      return { text: `read ${filesText(calls)}` };
    case "change":
      return { text: `changed ${filesText(calls)}` };
    case "search":
      return { text: count === 1 ? "searched" : `searched ${times(count)}` };
    case "helper":
      return { text: `asked ${some(count, "helper agent")}` };
    case "page":
      return { text: `read ${some(count, "web page")}` };
    case "command":
      return commandPart(calls);
    default:
      return { text: toolsText(calls) };
  }
}

/** What the calls between two thoughts did, in the order it began: `Read 6 files`, `searched`. */
export function foldWords({ calls }: FoldRow): readonly FoldPart[] {
  const kinds = new Map<FoldKind, CallRow[]>();
  for (const call of calls) {
    const kind = foldKindOf(call);
    kinds.set(kind, [...(kinds.get(kind) ?? []), call]);
  }
  return [...kinds].map(([kind, of], at) => {
    const { text, ...part } = foldPart(kind, of);
    const first = at === 0 ? text.charAt(0).toUpperCase() : text.charAt(0);
    return { ...part, text: first + text.slice(1) };
  });
}

/** How long they took, from the start of the first to the end of the last. */
export function foldTook(calls: readonly CallRow[]): string | undefined {
  const [start] = calls.flatMap(({ call }) => call?.at ?? []).toSorted();
  const end = calls
    .flatMap(({ call }) => call?.endedAt ?? [])
    .toSorted()
    .at(-1);
  if (start === undefined || end === undefined) return undefined;
  const ms = between(start, end);
  return ms < SECOND ? "<1s" : durationText(ms);
}

/** Where the rule that refused a call is set, in the words of the page. */
const SET_IN = {
  factory: "factory.yaml",
  machine: "config.yaml of this machine",
  runtime: "the runtime itself",
} as const;

export const setIn = (call: CallData | undefined): string | undefined =>
  call?.from === undefined ? undefined : SET_IN[call.from];
