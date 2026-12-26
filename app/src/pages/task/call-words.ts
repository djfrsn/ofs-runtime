/** What the rows of a turn and of its tool calls say. */
import type { Word } from "../../kit/activity.tsx";
import type { RecordIconName } from "../../kit/record-icon.tsx";
import type { CallData, TurnData } from "./activity-reads.ts";
import { plural, quiet } from "./event-parts.ts";
import type { TaskData } from "./reads.ts";
import { between, durationText } from "./words.ts";

const SECOND = 1000;

/** `Read src/a.ts (1 - 5)`: what an agent calls a look at a file, or a change of one. */
const OF_FILE = /^(?<verb>Read|Edit|Write) (?<path>\S+)(?<rest> \(.*\))?$/;
const ICON: ReadonlyMap<string, RecordIconName> = new Map([
  ["read", "file"],
  ["search", "file"],
  ["edit", "edit"],
  ["delete", "edit"],
  ["move", "edit"],
]);

const OPENS_FILES = new Set(["read", "edit"]);

export interface CallWords {
  readonly icon: RecordIconName;
  readonly words: readonly Word[];
  readonly denied: boolean;
  /** The command or the title, whole. */
  readonly what: string;
  /** How long it took, for a call where that says something. */
  readonly took: string | undefined;
}

/** What the words are made of: a call of a task's turn, or of a benchmark trial's. */
type CallSaid = Omit<CallData, "turn" | "n" | "event">;

function wordsOf(call: CallSaid): Word[] {
  const file = OF_FILE.exec(call.title)?.groups;
  if (call.kind !== "execute" && file !== undefined)
    return [
      { text: `${file["verb"] ?? ""} ` },
      { code: file["path"] ?? "" },
      ...(file["rest"] === undefined ? [] : [{ quiet: file["rest"] }]),
    ];
  if (call.kind === "execute" || call.command !== undefined)
    return [{ text: "Run " }, { code: call.command ?? call.title }];
  return [{ text: call.title }];
}

export function callWords(call: CallSaid): CallWords {
  const denied = call.decision === "denied";
  const { at, endedAt } = call;
  const ms =
    at === undefined || endedAt === undefined ? 0 : between(at, endedAt);
  return {
    icon: ICON.get(call.kind) ?? "code",
    words: [
      ...(denied ? [{ fail: "Denied" }, { text: " " }] : []),
      ...wordsOf(call),
      ...(denied ? quiet(call.reason) : []),
    ],
    denied,
    what: call.command ?? call.title,
    took:
      denied || ms < SECOND || OPENS_FILES.has(call.kind)
        ? undefined
        : durationText(ms),
  };
}

const TURN_KIND: ReadonlyMap<string, string> = new Map([
  ["stage", "the stage's work"],
  ["edge", "picks an edge"],
  ["gate", "decides a gate"],
  ["judge", "judges the work"],
]);

/** What the agent said it did in that turn; its visit's attempts are the stage's turns. */
function summaryOf(turn: TurnData, visits: TaskData["stageVisits"]) {
  if (turn.kind !== "stage") return undefined;
  return visits
    .findLast(
      ({ stage, startedAt }) =>
        stage === turn.stage &&
        Date.parse(startedAt) <= Date.parse(turn.startedAt),
    )
    ?.attempts?.find(({ attempt }) => attempt === turn.attempt)?.summary;
}

/** The words of a turn's row, and what stands at its end. */
interface TurnWords {
  readonly words: readonly Word[];
  readonly end: string;
}

/** `now` is there while the turn runs; one that runs without it has no runner. */
export function turnWords(
  turn: TurnData,
  visits: TaskData["stageVisits"],
  now: string | undefined,
): TurnWords {
  const name: Word = { strong: `Agent turn ${turn.n}` };
  const calls = plural(turn.calls, "tool call");
  if (turn.running && now !== undefined)
    return {
      words: [
        name,
        {
          text: ` · working for ${durationText(between(turn.startedAt, now))}`,
        },
      ],
      end: `${calls} so far`,
    };
  const again = turn.attempt > 1 ? ` · attempt ${turn.attempt}` : "";
  const did =
    summaryOf(turn, visits) ?? (TURN_KIND.get(turn.kind) ?? turn.kind) + again;
  if (turn.endedAt === undefined)
    return {
      words: [
        name,
        { text: turn.running ? " · paused" : " · stopped before it ended" },
      ],
      end: calls,
    };
  return {
    words: [name, { text: ` · ${did}` }],
    end: `${calls} · ${durationText(between(turn.startedAt, turn.endedAt))}`,
  };
}
