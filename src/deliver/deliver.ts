/**
 * The delivery step the executor asks for when a leaf stage carries `x-ofs.deliver`: after the
 * stage's checks have passed and the runtime has made the stage's commit, the runtime pushes the
 * task's branch and opens the pull request, or updates the one that exists (docs/delivery.md).
 *
 * No agent runs `git push` or `gh`: the permission policy keeps denying both, and the runtime
 * does it here, with the cleaned environment of a command it runs and without ever reading,
 * printing or logging a credential.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type OfsEvent,
} from "../exec/events.js";
import { slugify, taskWorkspacePath, type FactoryPaths } from "../exec/home.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { Json, Stage } from "../model/types.js";
import { composeDescription, DeliverOutputs } from "./compose.js";
import { deliveryTitle } from "./escape.js";
import { createPullRequest, editPullRequest, findPullRequest } from "./pr.js";
import { programPath } from "./programs.js";
import { branchCommit, pushTaskBranch } from "./push.js";
import { deliveryStartedWithoutEnd, taskTicket } from "./state.js";
import type { LogEvent } from "./test-plan.js";
import type { Tracker } from "./tracker.js";
import { DELIVER_TITLE_MAX, type DeliverSpec } from "./settings.js";
import {
  deliveryTarget,
  stopped,
  toolRunner,
  type DeliverProblem,
  type DeliveryTarget,
  type RunTool,
  type Step,
} from "./target.js";
import type {
  DeliverPullRequestPayload,
  DeliverPushedPayload,
  DeliverRemote,
  DeliverStartedPayload,
} from "./types.js";

/** What the runtime sets for `git` and `gh` on top of the cleaned environment. */
const TOOL_ENV: NodeJS.ProcessEnv = {
  /** Never stop for a password prompt: a delivery runs with nobody at the terminal. */
  GIT_TERMINAL_PROMPT: "0",
  GH_PROMPT_DISABLED: "1",
  GH_NO_UPDATE_NOTIFIER: "1",
  NO_COLOR: "1",
};

export interface DeliveryOutcome {
  events: NewEvent[];
  /** Set when the delivery did not finish: the stage's attempt fails with this reason. */
  failed?: { reason: string };
}

/** What one delivery needs from the executor. */
export interface DeliveryAsk {
  paths: FactoryPaths;
  taskId: string;
  stage: Stage;
  visit: number;
  attempt: number;
  spec: DeliverSpec;
  /** The outputs the stage's visit ended with: the parts of the description an agent supplies. */
  outputs: Json;
  /** Every event of the task, for the crash rule and the workspace record. */
  events: readonly OfsEvent[];
  /**
   * The events of the step that is not stored yet (the last check, the commit, the evidence):
   * the test plan is built from what the runtime ran on the delivered commit, and that is part
   * of this very step.
   */
  pending: readonly NewEvent[];
  /** The tracker the factory names (`x-ofs.tracker`); absent when it names none. */
  tracker?: Tracker | undefined;
  /** The machine's rule for the environment of a command the runtime runs. */
  commands?: CommandEnvRule | undefined;
  /** Appends `deliver.started` in its own transaction, before anything is pushed. */
  start: (payload: DeliverStartedPayload) => void;
}

/** The description of this delivery, written where only the runtime and `gh` read it. */
function writeBodyFile(ask: DeliveryAsk, body: string): string {
  const dir = join(ask.paths.dir, "deliver", slugify(ask.taskId));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${slugify(ask.stage.name)}-${ask.visit}.md`);
  writeFileSync(path, body);
  return path;
}

/** The events the description is built from: the task's log and this step's pending events. */
function describeFrom(ask: DeliveryAsk): LogEvent[] {
  const pending = ask.pending.map((event) => {
    const stage = event.context?.stage;
    return stage === undefined
      ? { type: event.type, payload: event.payload }
      : { type: event.type, stage, payload: event.payload };
  });
  return [...ask.events, ...pending];
}

/** The whole description of this delivery, or the problem that fails the stage's attempt. */
async function describe(
  ask: DeliveryAsk,
  outputs: DeliverOutputs,
  target: DeliveryTarget,
  input: { commit: string; git: string; run: RunTool },
): Promise<Step<{ body: string }>> {
  return composeDescription({
    taskId: ask.taskId,
    stage: ask.stage.name,
    outputs,
    events: describeFrom(ask),
    ticket: taskTicket(ask.events),
    tracker: ask.tracker,
    review: ask.spec.review,
    dir: target.dir,
    repo: target.repo,
    commit: input.commit,
    git: input.git,
    run: input.run,
  });
}

/** Opens the pull request of the task's branch, or updates the one that is open. */
async function pullRequest(input: {
  gh: string;
  target: DeliveryTarget;
  ask: DeliveryAsk;
  title: string;
  bodyFile: string;
  /** The commit the branch was pushed at. */
  commit: string;
  run: RunTool;
}): Promise<Step<DeliverPullRequestPayload>> {
  const { gh, target, ask, title, bodyFile, run } = input;
  const open = await findPullRequest(gh, target, run);
  if (stopped(open)) return open;
  const { found } = open;
  const delivered =
    found === undefined
      ? await createPullRequest({
          gh,
          target,
          title,
          bodyFile,
          draft: ask.spec.draft,
          run,
        })
      : await editPullRequest({ gh, target, found, title, bodyFile, run });
  if (stopped(delivered)) return delivered;
  return {
    visit: ask.visit,
    attempt: ask.attempt,
    action: delivered.action,
    url: delivered.url,
    number: delivered.number,
    base: target.base,
    head: target.branch,
    commit: input.commit,
    // A pull request that exists keeps the draft state it has; `x-ofs.deliver.draft` says only
    // how one is opened.
    draft: found === undefined ? ask.spec.draft : found.draft,
  };
}

/** The remote of a payload, as the log names it (never a URL). */
function remoteOf(target: DeliveryTarget): DeliverRemote {
  const remote = { repository: target.repository, remote: target.remote };
  return target.host === undefined ? remote : { ...remote, host: target.host };
}

/** The push and the pull request of one delivery. */
async function deliver(
  ask: DeliveryAsk,
  tools: { git: string; gh: string; run: RunTool },
): Promise<
  Step<{ pushed: DeliverPushedPayload; pr: DeliverPullRequestPayload }>
> {
  const parsed = DeliverOutputs.safeParse(ask.outputs);
  if (!parsed.success) {
    return {
      problem: {
        cause: "bad-outputs",
        reason: `stage ${ask.stage.name} delivers, so its outputs must hold a title, a summary, an approach and a list of key functions, and they do not`,
      },
    };
  }
  const target = await deliveryTarget({
    record: workspaceRecord(ask.events),
    taskDir: taskWorkspacePath(ask.paths, ask.taskId),
    spec: ask.spec,
    git: tools.git,
    run: tools.run,
  });
  if (stopped(target)) return target;
  // The commit and the description come before the push: a key function the delivered commit
  // does not hold still fails the attempt, and nothing has reached the remote yet.
  const head = await branchCommit(tools.git, target, tools.run);
  if (stopped(head)) return head;
  const described = await describe(ask, parsed.data, target, {
    commit: head.commit,
    git: tools.git,
    run: tools.run,
  });
  if (stopped(described)) return described;
  const started: DeliverStartedPayload = {
    visit: ask.visit,
    attempt: ask.attempt,
    ...remoteOf(target),
    branch: target.branch,
    base: target.base,
  };
  if (deliveryStartedWithoutEnd(ask.events)) started.again = true;
  ask.start(started);
  const pushed = await pushTaskBranch(
    tools.git,
    target,
    tools.run,
    head.commit,
  );
  if (stopped(pushed)) return pushed;
  const pr = await pullRequest({
    gh: tools.gh,
    target,
    ask,
    title: deliveryTitle(parsed.data.title, DELIVER_TITLE_MAX),
    bodyFile: writeBodyFile(ask, described.body),
    commit: pushed.commit,
    run: tools.run,
  });
  if (stopped(pr)) return pr;
  return {
    pushed: {
      visit: ask.visit,
      attempt: ask.attempt,
      ...remoteOf(target),
      branch: target.branch,
      commit: pushed.commit,
    },
    pr,
  };
}

/** `git` and `gh` as this machine has them, or why the delivery cannot run at all. */
function findTools(
  env: NodeJS.ProcessEnv,
): Step<{ git: string; gh: string; run: RunTool }> {
  const git = programPath("git", env);
  if (git === undefined) {
    return {
      problem: {
        cause: "git-missing",
        reason:
          "git is not on the PATH of the commands the runtime runs, so the task's branch cannot be pushed; install git, or pass its folder through commands.env.pass (docs/config.md)",
      },
    };
  }
  const gh = programPath("gh", env);
  if (gh === undefined) {
    return {
      problem: {
        cause: "gh-missing",
        reason:
          "the GitHub CLI (gh) is not on the PATH of the commands the runtime runs, so no pull request can be opened; install it from cli.github.com and sign it in with: gh auth login",
      },
    };
  }
  return { git, gh, run: toolRunner(env) };
}

/** The `deliver.failed` event and the reason the stage's attempt fails with. */
function failure(
  ask: DeliveryAsk,
  problem: DeliverProblem,
  context: Partial<EventContext>,
): DeliveryOutcome {
  const reason = `stage ${ask.stage.name} could not deliver: ${problem.reason}`;
  return {
    events: [
      newEvent(
        "deliver.failed",
        {
          visit: ask.visit,
          attempt: ask.attempt,
          cause: problem.cause,
          reason,
        },
        context,
      ),
    ],
    failed: { reason },
  };
}

/**
 * Delivers the stage's work: the push and the pull request, as events of the stage's step. A
 * delivery that cannot be finished fails the stage's attempt with a reason that names the cause
 * and what to do about it.
 */
export async function stageDelivery(
  ask: DeliveryAsk,
  context: Partial<EventContext>,
): Promise<DeliveryOutcome> {
  const env = buildCommandEnv(ask.commands, TOOL_ENV);
  const found = findTools(env);
  if (stopped(found)) return failure(ask, found.problem, context);
  const result = await deliver(ask, found);
  if (stopped(result)) return failure(ask, result.problem, context);
  return {
    events: [
      newEvent("deliver.pushed", result.pushed, context),
      newEvent("deliver.pull_request", result.pr, context),
    ],
  };
}
