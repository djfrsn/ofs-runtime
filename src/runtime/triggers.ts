/**
 * What starts work by itself in `ofs start`: for each registered factory the scheduler reads its
 * automations (`src/load/poll.ts`), starts the task of each one without a poll whose time has come
 * (`task-starts.ts`; docs/execution.md, "Schedules that start a task"), and takes the requests to
 * run one now (`ask-automation.ts`), of either kind.
 *
 * Only `ofs start` does any of it: `ofs run`, `ofs resume` and the MCP server never build a
 * scheduler.
 */
import type { AutomationAsk } from "../exec/automation-state.js";
import type { Store } from "../exec/store.js";
import {
  type Automations,
  dueAfter,
  firesItself,
  type PollTrigger,
  readAutomations,
} from "../load/poll.js";
import type { RegisteredFactory } from "../registry/config.js";
import { pollKey } from "./handover.js";
import { describePoll } from "./poll-lines.js";
import { PollRunner } from "./poll-run.js";
import type { Runtime } from "./runtime.js";
import {
  askRefusal,
  dueTime,
  type Reason,
  refuseRun,
  startAutomation,
} from "./task-starts.js";

/** How often a factory's triggers are read again, on the runtime's clock: a cron counts minutes. */
const READ_EVERY_MS = 60_000;

/** The automations of one factory, as last read. */
interface Known extends Automations {
  readAt: number;
  /** False when the files could not be read: then nothing is known of them. */
  read: boolean;
}

export class PollScheduler {
  private readonly runtime: Runtime;
  private readonly log: (line: string) => void;
  private readonly onDone: () => void;
  /** Asked right before something starts: whether this runner may still start it, by its `pollKey`. */
  private readonly mayStart: (key: string) => boolean;
  private readonly polls: PollRunner;
  private readonly known = new Map<string, Known>();
  /** Why a factory's triggers could not be read, as last said, so it is said once. */
  private readonly unread = new Map<string, string>();
  private readonly running = new Map<string, Promise<void>>();
  /** When each trigger was first seen (`Store.armTrigger`), by factory and automation. */
  private readonly armed = new Map<string, number>();

  constructor(
    runtime: Runtime,
    log: (line: string) => void,
    onDone: () => void,
    mayStart: (key: string) => boolean = () => true,
  ) {
    this.runtime = runtime;
    this.log = log;
    this.onDone = onDone;
    this.mayStart = mayStart;
    this.polls = new PollRunner(runtime, log);
  }

  /** Polls still running. */
  get busy(): number {
    return this.running.size;
  }

  /** The polls that run, by their `pollKey`. */
  get keys(): string[] {
    return [...this.running.keys()];
  }

  /** Waits for every poll that is running. */
  async settle(): Promise<void> {
    await Promise.allSettled(this.running.values());
  }

  /**
   * Starts what is due now in the factory, or was asked for: the task of each automation without a
   * poll, and in the background the poll of each trigger that is not running.
   */
  async look(entry: RegisteredFactory, store: Store): Promise<void> {
    const now = store.now();
    const asks = store.automations.asks();
    const known = await this.automationsOf(entry, store, now, asks);
    if (!known.read) return;
    const askOf = new Map(asks.map((ask) => [ask.automation, ask]));
    for (const task of known.tasks) {
      const due = dueTime({ store }, task, now);
      if (due !== undefined)
        await this.startOwn(entry, store, task.automation, due);
    }
    for (const trigger of known.polls) {
      const ask = askOf.get(trigger.automation);
      const refused =
        ask === undefined ? undefined : askRefusal(trigger, ask.actor);
      if (ask !== undefined && refused !== undefined) {
        askOf.delete(trigger.automation);
        this.say(
          refuseRun(
            { runtime: this.runtime, entry, store },
            trigger.automation,
            { ask, poll: true },
            refused,
          ),
        );
      }
      this.pollNow(entry, store, trigger, askOf.get(trigger.automation));
      askOf.delete(trigger.automation);
    }
    // What is left is of an automation without a poll, or of one the files do not have any more.
    for (const [name, ask] of askOf)
      await this.startOwn(entry, store, name, { ask });
  }

  private say(line: string | undefined): void {
    if (line !== undefined) this.log(line);
  }

  /** Starts the task of an automation without a poll; it waits for no command, so it is awaited. */
  private async startOwn(
    entry: RegisteredFactory,
    store: Store,
    name: string,
    why: Reason,
  ): Promise<void> {
    if (!this.mayStart(pollKey(entry.id, name))) return;
    try {
      this.say(
        await startAutomation(
          { runtime: this.runtime, entry, store },
          name,
          why,
        ),
      );
    } catch (error) {
      // The time or the request stands: it is looked at again when the files are read again.
      this.notRead(entry, store.now(), error);
    }
  }

  /** Starts the poll of the trigger when it is due or asked for, and not running. */
  private pollNow(
    entry: RegisteredFactory,
    store: Store,
    trigger: PollTrigger,
    ask: AutomationAsk | undefined,
  ): void {
    const now = store.now();
    const key = pollKey(entry.id, trigger.automation);
    if (this.running.has(key)) return;
    if (ask === undefined && !this.pollDue(key, store, trigger, now)) return;
    if (!this.mayStart(key)) return;
    const run = this.polls
      .run(entry, store, { trigger, ask }, now)
      .then((ran) => {
        // Gone from the files since they were read: they are read again at the next look.
        if (!ran) this.known.delete(entry.id);
      })
      .catch((error: unknown) =>
        this.log(
          `${describePoll(entry, trigger)} stopped with an error: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
      .finally(() => {
        this.running.delete(key);
        this.onDone();
      });
    this.running.set(key, run);
  }

  /** Whether a time of the trigger's schedule has come since its last poll. */
  private pollDue(
    key: string,
    store: Store,
    trigger: PollTrigger,
    now: number,
  ): boolean {
    if (!firesItself(trigger)) return false;
    // Written once per process: the loop looks at every poll interval.
    const armed =
      this.armed.get(key) ?? store.armTrigger(trigger.automation, now);
    this.armed.set(key, armed);
    // A poll missed while no runtime ran is due once, not once per missed time.
    const base = Math.max(armed, store.lastPollAt(trigger.automation) ?? 0);
    const due = dueAfter(trigger, base);
    return due !== undefined && due <= now;
  }

  /**
   * The factory's automations, read again once a minute of the runtime's clock, and for a request
   * made since they were read: whoever asked may have just written the file.
   */
  private async automationsOf(
    entry: RegisteredFactory,
    store: Store,
    now: number,
    asks: readonly AutomationAsk[],
  ): Promise<Known> {
    const before = this.known.get(entry.id);
    if (
      before !== undefined &&
      now - before.readAt < READ_EVERY_MS &&
      asks.every(({ at }) => at < before.readAt)
    )
      return before;
    try {
      const use = await this.runtime.use(entry);
      let read: Automations;
      try {
        read = readAutomations(use.build.effective.loaded.automations);
      } finally {
        await use.done();
      }
      this.unread.delete(entry.id);
      const known = { ...read, readAt: now, read: true };
      this.known.set(entry.id, known);
      store.automations.countOnly(
        new Set(read.tasks.filter(firesItself).map((t) => t.automation)),
      );
      this.armOnly(entry, store, read.polls);
      return known;
    } catch (error) {
      return this.notRead(entry, now, error);
    }
  }

  /**
   * Forgets when a poll was first seen once it is off or gone, so that one switched on again polls
   * at its next time, and not at once for a time that passed meanwhile.
   */
  private armOnly(
    entry: RegisteredFactory,
    store: Store,
    polls: readonly PollTrigger[],
  ): void {
    const firing = new Set(polls.filter(firesItself).map((t) => t.automation));
    store.automations.armOnly(firing);
    const factory = pollKey(entry.id, "");
    for (const key of this.armed.keys())
      if (key.startsWith(factory) && !firing.has(key.slice(factory.length)))
        this.armed.delete(key);
  }

  /** Notes that the factory's files cannot be used now, and says why once. */
  private notRead(
    entry: RegisteredFactory,
    now: number,
    error: unknown,
  ): Known {
    // The loop says why a factory cannot be used; this says only that its triggers wait.
    const said = error instanceof Error ? error.message : String(error);
    if (this.unread.get(entry.id) !== said)
      this.log(`triggers of ${entry.name} not read: ${said}`);
    this.unread.set(entry.id, said);
    const known = { polls: [], tasks: [], readAt: now, read: false };
    this.known.set(entry.id, known);
    return known;
  }
}
