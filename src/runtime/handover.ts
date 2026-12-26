/**
 * Two runners of one home while one takes over from the other (`ofs start --take-over`,
 * docs/execution.md, "A runner that takes over"), in `runtime.db` beside the runner's lock
 * (`machine.ts`). The runner that takes over gets the lock. The one before it is asked to stop after
 * its running steps, as `ofs stop` asks it, and keeps a row of its own among the processes until
 * they have ended: so it goes on being asked, and being waited for, by its own name.
 *
 * Every runner writes down which build it is and which formats of the store and of the log it
 * reads and writes. One that did not, or that has others than the new build, cannot be taken over
 * from: the new build would change the store under it.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Actor } from "../exec/actor.js";

/** A build of the runtime, as two runners of one home compare it. */
export interface RunnerBuild {
  version: string;
  /** The format of the state store it reads and writes. */
  store: number;
  /** The format of the events it writes. */
  events: number;
}

/** A table of its own, so a `runtime.db` an older version made needs no change. */
export const RUNNERS_TABLE = `
  CREATE TABLE IF NOT EXISTS runners (
    owner TEXT PRIMARY KEY, version TEXT NOT NULL, store INTEGER NOT NULL, events INTEGER NOT NULL,
    handed_to TEXT, busy TEXT, noted INTEGER NOT NULL DEFAULT 0);
`;

const LEAVING = "leaving:";

const handedTo = z.object({
  pid: z.number(),
  version: z.string(),
  /** The steps the runner before it ran at that moment. */
  steps: z.number(),
});
export type HandedTo = z.output<typeof handedTo>;

/** A live runner that another one took over from, and that still ends its steps. */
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
}

const POLL = "poll ";
export const pollKey = (factoryId: string, automation: string): string =>
  `${POLL}${factoryId}/${automation}`;
export const benchKey = (factoryId: string, runId: string): string =>
  `bench ${factoryId}/${runId}`;
/** What it does for no task: plugins' deliveries, the search for landed work, the upkeep. */
export const BESIDE = "beside";

/** Whether the process of a row is gone or silent. */
type Stale = (pid: number, heartbeatAt: number) => boolean;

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

const hasTables = (db: DatabaseSync): boolean =>
  Number(
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('processes', 'runners', 'slots')",
      )
      .get()?.["n"],
  ) === 3;

/** The runners that hand over now, the oldest first. None in a database an older version made. */
export function leavingRunners(
  db: DatabaseSync,
  stale: Stale,
): LeavingRunner[] {
  if (!hasTables(db)) return [];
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
    .filter((row) => !stale(row.pid, row.heartbeat_at))
    .map((row) => {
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
      };
    });
}

/** The build the runner `owner` wrote down; undefined for one of a version that wrote none. */
export function buildOf(
  db: DatabaseSync,
  owner: string,
): RunnerBuild | undefined {
  if (!hasTables(db)) return undefined;
  return buildRow.parse(
    db
      .prepare("SELECT version, store, events FROM runners WHERE owner = ?")
      .get(owner),
  );
}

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
  if (differs === undefined) return undefined;
  const what = differs === "store" ? "state store" : "event log";
  return `this build (version ${build.version}) cannot run beside the runner (pid ${at.pid}, version ${theirs.version}): it has format ${build[differs]} of the ${what}, and that runner reads and writes format ${theirs[differs]}. ${way}`;
}

/** Writes down the build of the runner that has just got the lock. Inside a transaction. */
export function writeBuild(
  db: DatabaseSync,
  owner: string,
  { version, store, events }: RunnerBuild,
): void {
  db.prepare(
    "INSERT INTO runners (owner, version, store, events) VALUES (?, ?, ?, ?)",
  ).run(owner, version, store, events);
}

/**
 * Moves the runner `from` aside, so that the lock is free for the one that takes over. The caller
 * asks it to stop after its running steps (`writeStop`). Inside a transaction.
 */
export function handOver(
  db: DatabaseSync,
  from: { owner: string; pid: number },
  to: { pid: number; version: string },
): void {
  const slots = db
    .prepare("SELECT COUNT(*) AS n FROM slots WHERE pid = ?")
    .get(from.pid);
  const handed: HandedTo = { ...to, steps: Number(slots?.["n"] ?? 0) };
  db.prepare("UPDATE processes SET name = ? WHERE owner = ?").run(
    `${LEAVING}${from.owner}`,
    from.owner,
  );
  db.prepare("UPDATE runners SET handed_to = ? WHERE owner = ?").run(
    JSON.stringify(handed),
    from.owner,
  );
}

/** Removes what runners that are gone left behind, their requests to stop included. Inside a transaction. */
export function forgetGone(
  db: DatabaseSync,
  live: readonly LeavingRunner[],
): void {
  const owners = JSON.stringify(live.map(({ owner }) => owner));
  const others = "owner NOT IN (SELECT value FROM json_each(?))";
  db.prepare(
    `DELETE FROM processes WHERE name LIKE '${LEAVING}%' AND ${others}`,
  ).run(owners);
  for (const table of ["stop_requests", "stop_actors", "runners"])
    db.prepare(`DELETE FROM ${table} WHERE ${others}`).run(owners);
}

/** A request to stop: to whom, how, and who asks. */
interface StopRequest {
  owner: string;
  how: "after-steps" | "now";
  actor: Actor | undefined;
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
  const before = db
    .prepare("SELECT how FROM stop_requests WHERE owner = ?")
    .get(owner);
  if (before === undefined) return false;
  const asked = before["how"];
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
