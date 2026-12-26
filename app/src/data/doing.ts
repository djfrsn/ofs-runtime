/**
 * The state of a task in words: which state it is in and for how long, what happens in it now, and
 * who does it. The server gives facts (`src/ui/server/api/doing-types.ts`); every page that says the
 * state of a task in a line takes its words from `nowWords` here, so the card of a row and the
 * page of the task never disagree. What is not recorded is left out, never guessed.
 */
import { agentName, nameWhereLow } from "../kit/agent-mark.tsx";
import { agoText, timeText } from "../kit/format.ts";
import { modelName } from "../kit/model-name.ts";
import type { NowWords } from "../kit/now.tsx";
import { stageName } from "../kit/stage-words.ts";
import { actionWords } from "./action-words.ts";
import type { DoingData, DoingOf, StandingTask } from "./doing-facts.ts";
import type { NamedPullData } from "./pulls.ts";
import { doerOf, type Who } from "./who.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** An agent that did nothing for this long is said to be quiet: most of its calls are seconds apart. */
const QUIET_MS = 5 * MINUTE;

const passed = (at: string, now: string) =>
  Math.max(0, Date.parse(now) - Date.parse(at));

/** `8s`, `14m`, `2h`, `3d`: how long something has lasted; nothing for what is no time. */
export function lasted(
  at: string | undefined,
  now: string,
): string | undefined {
  if (at === undefined) return undefined;
  const ms = passed(at, now);
  if (Number.isNaN(ms)) return undefined;
  if (ms < MINUTE) return `${Math.floor(ms / SECOND)}s`;
  const ago = agoText(at, now);
  return ago === "yesterday" ? "1d" : ago;
}

/** `just now`, `2h ago`, `yesterday`: when something ended. */
function past(at: string | undefined, now: string): string | undefined {
  if (at === undefined || Number.isNaN(Date.parse(at))) return undefined;
  const ago = agoText(at, now);
  if (ago === "now") return "just now";
  return ago === "yesterday" ? ago : `${ago} ago`;
}

const joined = (...parts: readonly (string | undefined)[]) =>
  parts.filter((part) => part).join(" · ") || undefined;

export const firstLine = (text: string) =>
  text.trim().split("\n", 1)[0] || undefined;

/** `14:30`, and with its day when that is another one. */
export function clock(at: string, now: string): string {
  const time = timeText(at);
  const [day, hour = ""] = time.split(" ");
  const short = hour.slice(0, 5);
  return day === timeText(now).split(" ")[0]
    ? short
    : `${(day ?? "").slice(5)} ${short}`;
}

function whoOf({ worker, adapter, model }: DoingOf<"agent">, more?: string) {
  const text = joined(
    worker && stageName(worker),
    adapter && nameWhereLow(adapter),
    model && modelName(model),
    more,
  );
  return text === undefined ? undefined : { text, adapter };
}

function againWords(
  doing: DoingOf<"agent">,
  now: string,
): NowWords | undefined {
  const { again, since: at } = doing;
  if (again === undefined) return undefined;
  const said = {
    tone: "run",
    time: lasted(at, now),
    who: whoOf(doing),
  } as const;
  if (again.kind === "review")
    return {
      ...said,
      icon: "back",
      state: "Sent back by review",
      now:
        again.points === undefined
          ? undefined
          : `${again.points} point${again.points === 1 ? "" : "s"}`,
    };
  if (again.kind === "stage")
    return {
      ...said,
      icon: "back",
      state: "Sent back",
      now: `From ${stageName(again.from)}`,
    };
  const { name, attempt, of } = again;
  return {
    ...said,
    icon: "fixing",
    state: "Fixing a failed check",
    now: `${name} · attempt ${of === undefined ? attempt : `${attempt}/${of}`}`,
  };
}

export const capital = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

function agentWords(doing: DoingOf<"agent">, now: string): NowWords {
  const { call, round, since: began } = doing;
  if (round !== undefined)
    return {
      tone: "run",
      icon: "review",
      state: "In review",
      time: lasted(began, now),
      now: `Round ${round}`,
      who: whoOf(doing),
    };
  return againWords(doing, now) ?? callWords(call, doing, now);
}

/** An agent by its newest call; without one it has said nothing since its turn began. */
function callWords(
  call: DoingOf<"agent">["call"],
  doing: DoingOf<"agent">,
  now: string,
): NowWords {
  const { since: began } = doing;
  const working = {
    tone: "run",
    icon: "agent",
    state: "Agent working",
    time: lasted(began, now),
    who: whoOf(doing),
  } as const;
  const last = call === undefined ? began : (call.endedAt ?? call.at);
  const words = call && actionWords(call);
  const runs = call !== undefined && call.endedAt === undefined;
  if (!runs && last !== undefined && passed(last, now) >= QUIET_MS)
    return {
      tone: "quiet",
      icon: "quiet",
      state: "Agent quiet",
      time: lasted(last, now),
      now: words === undefined ? "No action yet" : `Last ${words.did}`,
      who: whoOf(doing, `turn ${lasted(began, now) ?? ""}`),
    };
  if (words === undefined) return { ...working, now: "No action yet" };
  const age = lasted(last, now);
  return {
    ...working,
    now: joined(runs ? words.doing : capital(words.did), age && `${age} ago`),
  };
}

/** The checks of its pull request that have ended, of all; nothing while some were not read. */
export function pullCount(pull: NamedPullData | undefined): NowWords["count"] {
  const { checks = [], unread = 0 } = pull ?? {};
  if (checks.length === 0 || unread > 0) return undefined;
  const open = new Set(["running", "queued", "expected"]);
  return {
    done: checks.filter(({ state }) => !open.has(state)).length,
    of: checks.length,
  };
}

/** Of a task that was running when its runner stopped: the word, and what it means. */
export const PAUSED = {
  word: "Paused",
  detail: "Runner stopped · resumes from last step",
} as const;

const RUNNER_OFFLINE = "Runner offline";

/** What a queued task waits for. */
export const queuedFor = (runnerIsThere: boolean) =>
  runnerIsThere ? "Waiting for a runner slot" : RUNNER_OFFLINE;

/**
 * A task that was under way says that it is paused, and not since when; one that is queued says how
 * long it is. One that waits for a time keeps the words of that.
 */
function offlineWords(task: StandingTask, now: string): NowWords | undefined {
  const said = { tone: "warn", icon: "offline" } as const;
  switch (task.status) {
    case "queued":
      return {
        ...said,
        state: "Queued",
        time: lasted(task.statusSince, now),
        now: queuedFor(false),
      };
    case "running":
      return {
        ...said,
        state: PAUSED.word,
        now: PAUSED.detail,
        // Where the line has the word alone.
        detail: PAUSED.detail,
      };
    default:
      return undefined;
  }
}

function checksWords({ name, done, of }: DoingOf<"checks">): Said {
  return {
    tone: "run",
    icon: "checks",
    state: of === 1 ? "Check running" : "Checks running",
    now: name,
    count: of === undefined || of < 2 ? undefined : { done, of },
  };
}

/** Of a command that says only that it wants to be run again, or of which nothing else is known. */
const NEXT_RUN = "Waiting for next attempt";

function commandWords({ note }: DoingOf<"command">, task: StandingTask): Said {
  return note === undefined && task.status !== "waiting_retry"
    ? {
        tone: "run",
        icon: "command",
        state: "Command running",
        now: task.stage && stageName(task.stage),
      }
    : {
        tone: "wait",
        icon: "machine",
        state: NEXT_RUN,
        now: note,
      };
}

const pullWords = (
  { again }: DoingOf<"pull-checks">,
  { pull }: StandingTask,
): Said => ({
  tone: "wait",
  icon: "forge",
  state: "Waiting for GitHub checks",
  now: again && `Rerun: ${again}`,
  count: pullCount(pull),
});

const landWaitWords = ({ after, note }: DoingOf<"land-wait">): Said => ({
  tone: "wait",
  icon: "land",
  state: "Waiting for landing slot",
  now: after === undefined ? note && capital(note) : `After: ${after}`,
});

function limitWords(
  { adapter, what, resetsAt }: DoingOf<"limit">,
  { retryDueAt }: StandingTask,
  now: string,
): Said {
  return {
    tone: "wait",
    icon: "limit",
    state: "Waiting for usage limit",
    now:
      resetsAt === undefined
        ? retryDueAt && `Tries again ${clock(retryDueAt, now)}`
        : `Resumes ${clock(retryDueAt ?? resetsAt, now)}`,
    who: { text: `${agentName(adapter)} · ${what}`, adapter },
  };
}

/** Of a task whose worker asked for the gate it waits at (`blocked`), and of any other that waits on a person. */
export const YOURS = { blocked: "Blocked", waiting: "Waiting on you" } as const;

const asks = (question?: string, { blocked }: Partial<StandingTask> = {}) =>
  ({
    tone: "you",
    icon: "you",
    state: blocked ? YOURS.blocked : YOURS.waiting,
    now: question,
  }) satisfies Said;

/** The words of a state that lasts since `doing.since`, without how long that is. */
type Said = Omit<NowWords, "time">;
type Lasting = Exclude<
  DoingData,
  { kind: "agent" | "offline" | "check-failed" | "cancelled" | "landed" }
>;

function lastingWords(doing: Lasting, task: StandingTask, now: string): Said {
  switch (doing.kind) {
    case "checks":
      return checksWords(doing);
    case "machine":
      return {
        tone: "wait",
        icon: "machine",
        state: "Waiting for local machine",
        now: `Next: ${doing.next}`,
      };
    case "command":
      return commandWords(doing, task);
    case "pull-checks":
      return pullWords(doing, task);
    case "land-wait":
      return landWaitWords(doing);
    case "landing":
      return {
        tone: "run",
        icon: "land",
        state: "Landing",
        now: doing.checking && `Checks on newest ${task.pull?.base ?? "base"}`,
      };
    case "limit":
      return limitWords(doing, task, now);
    case "merge":
      return asks("Merge the pull request?");
    case "gate":
      return asks(doing.question, task);
  }
}

/** What happens in an open task, by the facts of the moment; none where they are of its end. */
function openWords(
  doing: DoingData,
  task: StandingTask,
  now: string,
): NowWords | undefined {
  switch (doing.kind) {
    case "check-failed":
    case "cancelled":
      return undefined;
    case "agent":
      return agentWords(doing, now);
    case "offline":
      return offlineWords(task, now);
    case "landed":
      return {
        tone: "ok",
        icon: "land",
        state: "Landed",
        time: past(doing.since, now),
        now: task.pull?.base && `Pushed to ${task.pull.base}`,
      };
    default:
      return {
        ...lastingWords(doing, task, now),
        time: lasted(doing.since, now),
      };
  }
}

function mergedInto(pull: NamedPullData | undefined): string | undefined {
  if (pull?.state !== "merged") return undefined;
  return pull.base === undefined ? "Merged" : `Merged into ${pull.base}`;
}

/** What a person said to a task that ended without its work. */
const resolvedWords = ({ resolved }: StandingTask) =>
  resolved && `Resolved: ${firstLine(resolved.note) ?? ""}`;

function failedWords(task: StandingTask): Said {
  const { doing, failureReason, resolved } = task;
  const why =
    doing?.kind === "check-failed"
      ? `${doing.name} · ${doing.attempts}/${doing.attempts} attempts`
      : failureReason && firstLine(failureReason);
  return {
    tone: "fail",
    icon: "failed",
    state: "Failed",
    now: resolvedWords(task) ?? why,
    who: resolved && personOf(resolved),
  };
}

function cancelledWords(task: StandingTask): Said {
  const { doing } = task;
  const { reason, by, agent } = doing?.kind === "cancelled" ? doing : {};
  // What the runtime writes where nobody gave a reason.
  const why = reason === "cancelled" ? undefined : reason && firstLine(reason);
  return {
    tone: "quiet",
    icon: "cancelled",
    state: "Cancelled",
    now: resolvedWords(task) ?? why,
    who: by === undefined ? by : { text: by, kind: agent ? "agent" : "person" },
  };
}

function endedAs(task: StandingTask): Said | undefined {
  const { status, pull, finishedByHand, resolved } = task;
  if (finishedByHand !== undefined)
    return {
      tone: "ok",
      icon: "done",
      state: "Finished by hand",
      now: resolved && firstLine(resolved.note),
      who: resolved && personOf(resolved),
    };
  switch (status) {
    case "completed":
      return {
        tone: "ok",
        icon: "done",
        state: "Completed",
        now: mergedInto(pull),
      };
    case "failed":
      return failedWords(task);
    case "cancelled":
      return cancelledWords(task);
    default:
      return undefined;
  }
}

function endedWords(task: StandingTask, now: string): NowWords | undefined {
  const said = endedAs(task);
  const at = task.finishedByHand?.at ?? task.finishedAt ?? task.statusSince;
  return said && { ...said, time: past(at, now) };
}

function personOf(who: Who): NowWords["who"] {
  const { kind, words } = doerOf(who);
  return {
    text: words,
    kind:
      kind === "person"
        ? "person"
        : kind === "runtime"
          ? "automation"
          : "agent",
  };
}

/** Of a task a runner has taken, of which no stage has begun. */
export const STARTING = "Starting";

/** The state of the task at `now`, a time as the server writes it. */
export function nowWords(task: StandingTask, now: string): NowWords {
  const ended = endedWords(task, now);
  if (ended !== undefined) return ended;
  const { status, statusSince, stage, holds = [], doing, waiting } = task;
  const [hold] = holds;
  // Until a person accepts what holds it, nothing else moves it.
  if (hold !== undefined)
    return {
      tone: "held",
      icon: "held",
      state: "Held",
      now: firstLine(hold.message),
    };
  const open = doing && openWords(doing, task, now);
  if (open !== undefined) return open;
  const time = lasted(statusSince, now);
  const at = stage && stageName(stage);
  switch (status) {
    case "queued":
      return {
        tone: "quiet",
        icon: "queued",
        state: "Queued",
        time,
        now: queuedFor(true),
      };
    case "waiting_gate":
      return { ...asks(undefined, task), time };
    case "waiting_retry":
      return {
        tone: "wait",
        icon: "machine",
        state: NEXT_RUN,
        time,
        now: waiting && firstLine(waiting),
      };
    case "running":
      return {
        tone: "run",
        icon: "command",
        // No stage of it has begun.
        state: stage === undefined ? STARTING : "Running",
        time,
        now: at,
      };
    default:
      return { tone: "quiet", icon: "queued", state: status, time, now: at };
  }
}
