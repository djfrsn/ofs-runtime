/**
 * Two runners of one home while one takes over from the other (`ofs start --take-over`,
 * docs/execution.md, "A runner that takes over"), in `runtime.db` beside the runner's lock
 * (`machine.ts`). The runner that takes over gets the lock. The one before it is asked to stop after
 * its running steps, as `ofs stop` asks it, and keeps a row of its own among the processes until
 * they have ended: so it goes on being asked, and being waited for, by its own name.
 *
 * Every runner writes down which build it is, which formats of the store and of the log it reads and
 * writes, and what it agrees on with a runner beside it (`BESIDE_FORMAT`). One that did not, or that
 * has others than the new build, cannot be taken over from: the new build would change the store or
 * the shared tables under it.
 *
 * When the runner that took over dies, the one before it takes the lock back (`takeBack`).
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { type Actor, actorIn } from "../exec/actor.js";
import type { Halt } from "./machine-rows.js";
import type { PresenceOf } from "./presence.js";
import { QUEUE_SINCE } from "./runtime-tables.js";

/** A build of the runtime, as two runners of one home compare it. */
export interface RunnerBuild {
  version: string;
  /** The format of the state store it reads and writes. */
  store: number;
  /** The format of the events it writes. */
  events: number;
  /** What it must agree on with a runner beside it (`BESIDE_FORMAT`). */
  beside: number;
}

export const LEAVING = "leaving:";

const handedTo = z.object({
  pid: z.number(),
  version: z.string(),
  /** The steps the runner before it ran at that moment. */
  steps: z.number(),
  /** Somebody asked it to stop, not the takeover alone: it never starts steps again. */
  asked: z.boolean().optional(),
});
export type HandedTo = z.output<typeof handedTo>;

/** A runner that another one took over from, and that still ends its steps. */
export interface LeavingRunner {
  owner: string;
  pid: number;
  version: string;
  handedTo: HandedTo;
  /** The steps it still runs: the tasks that hold a run slot of its process, and its polls. */
  steps: number;
  /**
   * What it still does beside its tasks, each by a key (`pollKey`, `benchKey`, `BESIDE`); undefined
   * until its loop has ended, which may still begin something until then.
   */
  busy: readonly string[] | undefined;
  /** Whether the logs of the tasks say that it handed over. */
  noted: boolean;
  /** Its process is there, but has not reported for a while (`presence.ts`). */
  silent: boolean;
}

const POLL = "poll ";
export const pollKey = (factoryId: string, automation: string): string =>
  `${POLL}${factoryId}/${automation}`;
export const benchKey = (factoryId: string, runId: string): string =>
  `bench ${factoryId}/${runId}`;
/** What it does for no task: plugins' deliveries, the search for landed work, the upkeep. */
export const BESIDE = "beside";

const leavingRows = z.array(
  z.object({
    owner: z.string(),
    pid: z.number(),
    heartbeat_at: z.number(),
    version: z.string(),
    handed_to: z.string(),
    busy: z.string().nullable(),
    noted: z.number(),
    slots: z.number(),
  }),
);
const busyKeys = z.array(z.string());
const buildRow = z
  .object({ version: z.string(), store: z.number(), events: z.number() })
  .optional();

const hasTables = (db: DatabaseSync, ...names: string[]): boolean =>
  Number(
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN (SELECT value FROM json_each(?))",
      )
      .get(JSON.stringify(names))?.["n"],
  ) === names.length;

/**
 * The runners that hand over now, the oldest first, without those that are gone. None in a database
 * an older version made.
 */
export function leavingRunners(
  db: DatabaseSync,
  presenceOf: PresenceOf,
): LeavingRunner[] {
  if (!hasTables(db, "processes", "runners", "slots")) return [];
  const rows = leavingRows.parse(
    db
      .prepare(
        `SELECT p.owner, p.pid, p.heartbeat_at, r.version, r.handed_to, r.busy, r.noted,
           (SELECT COUNT(*) FROM slots s WHERE s.pid = p.pid) AS slots
         FROM processes p JOIN runners r ON r.owner = p.owner
         WHERE p.name LIKE '${LEAVING}%' AND r.handed_to IS NOT NULL ORDER BY p.started_at`,
      )
      .all(),
  );
  return rows
    .map((row) => ({ row, at: presenceOf(row.pid, row.heartbeat_at) }))
    .filter(({ at }) => at !== "gone")
    .map(({ row, at }) => {
      const busy =
        row.busy === null ? undefined : busyKeys.parse(JSON.parse(row.busy));
      const polls = busy?.filter((key) => key.startsWith(POLL)).length ?? 0;
      return {
        owner: row.owner,
        pid: row.pid,
        version: row.version,
        handedTo: handedTo.parse(JSON.parse(row.handed_to)),
        steps: row.slots + polls,
        busy,
        noted: row.noted === 1,
        silent: at === "silent",
      };
    });
}

/** The build the runner `owner` wrote down; undefined for one of a version that wrote none. */
export function buildOf(
  db: DatabaseSync,
  owner: string,
): Omit<RunnerBuild, "beside"> | undefined {
  if (!hasTables(db, "runners")) return undefined;
  return buildRow.parse(
    db
      .prepare("SELECT version, store, events FROM runners WHERE owner = ?")
      .get(owner),
  );
}

const rulesRow = z
  .object({ beside: z.number(), outlived: z.string().nullable() })
  .optional();

/** What the runner `owner` wrote in `runner_rules`; undefined for one of a version that wrote none. */
const rulesOf = (db: DatabaseSync, owner: string) =>
  hasTables(db, "runner_rules")
    ? rulesRow.parse(
        db
          .prepare("SELECT beside, outlived FROM runner_rules WHERE owner = ?")
          .get(owner),
      )
    : undefined;

/** Why `build` cannot run beside the runner `at`; undefined when it can. */
export function besideRefusal(
  db: DatabaseSync,
  at: { owner: string; pid: number },
  build: RunnerBuild,
): string | undefined {
  const theirs = buildOf(db, at.owner);
  const way = "Nothing was changed. Use ofs stop, then ofs start";
  if (theirs === undefined)
    return `the runner (pid ${at.pid}) is of a build that cannot hand over to another. ${way}`;
  const differs = (["store", "events"] as const).find(
    (of) => theirs[of] !== build[of],
  );
  const pair = `this build (version ${build.version}) cannot run beside the runner (pid ${at.pid}, version ${theirs.version})`;
  if (differs !== undefined) {
    const what = differs === "store" ? "state store" : "event log";
    return `${pair}: it has format ${build[differs]} of the ${what}, and that runner reads and writes format ${theirs[differs]}. ${way}`;
  }
  const beside = rulesOf(db, at.owner)?.beside;
  if (beside === build.beside) return undefined;
  return `${pair}: it shares run slots, the work pool and the tasks by rules ${build.beside}, and that runner ${beside === undefined ? "wrote down none" : `by rules ${beside}`}. ${way}`;
}

/** Writes down the build of the runner that has just got the lock. Inside a transaction. */
export function writeBuild(
  db: DatabaseSync,
  owner: string,
  { version, store, events, beside }: RunnerBuild,
): void {
  db.prepare(
    "INSERT INTO runners (owner, version, store, events) VALUES (?, ?, ?, ?)",
  ).run(owner, version, store, events);
  db.prepare("INSERT INTO runner_rules (owner, beside) VALUES (?, ?)").run(
    owner,
    beside,
  );
}

/** The steps the process ran: a row of one that is gone stays until another process takes a slot. */
export const slotsOf = (db: DatabaseSync, pid: number): number =>
  Number(
    db.prepare("SELECT COUNT(*) AS n FROM slots WHERE pid = ?").get(pid)?.[
      "n"
    ] ?? 0,
  );

/**
 * Moves the runner `from` aside, so that the lock is free for the one that takes over, and asks it
 * to stop after its running steps, in the name of `actor`. Inside a transaction.
 */
export function handOver(
  db: DatabaseSync,
  from: { owner: string; pid: number },
  to: { pid: number; version: string; actor: Actor | undefined },
): void {
  const handed: HandedTo = {
    pid: to.pid,
    version: to.version,
    steps: slotsOf(db, from.pid),
  };
  if (stopOf(db, from.owner) !== null) handed.asked = true;
  writeStop(db, { owner: from.owner, how: "after-steps", actor: to.actor });
  db.prepare("UPDATE processes SET name = ? WHERE owner = ?").run(
    `${LEAVING}${from.owner}`,
    from.owner,
  );
  db.prepare("UPDATE runners SET handed_to = ? WHERE owner = ?").run(
    JSON.stringify(handed),
    from.owner,
  );
}

/**
 * Removes what runners that are gone left behind, their requests to stop included; `live` are all
 * the others. Inside a transaction.
 */
export function forgetGone(
  db: DatabaseSync,
  live: readonly { owner: string }[],
): void {
  const owners = JSON.stringify(live.map(({ owner }) => owner));
  const others = "owner NOT IN (SELECT value FROM json_each(?))";
  db.prepare(
    `DELETE FROM processes WHERE name LIKE '${LEAVING}%' AND ${others}`,
  ).run(owners);
  for (const table of [
    "stop_requests",
    "stop_actors",
    "runners",
    "runner_rules",
  ])
    db.prepare(`DELETE FROM ${table} WHERE ${others}`).run(owners);
}

/** A request to stop: to whom, how, and who asks. */
interface StopRequest {
  owner: string;
  how: "after-steps" | "now";
  actor: Actor | undefined;
}

const stopRow = z
  .object({ how: z.enum(["after-steps", "now"]).nullable() })
  .optional();

/**
 * What was asked of the runner `owner`: null when nothing was, undefined when it is of a version
 * that does not look for a request. It has a row from the moment it holds the lock.
 */
export const stopOf = (
  db: DatabaseSync,
  owner: string,
): "after-steps" | "now" | null | undefined =>
  stopRow.parse(
    db.prepare("SELECT how FROM stop_requests WHERE owner = ?").get(owner),
  )?.how;

/** Why the runner `owner` starts no queued task; undefined for one that does. */
export function haltOf(db: DatabaseSync, owner: string): Halt | undefined {
  const asked = hasTables(db, "stop_requests") ? stopOf(db, owner) : null;
  if (asked != null) return "stopping";
  const beside = rulesOf(db, owner)?.beside ?? 0;
  return beside < QUEUE_SINCE ? "older" : undefined;
}

/**
 * Writes the request where the runner looks for it; false when it is of a version that does not look.
 * One to stop at once is never weakened. Who asked is kept when the request changes what was asked:
 * the first one, or one that asks for more. Inside a transaction.
 */
export function writeStop(
  db: DatabaseSync,
  { owner, how, actor }: StopRequest,
): boolean {
  const asked = stopOf(db, owner);
  if (asked === undefined) return false;
  if (asked === "now" || asked === how) return true;
  db.prepare("UPDATE stop_requests SET how = ? WHERE owner = ?").run(
    how,
    owner,
  );
  if (actor !== undefined)
    db.prepare("REPLACE INTO stop_actors (owner, actor) VALUES (?, ?)").run(
      owner,
      JSON.stringify(actor),
    );
  return true;
}

/**
 * Asks a runner to stop, for somebody and not for a takeover: if it hands over, it does not take the
 * lock back from then on.
 */
export function stopForSomebody(db: DatabaseSync, request: StopRequest): void {
  writeStop(db, request);
  db.prepare(
    "UPDATE runners SET handed_to = json_set(handed_to, '$.asked', json('true')) WHERE owner = ? AND handed_to IS NOT NULL",
  ).run(request.owner);
}

/** To whom the runner `owner` handed over; undefined while it did not. */
export function handedOver(
  db: DatabaseSync,
  owner: string,
): HandedTo | undefined {
  const row = db
    .prepare("SELECT handed_to FROM runners WHERE owner = ?")
    .get(owner);
  const text = row?.["handed_to"];
  return text === null || text === undefined
    ? undefined
    : handedTo.parse(JSON.parse(String(text)));
}

const outlived = z.object({
  pid: z.number(),
  version: z.string(),
  /** The steps it ran when it died. */
  steps: z.number(),
  /** When the runner before it started steps again. */
  at: z.number(),
});
/** A runner that took over and died, as the one that took the lock back remembers it. */
export type Outlived = z.output<typeof outlived>;

/** Which runner took over from `owner` and died, so that `owner` starts steps again. */
export function outlivedBy(
  db: DatabaseSync,
  owner: string,
): Outlived | undefined {
  const text = rulesOf(db, owner)?.outlived ?? undefined;
  return text === undefined ? undefined : outlived.parse(JSON.parse(text));
}

/** Who asked, as JSON in `stop_actors`: a table of its own, so an older `runtime.db` needs no change. */
const stopActorRow = z.object({ actor: z.string() }).optional();

/** Who asked the runner `owner` to stop, when the request says so. */
export function stopActorOf(
  db: DatabaseSync,
  owner: string,
): Actor | undefined {
  const row = stopActorRow.parse(
    db.prepare("SELECT actor FROM stop_actors WHERE owner = ?").get(owner),
  );
  return row === undefined ? undefined : actorIn(JSON.parse(row.actor));
}
