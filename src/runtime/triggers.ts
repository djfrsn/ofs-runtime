/**
 * Poll triggers in `ofs start` (docs/execution.md, "Poll triggers"). For each registered factory
 * the scheduler reads its poll triggers (`src/load/poll.ts`) and runs the command of each one
 * whose schedule is due on the runtime's clock. Each new item the command lists starts one task,
 * queued as `ofs run --detach` queues it, so the limit of tasks at once holds. A key starts a task
 * once ever for its automation: the keys are read from the event log. Every poll goes into the
 * factory's poll log (`Store.recordPoll`), which removes the records past their lifetime.
 *
 * A trigger with a claim command (`work-source.ts`) claims each new item before its task is
 * created; an item another runtime holds is skipped, with who holds it, and asked for again at
 * the next poll. Before it lists, each poll looks after the claims of this runtime's own tasks:
 * it makes the claim of a task that has not ended again, so its lease runs on, cancels a task
 * whose claim another runtime took, and tells the source once of each task's end.
 *
 * Only `ofs start` polls: `ofs run`, `ofs resume` and the MCP server never build a scheduler.
 */
import { POLL_ACTOR } from "../exec/actor.js";
import { buildCommandEnv } from "../exec/command-env.js";
import { type CommandResult, runCommand } from "../exec/commands.js";
import { listedCriteria } from "../exec/criteria.js";
import type { PollRecord } from "../exec/poll-types.js";
import type { Store } from "../exec/store.js";
import { dueAfter, type PollTrigger, pollTriggers } from "../load/poll.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { BranchCommit } from "../registry/factory-source.js";
import type { BuildUse } from "./factory-runtime.js";
import { startTask, type StartOptions } from "./api.js";
import { readerName } from "./actor.js";
import { tendClaims } from "./claim-tend.js";
import { type PollItem, pollItems } from "./poll-items.js";
import type { Runtime } from "./runtime.js";
import {
  claimAnswer,
  claimBranch,
  type ClaimedAfter,
  claimEnv,
  type ClaimRequest,
  claimsText,
  skippedOf,
  skippedText,
  sourceEnv,
} from "./work-source.js";

/** How often a factory's triggers are read again, on the runtime's clock: a cron counts minutes. */
const READ_EVERY_MS = 60_000;
/** Most characters of standard output a poll may print. */
const MAX_STDOUT_CHARS = 1_000_000;
/** Characters of a failed poll's output kept in its record. */
const OUTPUT_TAIL_CHARS = 2000;

/** The triggers of one factory, as last read. */
interface Known {
  readAt: number;
  triggers: PollTrigger[];
}

/** One poll that ran: its trigger, its record so far, and the commit of a branch factory. */
interface Polled {
  trigger: PollTrigger;
  record: PollRecord;
  at: BranchCommit | undefined;
}

/**
 * The listed items no task of the automation carries the key of, in order. A key listed twice in
 * one poll is one item: the first line wins.
 */
function freshItems(
  store: Store,
  trigger: PollTrigger,
  items: readonly PollItem[],
): PollItem[] {
  const seen = store.triggerKeys(trigger.automation);
  const fresh = new Map<string, PollItem>();
  for (const item of items)
    if (!seen.has(item.key) && !fresh.has(item.key)) fresh.set(item.key, item);
  return [...fresh.values()];
}

/** Why a poll's command failed, or undefined when it ended with 0. */
function commandFailure(
  result: CommandResult,
  timeoutMs: number,
): string | undefined {
  if (result.timedOut)
    return `the command timed out after ${timeoutMs / 1000}s`;
  if (result.exitCode === null) return "the command did not run to its end";
  if (result.exitCode !== 0)
    return `the command exited with code ${result.exitCode}`;
  if (result.stdout?.overflow === true)
    return `the command printed more than ${MAX_STDOUT_CHARS} characters`;
  return undefined;
}

/** The claim of a trigger: its command and how long a claim stands. */
interface Claiming {
  command: string;
  leaseSeconds: number;
}

/** The claim of the trigger, when it has one. */
function claimingOf(trigger: PollTrigger): Claiming | undefined {
  const { claim, leaseSeconds } = trigger;
  return claim === undefined || leaseSeconds === undefined
    ? undefined
    : { command: claim, leaseSeconds };
}

/** The request of a task an item starts: the automation's text, a blank line, the item's. */
function requestOf(trigger: PollTrigger, item: PollItem): string {
  return trigger.text === ""
    ? item.request
    : `${trigger.text}\n\n${item.request}`;
}

const describe = (entry: RegisteredFactory, trigger: PollTrigger) =>
  `poll ${entry.name}/${trigger.automation}`;

/** One line for a poll that ran. */
function pollLine(
  entry: RegisteredFactory,
  trigger: PollTrigger,
  poll: PollRecord,
): string {
  if (poll.result === "failed")
    return [
      `${describe(entry, trigger)} failed: ${poll.reason ?? ""}; nothing started, polled again at its next due time`,
      ...claimsText(poll.claims),
    ].join("; ");
  const started = poll.started.map((s) => `${s.taskId} (${s.key})`);
  const parts = [
    `${poll.items} item${poll.items === 1 ? "" : "s"}, ${poll.new} new`,
    `started ${started.length === 0 ? "none" : started.join(", ")}`,
  ];
  if (poll.held.length > 0)
    parts.push(
      `held for a later poll (over maxItems ${trigger.maxItems}): ${poll.held.join(", ")}`,
    );
  for (const r of poll.refused) parts.push(`refused ${r.key}: ${r.reason}`);
  if (poll.skipped !== undefined && poll.skipped.length > 0)
    parts.push(`skipped ${poll.skipped.map(skippedText).join(", ")}`);
  parts.push(...claimsText(poll.claims));
  return `${describe(entry, trigger)}: ${parts.join("; ")}`;
}

export class PollScheduler {
  private readonly runtime: Runtime;
  private readonly log: (line: string) => void;
  private readonly onDone: () => void;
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
  ) {
    this.runtime = runtime;
    this.log = log;
    this.onDone = onDone;
  }

  /** Polls still running. */
  get busy(): number {
    return this.running.size;
  }

  /** Waits for every poll that is running. */
  async settle(): Promise<void> {
    await Promise.allSettled(this.running.values());
  }

  /** Starts the poll of each trigger of the factory that is due now and not running. */
  async look(entry: RegisteredFactory, store: Store): Promise<void> {
    const now = store.now();
    for (const trigger of await this.triggersOf(entry, now)) {
      const key = `${entry.id}/${trigger.automation}`;
      if (this.running.has(key)) continue;
      // Written once per process: the loop looks at every poll interval.
      const armed =
        this.armed.get(key) ?? store.armTrigger(trigger.automation, now);
      this.armed.set(key, armed);
      // A poll missed while no runtime ran is due once, not once per missed time.
      const base = Math.max(armed, store.lastPollAt(trigger.automation) ?? 0);
      const due = dueAfter(trigger, base);
      if (due === undefined || due > now) continue;
      const run = this.poll(entry, store, trigger, now)
        .catch((error: unknown) =>
          this.log(
            `${describe(entry, trigger)} stopped with an error: ${error instanceof Error ? error.message : String(error)}`,
          ),
        )
        .finally(() => {
          this.running.delete(key);
          this.onDone();
        });
      this.running.set(key, run);
    }
  }

  /** The factory's poll triggers, read again once a minute of the runtime's clock. */
  private async triggersOf(
    entry: RegisteredFactory,
    now: number,
  ): Promise<PollTrigger[]> {
    const known = this.known.get(entry.id);
    if (known !== undefined && now - known.readAt < READ_EVERY_MS)
      return known.triggers;
    let triggers: PollTrigger[] = [];
    try {
      const use = await this.runtime.use(entry);
      try {
        triggers = pollTriggers(use.build.effective.loaded.automations);
      } finally {
        await use.done();
      }
      this.unread.delete(entry.id);
    } catch (error) {
      // The loop says why a factory cannot be used; this says only that its triggers wait.
      const said = error instanceof Error ? error.message : String(error);
      if (this.unread.get(entry.id) !== said)
        this.log(`triggers of ${entry.name} not read: ${said}`);
      this.unread.set(entry.id, said);
    }
    this.known.set(entry.id, { readAt: now, triggers });
    return triggers;
  }

  /**
   * Runs one poll, starts a task for each new item it may, and records the poll. The command
   * runs in the folder the factory's files are read from — the copy of the commit for a factory
   * read from a branch, never the working tree then — and that source is held until it ends.
   */
  private async poll(
    entry: RegisteredFactory,
    store: Store,
    scheduled: PollTrigger,
    at: number,
  ): Promise<void> {
    const use = await this.runtime.use(entry);
    let ran: { trigger: PollTrigger; result: CommandResult } | undefined;
    try {
      ran = await this.runOn(use, scheduled, store);
    } finally {
      await use.done();
    }
    // Gone from the files since they were read: read them again at the next look.
    if (ran === undefined) {
      this.known.delete(entry.id);
      return;
    }
    const { trigger, result } = ran;
    const record: PollRecord = {
      automation: trigger.automation,
      at: new Date(at).toISOString(),
      result: "ok",
      exitCode: result.exitCode,
      items: 0,
      new: 0,
      started: [],
      held: [],
      refused: [],
    };
    const commit =
      use.source.source === "branch" ? use.source.commit : undefined;
    const polled: Polled = {
      trigger,
      record,
      at: commit === undefined ? undefined : { commit },
    };
    // The claims this runtime holds are looked after whatever the listing says.
    const claiming = claimingOf(trigger);
    if (claiming !== undefined) {
      const claims = await tendClaims(store, {
        automation: trigger.automation,
        claimant: this.claimant(store),
        leaseSeconds: claiming.leaseSeconds,
        timeoutMs: trigger.timeoutMs,
        run: (env) => this.runClaim(entry, polled, claiming.command, env),
      });
      if (claims !== undefined) record.claims = claims;
    }
    // What the command listed is counted for every poll, also one that failed.
    const listed = pollItems(result.stdout?.text ?? "");
    const fresh = freshItems(store, trigger, listed.items);
    record.items = listed.items.length;
    record.new = fresh.length;
    const failure = commandFailure(result, trigger.timeoutMs) ?? listed.problem;
    let refusals: Map<string, string> | undefined;
    if (failure === undefined) {
      refusals = await this.start(entry, store, fresh, polled);
    } else {
      // Nothing of a failed poll starts, and none of its items is marked seen.
      record.result = "failed";
      record.reason = failure;
      record.output = result.output.slice(-OUTPUT_TAIL_CHARS);
    }
    const { keepDays, keepPolls } = this.runtime.config().triggers;
    const keep = { days: keepDays, polls: keepPolls };
    // A failed poll tried no item: the reasons already logged stay as they were.
    store.recordPoll(
      record,
      refusals === undefined ? { keep } : { keep, refusals },
    );
    this.log(pollLine(entry, trigger, record));
  }

  /** The trigger as the held build has it, and the run of its command in that build's folder. */
  private async runOn(
    use: BuildUse,
    scheduled: PollTrigger,
    store: Store,
  ): Promise<{ trigger: PollTrigger; result: CommandResult } | undefined> {
    const trigger = pollTriggers(use.build.effective.loaded.automations).find(
      (t) => t.automation === scheduled.automation,
    );
    if (trigger === undefined) return undefined;
    const result = await runCommand(trigger.run, {
      cwd: use.root,
      timeoutMs: trigger.timeoutMs,
      // A source with a claim is told who asks, so it can list what is this runtime's to take.
      env: this.commandEnv(
        trigger.claim === undefined ? {} : sourceEnv(this.claimant(store)),
      ),
      stdoutLimit: MAX_STDOUT_CHARS,
    });
    return { trigger, result };
  }

  /** The cleaned command environment, with what the runtime sets for this command. */
  private commandEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    return buildCommandEnv(
      {
        parent: this.runtime.env,
        pass: this.runtime.config().commands.env.pass,
      },
      extra,
    );
  }

  /**
   * Who this runtime claims as: the person's name as this machine's events give it, and the word
   * that tells this runtime's state from another's under the same name.
   */
  private claimant(store: Store): string {
    return `${readerName(this.runtime)}/${store.claimantId()}`;
  }

  /** Runs the claim command in the folder and on the commit the poll ran in. */
  private async runClaim(
    entry: RegisteredFactory,
    poll: Polled,
    command: string,
    env: NodeJS.ProcessEnv,
  ): Promise<CommandResult> {
    const use = await this.runtime.use(entry, undefined, poll.at);
    try {
      return await runCommand(command, {
        cwd: use.root,
        timeoutMs: poll.trigger.timeoutMs,
        env: this.commandEnv(env),
        stdoutLimit: MAX_STDOUT_CHARS,
      });
    } finally {
      await use.done();
    }
  }

  /**
   * Claims the item in its source. Returns what was asked, and whom the item was taken over
   * from, when the item is this runtime's; undefined when another holds it (noted on the
   * record); and throws when the claim could not be made.
   */
  private async claim(
    entry: RegisteredFactory,
    store: Store,
    poll: Polled,
    claiming: Claiming,
    item: PollItem,
  ): Promise<(ClaimRequest & { after?: ClaimedAfter }) | undefined> {
    const { trigger, record } = poll;
    const request: ClaimRequest = {
      claimant: this.claimant(store),
      item,
      // Refused before anything is written into the source: an item without a ticket.
      branch: claimBranch(item),
      leaseSeconds: claiming.leaseSeconds,
    };
    const answer = claimAnswer(
      await this.runClaim(entry, poll, claiming.command, claimEnv(request)),
      trigger.timeoutMs,
    );
    if (answer.claimed)
      return answer.after === undefined
        ? request
        : { ...request, after: answer.after };
    record.skipped ??= [];
    record.skipped.push(skippedOf(item.key, answer));
    return undefined;
  }

  /**
   * Starts the new items, up to `maxItems`; holds the rest and notes the refused ones. Returns
   * the items this poll refused, with the reason now in force for each. The reasons already
   * logged are read from the store for the listed keys only (`Store.pollRefusals`), never from
   * the poll records, whose old ones are removed.
   */
  private async start(
    entry: RegisteredFactory,
    store: Store,
    fresh: readonly PollItem[],
    poll: Polled,
  ): Promise<Map<string, string>> {
    const { trigger, record } = poll;
    const said = store.pollRefusals(
      trigger.automation,
      fresh.map((item) => item.key),
    );
    const still = new Map<string, string>();
    for (const item of fresh) {
      const before = said.get(item.key);
      if (record.started.length >= trigger.maxItems) {
        record.held.push(item.key);
        continue;
      }
      try {
        const claiming = claimingOf(trigger);
        const claimed =
          claiming === undefined
            ? undefined
            : await this.claim(entry, store, poll, claiming, item);
        // Another runtime holds the item: nothing starts here, and the record says who.
        if (claiming !== undefined && claimed === undefined) continue;
        const taskId = await this.startOne(entry, poll, item, claimed);
        record.started.push({ key: item.key, taskId });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        // Logged again only when the reason changes.
        if (before !== reason) record.refused.push({ key: item.key, reason });
        still.set(item.key, reason);
      }
    }
    return still;
  }

  /** Queues the task of one item, as `ofs run --detach` would; throws when it is refused. */
  private async startOne(
    entry: RegisteredFactory,
    poll: Polled,
    item: PollItem,
    claimed?: ClaimRequest & { after?: ClaimedAfter },
  ): Promise<string> {
    const { trigger } = poll;
    const options: StartOptions = {
      request: requestOf(trigger, item),
      item,
      detach: true,
      // A branch factory's tasks are created on the commit the poll ran on, not a newer one.
      chosen: { entry, at: poll.at },
      trigger: { automation: trigger.automation, key: item.key },
      actor: POLL_ACTOR,
    };
    if (claimed !== undefined) {
      // The claim is on the task's record, and its branch is the one every runtime would use.
      options.trigger = {
        automation: trigger.automation,
        key: item.key,
        claimant: claimed.claimant,
      };
      // Taken over: the record says whose claim ran out.
      if (claimed.after !== undefined) options.trigger.after = claimed.after;
      options.branch = claimed.branch;
    }
    // From the automation's own file, never from anything the item says.
    if (trigger.urgent && options.trigger !== undefined)
      options.trigger.urgent = true;
    if (trigger.stage !== undefined) options.entryStage = trigger.stage;
    if (item.ticket !== undefined) options.ticket = item.ticket;
    const criteria = listedCriteria(item.criteria);
    if (criteria !== undefined) options.criteria = criteria;
    const { task } = await startTask(this.runtime, options);
    return task.id;
  }
}
