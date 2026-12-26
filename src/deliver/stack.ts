/**
 * The stack of a delivery (docs/delivery.md): a task started on top of another task has its pull
 * request opened against the parent's branch and put into a GitHub stack with the pull requests
 * of its parents.
 *
 * The stack is made with one command of one extension, `gh stack link` of `github/gh-stack`
 * (decision 250), and it is given the URLs of pull requests the runtime opened itself and logged
 * — never a number and never a branch name: the extension reads a bare number that matches no
 * pull request as a branch, and a branch name makes it push that branch. The runtime never runs
 * `gh stack submit`, `sync`, `push` or `rebase`.
 */
import { z } from "zod";
import type { OfsEvent } from "../exec/events.js";
import { lastingFix } from "./lasting.js";
import { repoArgs } from "./pr.js";
import { tail, withoutCredentials } from "./programs.js";
import { taskDelivery, taskOnto } from "./state.js";
import type {
  DeliverStackFailedPayload,
  DeliverStackLinkedPayload,
  DeliverStackSkippedPayload,
  TaskOnto,
} from "./stack-types.js";
import {
  stopped,
  type DeliveryTarget,
  type RunTool,
  type Step,
} from "./target.js";

/** The command that installs the extension, as every message that needs it gives it. */
export const INSTALL_GH_STACK = "gh extension install github/gh-stack";

/**
 * The only form `gh stack link` is given: the address of one pull request. Anything else the
 * extension reads as a number or as a branch name, and a branch name it pushes (decision 319).
 */
const PULL_REQUEST_URL = /^https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;

/** How `gh extension list` names the extension: its repository, whatever the command is called. */
const GH_STACK_REPO = "github/gh-stack";

/** One pull request of the chain a task's own sits on. */
export interface StackPullRequest {
  /** The task that delivered it. */
  task: string;
  /** That task's branch: the head of its pull request, and the base of the one above it. */
  branch: string;
  url: string;
  number: number;
}

/** How the delivery of a task that sits on another task goes. */
export interface StackPlan {
  /** The task this one is on top of, from its own `task.created`. */
  onto: TaskOnto;
  /**
   * The parents whose pull request the log holds and `gh` says is open, bottom to top: the
   * highest ancestor first, the direct parent last. Empty when the direct parent has none.
   */
  open: StackPullRequest[];
  /** Why there is no stack; absent when `open` holds the chain. */
  reason?: string;
}

/**
 * The branch the pull request is opened against: the parent's branch while the parent's own pull
 * request is open, else the task's own, the stage's `x-ofs.deliver.base` or the remote's default, which
 * `deliveryTarget` already chose. With a declared base `planStack` has left the chain
 * empty (decision 309).
 */
export function stackBase(
  target: DeliveryTarget,
  plan: StackPlan | undefined,
): string {
  if (plan === undefined || plan.open.length === 0) return target.base;
  return plan.onto.branch;
}

/** What `gh pr view --json number,state,url` answers. */
const PrView = z.looseObject({ state: z.string() });

/** The state in what `gh pr view --json` printed (`OPEN`, `MERGED`, `CLOSED`), or nothing. */
function readState(stdout: string): string | undefined {
  try {
    const parsed = PrView.safeParse(JSON.parse(stdout.trim() || "{}"));
    return parsed.success ? parsed.data.state.toUpperCase() : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the pull request of a parent is still open, read with `gh pr view`. */
async function pullRequestState(input: {
  gh: string;
  target: DeliveryTarget;
  number: number;
  run: RunTool;
}): Promise<Step<{ state: string }>> {
  const { gh, target, number, run } = input;
  const result = await run(
    gh,
    [
      "pr",
      "view",
      String(number),
      ...repoArgs(target),
      "--json",
      "number,state,url",
    ],
    target.dir,
  );
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.code !== 0) {
    const fix = lastingFix(result);
    return {
      problem: {
        cause: "gh-failed",
        lasts: fix !== undefined,
        // The base of the pull request depends on the answer, so a delivery that cannot read it
        // fails the attempt rather than opening the change against the default branch.
        reason: `gh pr view ${number} could not say whether the pull request of the task this one is on top of is open, and that decides which branch this pull request goes against: ${tail(output)}${fix === undefined ? "" : `; ${fix}`}`,
      },
    };
  }
  const state = readState(result.stdout);
  if (state === undefined) {
    return {
      problem: {
        cause: "gh-failed",
        reason: `gh pr view ${number} did not answer with the state of the pull request as JSON: ${tail(result.stdout)}`,
      },
    };
  }
  return { state };
}

/**
 * The chain under a task: its parents, bottom to top, as long as each one's log holds a pull
 * request and `gh` says that pull request is open. The walk stops at the first parent that has
 * none, because a stack cannot skip a link. Returns nothing for a task that is on top of none.
 *
 * The whole chain is walked, however long it is: a stack is never cut short without saying so,
 * and a parent always exists before the task on top of it, so the chain cannot be a cycle. A log
 * that names one anyway (a task on top of itself) ends the walk at the task it has already seen
 * rather than looping (decision 317).
 *
 * A stage that declares `x-ofs.deliver.base` stops the walk before it starts (decision 309): the
 * pull request goes against the task's own target branch, else that base, and is not in a stack
 * with the parent's. Nothing is asked of `gh` in that case.
 */
export async function planStack(input: {
  /** The task's own log (its `task.created` names the parent). */
  events: readonly OfsEvent[];
  /** The log of another task of this factory, by id. */
  logOf: (taskId: string) => readonly OfsEvent[];
  /** The base the stage declares, when it declares one. */
  declaredBase?: string | undefined;
  gh: string;
  target: DeliveryTarget;
  run: RunTool;
}): Promise<Step<{ plan?: StackPlan }>> {
  const onto = taskOnto(input.events);
  if (onto === undefined) return {};
  if (input.declaredBase !== undefined) {
    return {
      plan: {
        onto,
        open: [],
        reason: `the stage declares x-ofs.deliver.base, which keeps a pull request off the branch of task ${onto.task}`,
      },
    };
  }
  const open: StackPullRequest[] = [];
  const seen = new Set<string>();
  let at: TaskOnto | undefined = onto;
  let reason: string | undefined;
  while (at !== undefined && !seen.has(at.task)) {
    seen.add(at.task);
    const events = input.logOf(at.task);
    const delivered = taskDelivery(events);
    if (delivered === undefined) {
      reason = `task ${at.task} has no pull request in this factory's log: it has not been delivered yet`;
      break;
    }
    if (delivered.head !== at.branch) {
      reason = `task ${at.task} was opened again and is on the branch ${delivered.head} now`;
      break;
    }
    const state = await pullRequestState({
      gh: input.gh,
      target: input.target,
      number: delivered.number,
      run: input.run,
    });
    if (stopped(state)) return state;
    if (state.state !== "OPEN") {
      reason = `the pull request #${delivered.number} of task ${at.task} is ${state.state.toLowerCase()}, not open`;
      break;
    }
    open.push({
      task: at.task,
      branch: at.branch,
      url: delivered.url,
      number: delivered.number,
    });
    at = taskOnto(events);
  }
  open.reverse();
  const plan: StackPlan = { onto, open };
  if (open.length === 0 && reason !== undefined) plan.reason = reason;
  return { plan };
}

/**
 * Whether the `gh stack` extension is installed, from `gh extension list`: the list names the
 * extension's repository, so the check does not depend on what the command is called. It is run
 * only when a delivery needs the extension, so a factory without stacks never calls `gh
 * extension`.
 */
async function ghStackInstalled(input: {
  gh: string;
  target: DeliveryTarget;
  run: RunTool;
}): Promise<boolean> {
  const result = await input.run(
    input.gh,
    ["extension", "list"],
    input.target.dir,
  );
  return result.code === 0 && ghStackInList(result.stdout);
}

/** Whether what `gh extension list` printed names the extension. `ofs doctor` asks the same. */
export function ghStackInList(stdout: string): boolean {
  return stdout.toLowerCase().includes(GH_STACK_REPO.toLowerCase());
}

/** The stack's own URL or number, when `gh stack link` printed one. */
function stackOf(output: string): string | undefined {
  const text = withoutCredentials(output);
  const url = /https?:\/\/\S+/.exec(text)?.[0];
  if (url !== undefined) return url.replace(/[).,]+$/, "");
  return /#\d+/.exec(text)?.[0];
}

/** What the stack step of one delivery produced. */
export interface StackOutcome {
  linked?: DeliverStackLinkedPayload;
  skipped?: DeliverStackSkippedPayload;
  failed?: DeliverStackFailedPayload;
  /** The stage's attempt fails with this reason; the pull request stays open. */
  problem?: string;
  /** A new try cannot change that problem (`lasting.ts`). */
  lasts?: boolean;
}

/** The stack events and the reason of a failed link, as one outcome. */
function stackFailure(
  at: { visit: number; attempt: number },
  urls: string[],
  failed: Pick<DeliverStackFailedPayload, "cause" | "reason">,
  lasts = true,
): StackOutcome {
  const payload: DeliverStackFailedPayload = { ...at, ...failed, urls };
  return { failed: payload, problem: failed.reason, lasts };
}

/**
 * Puts the task's pull request into the stack of its parents' pull requests, after it was opened
 * or updated: `gh stack link` with the URLs, bottom to top.
 *
 * A failure never takes the pull request back and is never followed by another `gh stack`
 * command: the event says what failed, the attempt fails, and the message says the pull request
 * is open and what to do (docs/delivery.md).
 */
export async function linkStack(input: {
  plan: StackPlan | undefined;
  at: { visit: number; attempt: number };
  /** The pull request this delivery opened or updated. */
  pr: { url: string; number: number };
  /** The branch the pull request is open against. */
  base: string;
  /** Set when GitHub kept the pull request on its old branch because it is in a stack. */
  keptBase?: string | undefined;
  /** The branch this delivery asked for. */
  asked?: string | undefined;
  gh: string;
  target: DeliveryTarget;
  run: RunTool;
}): Promise<StackOutcome> {
  const { plan, at, pr } = input;
  if (plan === undefined) return {};
  const below = plan.open.at(-1);
  if (below === undefined && input.keptBase !== undefined) {
    return {
      skipped: {
        ...at,
        onto: plan.onto.task,
        base: input.keptBase,
        reason: `${plan.reason ?? `task ${plan.onto.task} has no open pull request`}, but this pull request is still in a stack on GitHub, and GitHub does not let the target branch of a pull request in a stack be changed: it stays open against ${input.keptBase} and was not moved to ${input.asked ?? "the default branch"}. Its title and description were updated. Take it out of the stack on GitHub and let the stage run again to move it`,
      },
    };
  }
  if (below === undefined) {
    return {
      skipped: {
        ...at,
        onto: plan.onto.task,
        base: input.base,
        reason: `${plan.reason ?? `task ${plan.onto.task} has no open pull request`}, so this pull request was opened against ${input.base} as an ordinary pull request and nothing was linked`,
      },
    };
  }
  const urls = [...plan.open.map((parent) => parent.url), pr.url];
  if (!urls.every((url) => PULL_REQUEST_URL.test(url))) {
    return stackFailure(at, urls, {
      cause: "stack-failed",
      reason: `the pull request ${pr.url} is open and was not put into a stack: an address the log holds for it or for a pull request below it is not the address of a pull request (https://<host>/<owner>/<name>/pull/<number>), and gh stack link is given nothing else. Link the stack by hand`,
    });
  }
  if (!(await ghStackInstalled(input))) {
    return stackFailure(at, urls, {
      cause: "stack-extension-missing",
      reason: `the pull request ${pr.url} is open and is not in a stack with ${below.url}: the gh stack extension is not installed. Install it and let the stage run again, which links the stack without opening anything again: ${INSTALL_GH_STACK}`,
    });
  }
  const result = await input.run(
    input.gh,
    ["stack", "link", ...urls],
    input.target.dir,
  );
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.code !== 0) {
    const failed = {
      cause: "stack-failed" as const,
      reason: `gh stack link could not put the pull request ${pr.url} into a stack with ${below.url}: ${tail(output)}. The pull request is open and nothing was taken back; fix what the message says (sign gh in, or turn stacks on for the repository) and let the stage run again, or link the stack by hand`,
    };
    return stackFailure(at, urls, failed, lastingFix(result) !== undefined);
  }
  const linked: DeliverStackLinkedPayload = {
    ...at,
    onto: plan.onto.task,
    urls,
    // The runtime tells a stack that exists from one it makes by its own log, not by asking
    // GitHub: every child links its own pull request when it is delivered, so a chain with more
    // than one open parent is already a stack and this command adds to it (decision 311).
    result: plan.open.length > 1 ? "added" : "created",
  };
  const stack = stackOf(output);
  if (stack !== undefined) linked.stack = stack;
  return { linked };
}
