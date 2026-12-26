/**
 * Machine-wide coordination between runners on one `$OFS_HOME`, in a small SQLite
 * database (`$OFS_HOME/runtime.db`, every change in a `BEGIN IMMEDIATE` transaction):
 *
 * - **Run slots.** At most a factory's own number of tasks run at the same time, and at most
 *   `limits.parallelRuns` of all factories without one (`factory-slots.ts`). A runner holds a slot only while it runs a task
 *   (a task waiting at a gate holds none). Each slot names its process and is kept alive by a
 *   heartbeat; a slot whose process is gone, or whose heartbeat stopped, is taken over. Who may
 *   take one, and which tasks go first, is in `slots.ts`.
 * - **The `ofs start` lock and heartbeat.** One long-running runner per `$OFS_HOME`.
 *   Other commands read its heartbeat to know whether one is alive. Its row also says what it
 *   holds back and why (`runner-holds.ts`), which ends with it.
 * - **The request to stop.** `ofs stop` writes it for the process that holds the lock, and that
 *   process looks for it: a signal would end a process at once on Windows.
 * - **A runner that hands over.** While another one takes over from it, it keeps a row beside the
 *   lock until its running steps have ended (`handover.ts`).
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Actor } from "../exec/actor.js";
import { ofsHome } from "../exec/home.js";
import {
  besideRefusal,
  forgetGone,
  handedOver,
  type HandedTo,
  handOver,
  type LeavingRunner,
  leavingRunners,
  type RunnerBuild,
  stopActorOf,
  stopForSomebody,
  stopOf,
  writeBuild,
  writeStop,
} from "./handover.js";
import {
  processInfo,
  processRowSchema,
  processRowsSchema,
  type RuntimeProcessInfo,
  type SlotHolder,
  slotRowsSchema,
} from "./machine-rows.js";
import {
  HEARTBEAT,
  pidAlive,
  presenceAt,
  type PresenceOf,
  startedAfter,
} from "./presence.js";
import { openMachineDb } from "./runtime-tables.js";
import {
  freeSlot,
  leaveQueue,
  takeSlot,
  waitingIn,
  type SlotRequest,
} from "./slots.js";
import { lookBack, takeBack, type TakenBack } from "./take-back.js";

export type { RuntimeProcessInfo, SlotHolder } from "./machine-rows.js";
export { pidAlive } from "./presence.js";

export interface MachineTiming {
  /** A slot or runtime heartbeat older than this is stale. Default 60 s. */
  staleMs?: number;
  /** How often holders renew their heartbeat. Default `staleMs / 4`. */
  heartbeatMs?: number;
  now?: () => number;
}

export interface Held {
  release(): void;
}

/** How a runner is asked to stop: after the steps that run now, or at once. */
export type StopHow = "after-steps" | "now";

/** The `ofs start` lock as its holder has it. */
export interface HeldRuntime extends Held {
  /** Writes what the runner holds back, for other processes to read (`runtimeProcess`). */
  tellHolds(holds: string): void;
  /** What `ofs stop` asked of this process so far. */
  stopAsked(): StopHow | undefined;
  /** Who asked it; undefined when nobody did, or the request does not say. */
  stopActor(): Actor | undefined;
  /** The runner that took over from this one; undefined while none did. */
  handedTo(): HandedTo | undefined;
  /** Says what this runner still does beside its tasks, once its loop has ended. */
  stillDoes(keys: readonly string[]): void;
  /** Writes down that this process stops by itself (Ctrl-C), as if it had been asked to. */
  stops(): void;
  /**
   * After a handover: makes this the runner again when the one that took over is gone and nobody
   * asked for a stop. `replaced` is an owner whose process is known to be gone (`lookBack`).
   */
  takeBack(replaced: string | undefined): TakenBack;
  /**
   * Gives up the lock. A runner that `failed` while another one still hands over to it leaves its
   * row as that of a process that died, so that the other one takes the lock back.
   */
  release(failed?: boolean): void;
}

/** What came of asking the runner to stop. */
type StopAsked =
  /** No process is recorded. */
  | { kind: "none" }
  /** One is recorded, but no process has its id any more. */
  | { kind: "gone"; pid: number }
  /** A process with its id runs, but its heartbeat stopped: it hangs, or the id is another's by now. */
  | { kind: "stalled"; pid: number }
  /** It runs a version that does not look for the request. */
  | { kind: "deaf"; pid: number }
  /**
   * The request is written; `steps` is how many steps the process ran then. `others` are the runners
   * that hand over to it, which were asked too; their steps are in `steps`.
   */
  | (RunnerId & { kind: "asked"; steps: number; others: RunnerId[] });

interface RunnerId {
  pid: number;
  owner: string;
}

/** Where a process that was asked to stop is. `silent`: it exists, but its heartbeat stopped. */
type StopProgress = "running" | "silent" | "dead" | "released";

/**
 * The `ofs start` lock: held, not taken because a process that is there (the holder, which may be
 * silent) has it, or `refused`: this build cannot run beside a runner that is there.
 */
interface RuntimeLock {
  held?: HeldRuntime;
  holder?: RuntimeProcessInfo;
  refused?: string;
}

/** What a process asks for the lock with. */
interface LockAsk {
  /** Its build. Without one, no other runner can take over from it. */
  build?: RunnerBuild;
  /** Takes over from a live runner, as whoever asks for it. */
  takeOver?: { actor: Actor } | undefined;
}

const isThere = ({ alive, silent }: RuntimeProcessInfo) => alive || silent;

/** Busy or closed: what is not written now is written with the next change, or goes stale. */
function tried<T>(write: () => T): T | undefined {
  try {
    return write();
  } catch {
    return undefined;
  }
}

export class MachineState {
  readonly staleMs: number;
  readonly heartbeatMs: number;
  /** How long a silent runner is given to report: two heartbeats. Awake, it reports within one. */
  readonly answerMs: number;
  readonly now: () => number;
  private readonly db: DatabaseSync;

  private constructor(db: DatabaseSync, timing: MachineTiming) {
    this.db = db;
    this.staleMs = timing.staleMs ?? HEARTBEAT.staleMs;
    this.heartbeatMs =
      timing.heartbeatMs ??
      Math.max(10, Math.floor(this.staleMs / HEARTBEAT.beats));
    this.answerMs = 2 * this.heartbeatMs;
    this.now = timing.now ?? Date.now;
  }

  static open(
    env: NodeJS.ProcessEnv = process.env,
    timing: MachineTiming = {},
  ): MachineState {
    const home = ofsHome(env);
    mkdirSync(home, { recursive: true });
    return new MachineState(openMachineDb(join(home, "runtime.db")), timing);
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }

  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private get presenceOf(): PresenceOf {
    return presenceAt(this.now(), this.staleMs);
  }

  private stale(pid: number, heartbeatAt: number): boolean {
    return this.presenceOf(pid, heartbeatAt) !== "alive";
  }

  private heartbeat(sql: string, owner: string): NodeJS.Timeout {
    const timer = setInterval(() => {
      try {
        this.db.prepare(sql).run(this.now(), owner);
      } catch {
        // busy or closed: the next beat tries again
      }
    }, this.heartbeatMs);
    timer.unref();
    return timer;
  }

  // -------------------------------------------------------------------------
  // Slots
  // -------------------------------------------------------------------------

  /** Live slot holders (stale ones are left out). */
  slots(): SlotHolder[] {
    const rows = slotRowsSchema.parse(
      this.db.prepare("SELECT * FROM slots ORDER BY acquired_at").all(),
    );
    return rows.filter((s) => !this.stale(s.pid, s.heartbeatAt));
  }

  /**
   * Takes a slot if the task may have one (`slots.ts`). Stale slots are freed first. `asker` names
   * who will ask again when there is none (`SlotAsker`): the task then keeps its place.
   */
  tryAcquireSlot(
    request: SlotRequest,
    asker?: string,
  ): (Held & { owner: string }) | undefined {
    const owner = randomUUID();
    const taken = this.tx(() =>
      takeSlot(this.db, {
        request,
        owner,
        asker,
        now: this.now(),
        stale: (pid, heartbeatAt) => this.stale(pid, heartbeatAt),
      }),
    );
    if (!taken) return undefined;
    const timer = this.heartbeat(
      "UPDATE slots SET heartbeat_at = ? WHERE owner = ?",
      owner,
    );
    return {
      owner,
      release: () => {
        clearInterval(timer);
        try {
          this.tx(() => freeSlot(this.db, owner));
        } catch {
          // closed: the slot goes stale and is taken over
        }
      },
    };
  }

  /** The task of `request` no longer waits for a slot in the name of `asker`. */
  leaveSlotQueue(asker: string, request: SlotRequest): void {
    try {
      leaveQueue(this.db, asker, request);
    } catch {
      // busy or closed: nobody asks for it any more, so its row goes stale
    }
  }

  /** The tasks of a factory that a live process waits for a slot for. */
  waiting(factoryId: string): string[] {
    return waitingIn(this.db, (pid, at) => this.stale(pid, at))
      .filter((one) => one.factoryId === factoryId)
      .map(({ taskId }) => taskId);
  }

  // -------------------------------------------------------------------------
  // The runner (`ofs start`)
  // -------------------------------------------------------------------------

  runtimeProcess(): RuntimeProcessInfo | undefined {
    const row = processRowSchema.parse(
      this.db.prepare("SELECT * FROM processes WHERE name = 'start'").get(),
    );
    return row && processInfo(row, this.presenceOf);
  }

  /** The runners that hand over, the oldest first: those that are alive, and those that are silent. */
  leaving(): LeavingRunner[] {
    return leavingRunners(this.db, this.presenceOf);
  }

  /**
   * Forgets the runners that are silent because they ended, and whose process id another program
   * got since. It runs a program for each silent one, and nothing when there is none.
   */
  forgetReplaced(): void {
    const rows = processRowsSchema.parse(
      this.db.prepare("SELECT * FROM processes").all(),
    );
    for (const { owner, pid, heartbeat_at: beat } of rows)
      if (this.presenceOf(pid, beat) === "silent" && startedAfter(pid, beat))
        this.db
          .prepare("DELETE FROM processes WHERE owner = ? AND heartbeat_at = ?")
          .run(owner, beat);
  }

  /** The logs of the tasks say that this runner handed over. */
  handoverNoted(owner: string): void {
    this.db.prepare("UPDATE runners SET noted = 1 WHERE owner = ?").run(owner);
  }

  private startOwner(): string {
    const row = this.db
      .prepare("SELECT owner FROM processes WHERE name = 'start'")
      .get();
    return String(row?.["owner"]);
  }

  /**
   * Takes the `ofs start` lock. A process that holds it and is there keeps it (`holder`), unless this
   * one takes over: then that process is asked to stop after its running steps. One that is silent
   * is not taken over from: it may have more to run once it wakes, and could not be told. Refused,
   * before anything is written, when this build cannot run beside a runner that is there.
   */
  acquireRuntimeLock({ build, takeOver }: LockAsk = {}): RuntimeLock {
    const owner = randomUUID();
    const none = this.tx((): RuntimeLock | undefined => {
      const current = this.runtimeProcess();
      const holder = current && isThere(current) ? current : undefined;
      if (holder !== undefined && takeOver === undefined) return { holder };
      const from = holder && { pid: holder.pid, owner: this.startOwner() };
      const beside: RunnerId[] = this.leaving();
      if (from !== undefined) beside.push(from);
      const refused = this.refusedBeside(beside, build);
      if (refused !== undefined) return { refused };
      if (holder?.silent === true) return { holder };
      if (from !== undefined) {
        const { version = "" } = build ?? {};
        const actor = takeOver?.actor;
        handOver(this.db, from, { pid: process.pid, version, actor });
      }
      // What was asked of a process that is gone is dropped.
      forgetGone(this.db, this.leaving());
      const now = this.now();
      this.db
        .prepare(
          `INSERT INTO processes (name, owner, pid, started_at, heartbeat_at) VALUES ('start', ?, ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET owner = excluded.owner, pid = excluded.pid,
             started_at = excluded.started_at, heartbeat_at = excluded.heartbeat_at,
             holds = NULL`,
        )
        .run(owner, process.pid, now, now);
      // The row says that this process looks for a request.
      this.db
        .prepare("INSERT INTO stop_requests (owner, how) VALUES (?, NULL)")
        .run(owner);
      if (build !== undefined) writeBuild(this.db, owner, build);
      return undefined;
    });
    return none ?? { held: this.held(owner) };
  }

  /** Why `build` cannot run beside one of these runners; undefined when it can. */
  private refusedBeside(
    runners: readonly RunnerId[],
    build: RunnerBuild | undefined,
  ): string | undefined {
    if (build === undefined) return undefined;
    for (const one of runners) {
      const refused = besideRefusal(this.db, one, build);
      if (refused !== undefined) return refused;
    }
    return undefined;
  }

  /** The lock as this process holds it, also after another runner took over from it. */
  private held(owner: string): HeldRuntime {
    const timer = this.heartbeat(
      "UPDATE processes SET heartbeat_at = ? WHERE owner = ?",
      owner,
    );
    return {
      // Throws when the database is busy: the runner then writes it with its next look.
      tellHolds: (holds) => {
        this.db
          .prepare(
            "UPDATE processes SET holds = ? WHERE name = 'start' AND owner = ?",
          )
          .run(holds, owner);
      },
      stopAsked: () => this.stopAsked(owner),
      // Busy, closed or not readable: the stop itself does not depend on it.
      stopActor: () => tried(() => stopActorOf(this.db, owner)),
      handedTo: () => tried(() => handedOver(this.db, owner)),
      stillDoes: (keys) =>
        void tried(() =>
          this.db
            .prepare("UPDATE runners SET busy = ? WHERE owner = ?")
            .run(JSON.stringify(keys), owner),
        ),
      stops: () =>
        void tried(() =>
          stopForSomebody(this.db, {
            owner,
            how: "after-steps",
            actor: undefined,
          }),
        ),
      takeBack: (replaced) =>
        tried(() => this.takeBack(owner, replaced)) ?? { kind: "no" },
      release: (failed = false) => {
        clearInterval(timer);
        tried(() => {
          if (failed && this.leaving().length > 0 && this.leaveAsDead(owner))
            return;
          this.db.prepare("DELETE FROM processes WHERE owner = ?").run(owner);
        });
      },
    };
  }

  private takeBack(owner: string, replaced: string | undefined): TakenBack {
    const clock = { now: this.now(), staleMs: this.staleMs, replaced };
    // Read first, without the right to write: a runner that hands over looks at every poll.
    const found = lookBack(this.db, owner, clock);
    if (found.kind !== "gone") return found;
    return this.tx(() => takeBack(this.db, owner, clock));
  }

  /** Makes the heartbeat of the runner `owner` an old one. False when it does not have the lock. */
  private leaveAsDead(owner: string): boolean {
    const { changes } = this.db
      .prepare(
        "UPDATE processes SET heartbeat_at = ? WHERE owner = ? AND name = 'start'",
      )
      .run(this.now() - this.staleMs - 1, owner);
    return Number(changes) > 0;
  }

  /** What was asked of the process that holds or held the lock as `owner`, until the next one takes it. */
  stopAsked(owner: string): StopHow | undefined {
    // Busy or closed: the next look tries again.
    return tried(() => stopOf(this.db, owner)) ?? undefined;
  }

  /**
   * Asks the live runner to stop, and those that hand over to it. A request to stop at once is
   * never weakened (`writeStop`). When the runner is gone and one that handed over to it still ends
   * its steps, that one is the runner that was asked.
   */
  askToStop(how: StopHow, actor?: Actor): StopAsked {
    return this.tx((): StopAsked => {
      const asked: RunnerId[] = this.leaving();
      for (const { owner } of asked)
        stopForSomebody(this.db, { owner, how, actor });
      const current = this.runtimeProcess();
      if (current !== undefined && pidAlive(current.pid)) {
        const { pid } = current;
        if (!current.alive) return { kind: "stalled", pid };
        const owner = this.startOwner();
        if (!writeStop(this.db, { owner, how, actor }))
          return { kind: "deaf", pid };
        asked.unshift({ pid, owner });
      }
      const [first, ...others] = asked.map(({ pid, owner }) => ({
        pid,
        owner,
      }));
      if (first === undefined)
        return current === undefined
          ? { kind: "none" }
          : { kind: "gone", pid: current.pid };
      const pids = new Set(asked.map(({ pid }) => pid));
      const steps = this.slots().filter((s) => pids.has(s.pid)).length;
      return { kind: "asked", ...first, steps, others };
    });
  }

  /** Where the process that holds or held the lock as `owner` is. */
  stopProgress(owner: string): StopProgress {
    const row = processRowSchema.parse(
      this.db.prepare("SELECT * FROM processes WHERE owner = ?").get(owner),
    );
    if (row === undefined) return "released";
    if (!pidAlive(row.pid)) return "dead";
    return this.stale(row.pid, row.heartbeat_at) ? "silent" : "running";
  }
}
