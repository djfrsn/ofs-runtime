/**
 * The answers of the Automations routes (`automations.ts`), which the Automations page of the new
 * control room reads. An automation is a file of the factory; a poll is one record of its poll log
 * (docs/execution.md, "Poll triggers"). No field holds a path of this machine.
 */

/**
 * What fires the automation. `poll`: it has `x-ofs.poll`, the one kind `ofs start` fires. The
 * others are validated and never fired: `schedule` has a schedule trigger and no poll, `hook` a
 * trigger of another provider, `none` no trigger.
 */
export type AutomationKind = "poll" | "schedule" | "hook" | "none";

/** A task a poll started, with what the factory's state says of it now. */
interface AutomationStartedView {
  /** The key of the item it was started for, as the source gave it. */
  key: string;
  taskId: string;
  /** The first line of the task's request; absent when the task is not in the store. */
  title?: string;
  status?: string;
}

/** One poll, as the poll log keeps it. Texts from outside are cut and name no folder. */
export interface AutomationPollView {
  at: string;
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
  /** The end of the command's output, for a failed poll. */
  output?: string;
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
  /** `enabled: false` in its file switches it off. */
  enabled: boolean;
  /** `ofs start` polls it: a poll trigger that is valid and not switched off. */
  polled: boolean;
  /** The cron of each schedule trigger, as written; read in UTC. */
  schedule: string[];
  /** Its other triggers, as `provider event`. */
  hooks: string[];
  /** When `ofs start` first saw its poll trigger; absent when it never did. */
  armedAt?: string;
  /** The command that lists the items. */
  run?: string;
  /** The command that claims an item before its task starts. */
  claim?: string;
  leaseSeconds?: number;
  maxItems?: number;
  timeoutSeconds?: number;
  /** The stage its tasks start at; absent: the blueprint's start. */
  stage?: string;
  lastPoll?: AutomationPollView;
  /** The newest kept poll that started a task; absent when none of the kept polls did. */
  lastTask?: AutomationPollView;
  /** When it is next due; absent when no `ofs start` process polls or it is not polled. */
  nextDue?: string;
  failedInRow: number;
  failedInRowAtLeast: boolean;
}

/** `GET /api/factory/<id>/automations`: every automation of the factory. */
export interface AutomationsResponse {
  now: string;
  /** Whether an `ofs start` process runs: only then is anything polled. */
  polling: boolean;
  factory: { id: string; name: string };
  /** The name this runtime claims items under; absent when it never asked for a claim. */
  claimant?: string;
  automations: AutomationView[];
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
