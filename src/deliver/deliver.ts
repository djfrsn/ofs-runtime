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
import { z } from "zod";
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
import { deliveryBody, deliveryTitle } from "./body.js";
import { createPullRequest, editPullRequest, findPullRequest } from "./pr.js";
import { programPath } from "./programs.js";
import { pushTaskBranch } from "./push.js";
import { deliveryStartedWithoutEnd } from "./state.js";
import type { DeliverSpec } from "./settings.js";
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

/** The outputs a delivering stage returns (`DELIVER_OUTPUT_SCHEMA` already checked them). */
const Outputs = z.looseObject({
  title: z.string().min(1),
  summary: z.string().min(1),
});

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
  /** The outputs the stage's visit ended with: its title and summary. */
  outputs: Json;
  /** Every event of the task, for the crash rule and the workspace record. */
  events: readonly OfsEvent[];
  /** The machine's rule for the environment of a command the runtime runs. */
  commands?: CommandEnvRule | undefined;
  /** Appends `deliver.started` in its own transaction, before anything is pushed. */
  start: (payload: DeliverStartedPayload) => void;
}

/** The description of this delivery, written where only the runtime and `gh` read it. */
function writeBodyFile(ask: DeliveryAsk, summary: string): string {
  const dir = join(ask.paths.dir, "deliver", slugify(ask.taskId));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${slugify(ask.stage.name)}-${ask.visit}.md`);
  writeFileSync(path, deliveryBody({ taskId: ask.taskId, summary }));
  return path;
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
  const parsed = Outputs.safeParse(ask.outputs);
  if (!parsed.success) {
    return {
      problem: {
        cause: "bad-outputs",
        reason: `stage ${ask.stage.name} delivers, so its outputs must hold a title and a summary, and they do not`,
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
  const started: DeliverStartedPayload = {
    visit: ask.visit,
    attempt: ask.attempt,
    ...remoteOf(target),
    branch: target.branch,
    base: target.base,
  };
  if (deliveryStartedWithoutEnd(ask.events)) started.again = true;
  ask.start(started);
  const pushed = await pushTaskBranch(tools.git, target, tools.run);
  if (stopped(pushed)) return pushed;
  const pr = await pullRequest({
    gh: tools.gh,
    target,
    ask,
    title: deliveryTitle(parsed.data.title),
    bodyFile: writeBodyFile(ask, parsed.data.summary),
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
