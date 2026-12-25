/**
 * One poll of a poll trigger (docs/execution.md, "Poll triggers"): the run of its command, and a
 * task for what it lists. Each new item the command lists starts one task, queued as
 * `ofs run --detach` queues it, so the limit of tasks at once holds. A trigger with a `watch` runs
 * no command: its items are what `watch-items.ts` finds in the factory's own log. One with a `landed`
 * has merged changes checked: `landed-items.ts` lists them, and each starts a QA task. A `watch` whose
 * stage is the one that proposes has an improvement proposed for each item (`propose.ts`). A key starts a task once ever
 * for its automation: the keys are read from the event log. Every poll goes into the factory's
 * poll log (`Store.recordPoll`), which removes the records past their lifetime.
 *
 * A trigger with a claim command (`work-source.ts`) claims each new item before its task is
 * created; an item another runtime holds is skipped, with who holds it, and asked for again at
 * the next poll. Before it lists, each poll looks after the claims of this runtime's own tasks:
 * it makes the claim of a task that has not ended again, so its lease runs on, cancels a task
 * whose claim another runtime took, and tells the source once of each task's end.
 */
import { POLL_ACTOR } from "../exec/actor.js";
import { buildCommandEnv } from "../exec/command-env.js";
import { type CommandResult, runCommand } from "../exec/commands.js";
import { listedCriteria } from "../exec/criteria.js";
import type { AutomationAsk } from "../exec/automation-state.js";
import type { TaskTrigger } from "../exec/event-payloads.js";
import type { PollRecord } from "../exec/poll-types.js";
import type { Store } from "../exec/store.js";
import { type PollTrigger, readAutomations } from "../load/poll.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { BranchCommit } from "../registry/factory-source.js";
import type { BuildUse } from "./factory-runtime.js";
import { startTask, type StartOptions } from "./api.js";
import { readerName } from "./actor.js";
import { tendClaims } from "./claim-tend.js";
import { proposesFor } from "./entry-stage.js";
import { openTasks, refuseTwice } from "./loop-tasks.js";
import { type PollItem, pollItems } from "./poll-items.js";
import { commandFailure, MAX_STDOUT_CHARS, pollLine } from "./poll-lines.js";
import type { Runtime } from "./runtime.js";
import {
  claimAnswer,
  claimBranch,
  type ClaimedAfter,
  claimEnv,
  type ClaimRequest,
  skippedOf,
  sourceEnv,
} from "./work-source.js";
import { askRefusal, keepOf } from "./task-starts.js";

/** Characters of a failed poll's output kept in its record. */
const OUTPUT_TAIL_CHARS = 2000;

/** A poll to run, and the request it is run for; without one its schedule was due. */
export interface Asked {
  trigger: PollTrigger;
  ask: AutomationAsk | undefined;
}

/** One poll that ran: its trigger, its record so far, and the commit of a branch factory. */
interface Polled {
  trigger: PollTrigger;
  record: PollRecord;
  at: BranchCommit | undefined;
  /** What it finds in the log is proposed for, not fixed. */
  proposes: boolean;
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

/** What a poll listed, by its command or from the log. */
interface Listing {
  /** Every valid item, also of a listing that failed. */
  items: PollItem[];
  exitCode: number | null;
  /** Why nothing of it starts. */
  failure?: string;
  /** The end of what a command that failed printed. */
  output?: string;
  /** Of a `watch` that failed: the groups the poll before it held. */
  waiting?: PollRecord["waiting"];
}

/** A trigger that was polled, as the files had it then. */
interface Ran {
  trigger: PollTrigger;
  listing: Listing;
  proposes: boolean;
}

/**
 * What a poll without a command finds in the factory's log. A log that cannot be read fails the poll, as a
 * command would, and it is tried again when the schedule next comes.
 */
async function logListing(
  runtime: Runtime,
  entry: RegisteredFactory,
  { build: { effective } }: BuildUse,
  trigger: PollTrigger,
): Promise<Listing> {
  const store = runtime.store(entry);
  const { automation, watch, landed } = trigger;
  const listing: Listing = { items: [], exitCode: null };
  const last = store.recentPolls(automation, 1).polls[0];
  try {
    if (landed !== undefined) {
      const { landedItems } = await import("./landed-items.js");
      listing.items = landedItems(store, landed, last?.waiting);
    }
    if (watch !== undefined) {
      const { watchItems } = await import("./watch-items.js");
      const watched = { effective, paths: store.paths, store };
      const answered = proposesFor(effective, trigger)
        ? (await import("./propose.js")).proposedFor(runtime, entry)
        : [];
      listing.items = watchItems(
        watched,
        automation,
        watch,
        last?.waiting,
        answered,
      );
    }
  } catch (error) {
    listing.waiting = last?.waiting;
    listing.failure = `the log could not be read: ${error instanceof Error ? error.message : String(error)}`;
  }
  return listing;
}

export class PollRunner {
  private readonly runtime: Runtime;
  private readonly log: (line: string) => void;

  constructor(runtime: Runtime, log: (line: string) => void) {
    this.runtime = runtime;
    this.log = log;
  }

  /**
   * Runs one poll, starts a task for each new item it may, and records the poll. The command
   * runs in the folder the factory's files are read from — the copy of the commit for a factory
   * read from a branch, never the working tree then — and that source is held until it ends. False
   * when the files do not have the trigger any more, or have it switched off: nothing ran.
   */
  async run(
    entry: RegisteredFactory,
    store: Store,
    { trigger: scheduled, ask }: Asked,
    at: number,
  ): Promise<boolean> {
    const use = await this.runtime.use(entry);
    let ran: Ran | undefined;
    try {
      ran = await this.runOn(entry, use, { trigger: scheduled, ask }, store);
    } finally {
      await use.done();
    }
    if (ran === undefined) return false;
    const { trigger, listing, proposes } = ran;
    const record: PollRecord = {
      automation: trigger.automation,
      at: new Date(at).toISOString(),
      result: "ok",
      exitCode: listing.exitCode,
      items: 0,
      new: 0,
      started: [],
      held: [],
      refused: [],
    };
    if (ask?.actor !== undefined) record.asked = ask.actor;
    const commit =
      use.source.source === "branch" ? use.source.commit : undefined;
    const polled: Polled = {
      trigger,
      record,
      at: commit === undefined ? undefined : { commit },
      proposes,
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
    const fresh = freshItems(store, trigger, listing.items);
    record.items = listing.items.length;
    record.new = fresh.length;
    let refusals: Map<string, string> | undefined;
    if (listing.failure === undefined) {
      refusals = await this.start(entry, store, fresh, polled);
    } else {
      // Nothing of a failed poll starts, and none of its items is marked seen.
      record.result = "failed";
      record.reason = listing.failure;
      if (listing.output !== undefined) record.output = listing.output;
    }
    if (listing.waiting !== undefined) record.waiting = listing.waiting;
    const keep = keepOf(this.runtime);
    // The request is done with once its poll is recorded: a runner that dies before polls again.
    store.transaction(() => {
      if (ask !== undefined) store.automations.takeAsk(ask);
      // A failed poll tried no item: the reasons already logged stay as they were.
      store.recordPoll(
        record,
        refusals === undefined ? { keep } : { keep, refusals },
      );
    });
    this.log(pollLine(entry, trigger, record));
    return true;
  }

  /** The trigger as the held build has it, and what it lists now. */
  private async runOn(
    entry: RegisteredFactory,
    use: BuildUse,
    { trigger: scheduled, ask }: Asked,
    store: Store,
  ): Promise<Ran | undefined> {
    const { polls } = readAutomations(use.build.effective.loaded.automations);
    const trigger = polls.find((t) => t.automation === scheduled.automation);
    if (trigger === undefined) return undefined;
    // Switched off since: it is polled only for whoever may run one that is off.
    if (ask === undefined ? !trigger.enabled : askRefusal(trigger, ask.actor))
      return undefined;
    const { run } = trigger;
    const listing =
      run === undefined
        ? await logListing(this.runtime, entry, use, trigger)
        : await this.commandListing(use, store, trigger, run);
    return {
      trigger,
      listing,
      proposes: proposesFor(use.build.effective, trigger),
    };
  }

  /** Runs the command in the build's folder and reads the items it prints. */
  private async commandListing(
    use: BuildUse,
    store: Store,
    trigger: PollTrigger,
    run: string,
  ): Promise<Listing> {
    const result = await runCommand(run, {
      cwd: use.root,
      timeoutMs: trigger.timeoutMs,
      // A source with a claim is told who asks, so it can list what is this runtime's to take.
      env: this.commandEnv(
        trigger.claim === undefined ? {} : sourceEnv(this.claimant(store)),
      ),
      stdoutLimit: MAX_STDOUT_CHARS,
    });
    const { items, problem } = pollItems(result.stdout?.text ?? "");
    const failure = commandFailure(result, trigger.timeoutMs) ?? problem;
    const listing: Listing = { items, exitCode: result.exitCode };
    if (failure !== undefined) {
      listing.failure = failure;
      listing.output = result.output.slice(-OUTPUT_TAIL_CHARS);
    }
    return listing;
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
    const use = await this.runtime.use(entry, poll.at);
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
   * Starts the new items, up to `maxItems` and `maxOpen`; holds the rest and notes the refused ones. Returns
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
    const { maxOpen = Number.POSITIVE_INFINITY } = trigger;
    // Counted here and again as each task is created; most triggers have no such limit.
    const open =
      trigger.maxOpen === undefined ? 0 : openTasks(store, trigger.automation);
    const most = Math.min(trigger.maxItems, maxOpen - open);
    for (const item of fresh) {
      const before = said.get(item.key);
      if (record.started.length >= most) {
        record.held.push(item.key);
        if (item.counted !== undefined) {
          record.waiting ??= {};
          record.waiting[item.counted.group] = item.counted.since;
        }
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
        const taskId = await this.startOne(entry, store, poll, item, claimed);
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

  /** Queues the check of a merged change, as `ofs qa check` would; throws when it is refused. */
  private async startCheck(
    store: Store,
    { trigger, at }: Polled,
    { key }: PollItem,
  ): Promise<string> {
    const { startCheck } = await import("./qa-check.js");
    const started: TaskTrigger = { automation: trigger.automation, key };
    if (trigger.loop !== undefined) started.loop = trigger.loop;
    if (trigger.urgent) started.urgent = true;
    const { task } = await startCheck(this.runtime, key, {
      who: { by: "runtime", channel: "poll", actor: POLL_ACTOR },
      at,
      trigger: started,
      onCreated: (taskId) =>
        refuseTwice(store, trigger, { taskId, evidence: undefined }),
    });
    return task.id;
  }

  /** Queues the task of one item, as `ofs run --detach` would; throws when it is refused. */
  private async startOne(
    entry: RegisteredFactory,
    store: Store,
    poll: Polled,
    item: PollItem,
    claimed?: ClaimRequest & { after?: ClaimedAfter },
  ): Promise<string> {
    const { trigger } = poll;
    if (trigger.landed !== undefined) return this.startCheck(store, poll, item);
    if (poll.proposes) {
      const { proposeItem } = await import("./propose.js");
      return proposeItem(this.runtime, entry, poll, item);
    }
    const options: StartOptions = {
      request: requestOf(trigger, item),
      item,
      detach: true,
      // A branch factory's tasks are created on the commit the poll ran on, not a newer one.
      chosen: { entry, at: poll.at },
      trigger: { automation: trigger.automation, key: item.key },
      actor: POLL_ACTOR,
      onCreated: (taskId) =>
        refuseTwice(store, trigger, { taskId, evidence: item.evidence }),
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
    if (trigger.loop !== undefined && options.trigger !== undefined)
      options.trigger.loop = trigger.loop;
    if (item.evidence !== undefined && options.trigger !== undefined)
      options.trigger.evidence = item.evidence;
    if (trigger.stage !== undefined) options.entryStage = trigger.stage;
    if (item.ticket !== undefined) options.ticket = item.ticket;
    const criteria = listedCriteria(item.criteria);
    if (criteria !== undefined) options.criteria = criteria;
    const { task } = await startTask(this.runtime, options);
    return task.id;
  }
}
