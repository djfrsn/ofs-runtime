/**
 * Watching one turn for a **stall**: the agent sending nothing for longer than the stall limit.
 * A turn is never cut for being long — an implementation turn may work for hours — so the only
 * clock that runs on a working agent is the optional hard limit a factory or stage sets.
 *
 * Anything the agent sends during the turn is activity: a session update of any kind (message or
 * thought text, a tool call, a tool call update, a plan) and a permission request. Each one
 * restarts the stall clock. A tool call that is in progress is not activity by itself, so a
 * command that hangs is noticed like any other silence.
 */
import type { SessionUpdate } from "@agentclientprotocol/sdk";
import type { PausableLimits } from "../exec/work.js";
import { TurnCut } from "../model/turn-cut.js";

/** The last thing an agent sent in a turn. The process updates it in place; the watch reads it. */
export interface Activity {
  /** `Date.now()` of that moment; the turn's start until the agent sends anything. */
  at: number;
  /** What it was, without content; absent until the agent sends something. */
  what?: string;
}

export interface TurnWatch {
  /** Resolves when a limit cut the turn. Never rejects, and never resolves on its own. */
  readonly cut: Promise<TurnCut>;
  /** Drops the timers; call it when the turn ends, however it ends. */
  stop(): void;
}

/** Seconds as a person reads them: `1800`, and `0.3` for the small limits tests use. */
function asSeconds(ms: number): number {
  return Number((ms / 1000).toFixed(3));
}

function cutOf(
  limit: "stall" | "max",
  limitMs: number,
  activity: Activity,
): TurnCut {
  const at = new Date(activity.at).toISOString();
  return activity.what === undefined
    ? new TurnCut(limit, asSeconds(limitMs), at)
    : new TurnCut(limit, asSeconds(limitMs), at, activity.what);
}

/**
 * Starts the clocks of one turn. The stall clock is checked against `activity`, so an agent that
 * keeps sending keeps the turn alive; the hard limit, when set, cuts the turn whatever it does.
 */
export function watchTurn(
  limits: PausableLimits,
  activity: Activity,
): TurnWatch {
  let stall: NodeJS.Timeout | undefined;
  let hard: NodeJS.Timeout | undefined;
  const cut = new Promise<TurnCut>((resolve) => {
    const check = (): void => {
      // Time the task's commands waited for the work pool is not silence.
      const idle =
        Date.now() - activity.at - (limits.paused?.(activity.at) ?? 0);
      if (idle >= limits.stallMs) {
        resolve(cutOf("stall", limits.stallMs, activity));
        return;
      }
      // Activity moved the clock on: wait out what is left of the limit instead of resetting a
      // timer on every chunk the agent sends.
      stall = setTimeout(check, limits.stallMs - idle);
    };
    stall = setTimeout(check, limits.stallMs);
    if (limits.maxMs !== undefined) {
      const maxMs = limits.maxMs;
      const started = Date.now();
      let credited = 0;
      const atLimit = (): void => {
        // The wall limit is put off by what the turn waited for the work pool since it began.
        const owed = (limits.paused?.(started) ?? 0) - credited;
        if (owed <= 0) {
          resolve(cutOf("max", maxMs, activity));
          return;
        }
        credited += owed;
        hard = setTimeout(atLimit, owed);
      };
      hard = setTimeout(atLimit, maxMs);
    }
  });
  return {
    cut,
    stop(): void {
      clearTimeout(stall);
      clearTimeout(hard);
    },
  };
}

/** The message of a cut turn: which limit cut it, what the agent last did, and what to raise. */
export function cutMessage(adapter: string, cut: TurnCut): string {
  const last =
    cut.lastActivity === undefined
      ? `it sent nothing at all after the turn started at ${cut.lastActivityAt}`
      : `its last activity was at ${cut.lastActivityAt}: ${cut.lastActivity}`;
  if (cut.limit === "max") {
    return `Agent \`${adapter}\` was cut by the hard limit on a turn's wall time, \`x-ofs.turn.maxSeconds\` ${cut.limitSeconds} s. The agent was still running the turn (${last}). Raise or remove that limit to let a turn run longer.`;
  }
  return `Agent \`${adapter}\` showed no activity for ${cut.limitSeconds} s, so the turn was cut as stalled (${last}). The runtime does not limit how long an agent works, only how long it stays silent: raise \`x-ofs.turn.stallSeconds\` if this agent may be quiet for longer.`;
}

/** A tool call as activity: its title and kind, never its input, output or diff. */
function toolCallActivity(
  title: string | null | undefined,
  kind: string | null | undefined,
  status: string | null | undefined,
): string {
  const named =
    title === null || title === undefined || title === ""
      ? "tool call"
      : `tool call ${JSON.stringify(title)}`;
  const about = [kind, status].filter(
    (part) => part !== null && part !== undefined && part !== "",
  );
  return about.length > 0 ? `${named} (${about.join(", ")})` : named;
}

/** What one session update was, for the log and the cut message. Never its content. */
export function describeUpdate(update: SessionUpdate): string {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      return "message text";
    case "agent_thought_chunk":
      return "thought text";
    case "user_message_chunk":
      return "replayed user message";
    case "tool_call":
      return toolCallActivity(update.title, update.kind, update.status);
    case "tool_call_update":
      return toolCallActivity(update.title, update.kind, update.status);
    case "plan":
    case "plan_update":
    case "plan_removed":
      return "plan";
    default:
      return update.sessionUpdate.replaceAll("_", " ");
  }
}
