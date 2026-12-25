/**
 * The answers of the Automations routes (`automations.ts`), which the Automations page of the new
 * control room reads. An automation is a file of the factory; a poll is one record of its poll log
 * (docs/execution.md, "Poll triggers"). No field holds a path of this machine.
 */
import type { TaskCalledView } from "../api-types.js";

/**
 * What fires the automation. `poll`: it has `x-ofs.poll`, and starts a task for each new item.
 * `schedule`: it has a schedule trigger and no poll, and starts one task at each time. The others
 * run only when somebody asks: `hook` has a trigger of another provider, `none` no trigger.
 */
export type AutomationKind = "poll" | "schedule" | "hook" | "none";

/** A task a poll started, with what the factory's state says of it now: nothing when it is not in the store. */
interface AutomationStartedView extends Partial<TaskCalledView> {
  /** The key of the item it was started for, as the source gave it. */
  key: string;
  taskId: string;
  status?: string;
}

/** Who asked for a run. */
interface AutomationAskerView {
  kind: string;
  name: string;
  via: string;
}

/** One poll, or one start of the task of an automation without one, as the poll log keeps it. Texts from outside are cut and name no folder. */
export interface AutomationPollView {
  at: string;
  /** `task`: no poll, but the start of the automation's one task. */
  ran?: "task";
  /** Who asked for it; absent when its schedule fired it. */
  asked?: AutomationAskerView;
  result: "ok" | "failed";
  /** Why a failed poll failed. */
  reason?: string;
  exitCode: number | null;
  items: number;
  new: number;
  started: AutomationStartedView[];
  /** New items over the most one poll starts: started by a later poll. */
  held: string[];
  refused: Array<{ key: string; reason: string }>;
  /** Items another runtime holds the claim of. */
  skipped: Array<{ key: string; by: string; since?: string }>;
  /** What the poll did for the claims of this runtime's own tasks; absent when nothing. */
  claims?: {
    renewed: number;
    ended: number;
    lost: number;
    problems: Array<{ key: string; reason: string }>;
  };
  /** The end of the command's output: of a failed poll, and of one that listed nothing and said why. */
  output?: string;
}

/** What a poll looks for in the factory's own log. */
interface WatchView {
  /** A signal of docs/improve.md, or `any`; absent when `grades` is set. */
  problems?: string | undefined;
  /** The scorer whose failed tasks count. */
  grades?: string | undefined;
  at?: string;
  min: number;
  tasks: number;
  days: number;
}

export interface AutomationView {
  /** Its folder under `automations/`. */
  name: string;
  /** `displayName` of its file. */
  title?: string;
  /** The first line of its text, which heads every request it starts. */
  about: string;
  /** Its file, by its name in the factory. */
  file: string;
  kind: AutomationKind;
  /** `enabled: false` in its file switches it off; a loop is on only with `enabled: true`. */
  enabled: boolean;
  /** `ofs start` fires it by itself: it is on, and has a schedule the runtime reads. */
  fires: boolean;
  /** A request to run it now that no runner has taken yet. */
  asked?: { at: string; by?: AutomationAskerView };
  /** The cron of each schedule trigger, as written; read in UTC. */
  schedule: string[];
  /** Its other triggers, as `provider event`. */
  hooks: string[];
  /** When `ofs start` first saw its poll trigger; absent when it never did. */
  armedAt?: string;
  /** The loop its file says it is (`x-ofs.loop`): `self-improvement` or `qa`; absent for none. */
  loop?: string;
  /** In place of `run`: the problem in finished tasks the poll looks for (docs/improve.md). */
  watch?: WatchView;
  /** Why the watch starts nothing now: its scorer is not validated. */
  waiting?: string;
  /** Most of its tasks open at once; absent: no such limit. */
  maxOpen?: number;
  /** The command that lists the items. */
  run?: string;
  /** The command that claims an item before its task starts. */
  claim?: string;
  leaseSeconds?: number;
  maxItems?: number;
  timeoutSeconds?: number;
  /** The stage its tasks start at; absent: the blueprint's start. */
  stage?: string;
  /** Its tasks propose an improvement for what it watches; absent: they do the work themselves. */
  proposes?: true;
  /** The last poll, or the last start of its task. */
  lastPoll?: AutomationPollView;
  /** The newest kept poll that started a task; absent when none of the kept polls did. */
  lastTask?: AutomationPollView;
  /** When it is next due; absent when no `ofs start` process runs or nothing fires it. */
  nextDue?: string;
  failedInRow: number;
  failedInRowAtLeast: boolean;
}

/** `GET /api/factory/<id>/automations`: every automation of the factory. */
export interface AutomationsResponse {
  now: string;
  /** Whether an `ofs start` process runs: only then does anything fire. */
  polling: boolean;
  factory: { id: string; name: string };
  /** The name this runtime claims items under; absent when it never asked for a claim. */
  claimant?: string;
  automations: AutomationView[];
  /** Whether the factory's agents are asked what slowed them down (docs/complaints.md). */
  complaints?: boolean;
  /** Why the automations could not be read; `automations` is empty then. */
  problem?: string;
}

/** `GET /api/factory/<id>/automations/<name>`: one automation and its last polls, newest first. */
export interface AutomationPollsResponse {
  now: string;
  polling: boolean;
  factory: { id: string; name: string };
  claimant?: string;
  automation: AutomationView;
  polls: AutomationPollView[];
  /** How many polls the log keeps of it. */
  total: number;
  /** How many were asked for at most (`?limit=`, default 20, at most 200). */
  limit: number;
  /** Of the 24 hours before `now`: how many polls the log keeps, and how many of them failed. */
  day: { polls: number; failed: number };
}
