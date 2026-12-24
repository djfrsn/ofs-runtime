/**
 * The delivery step the executor asks for when a leaf stage carries `x-ofs.deliver`: after the
 * stage's checks have passed and the runtime has made the stage's commit, the runtime pushes the
 * task's branch and opens the pull request, or updates the one that exists (docs/delivery.md).
 *
 * No agent runs `git push` or `gh`: the permission policy keeps denying both, and the runtime
 * does it here, with the cleaned environment of a command it runs and without ever reading,
 * printing or logging a credential.
 *
 * The description's own body is built in `body.ts`, and the documents a stage asks to have
 * published on the pull request in `artifacts.ts`.
 */
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type OfsEvent,
} from "../exec/events.js";
import { taskWorkspacePath, type FactoryPaths } from "../exec/home.js";
import { inContext } from "../exec/intervention-noticed.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { DEFAULT_IDENTITY } from "../identity/config.js";
import type { Identities } from "../identity/tokens.js";
import type { Json, Stage } from "../model/types.js";
import { publishArtifacts, type ArtifactsOutcome } from "./artifacts.js";
import { deliverDir, describe, logEvents, writeBodyFile } from "./body.js";
import { actingIdentity, gitEnvironment, unknownIdentity } from "./identity.js";
import { DeliverOutputs } from "./compose.js";
import { deliveryTitle } from "./escape.js";
import { lookBeforePush, type BeforePush } from "./fresh.js";
import {
  createPullRequest,
  editPullRequest,
  findPullRequest,
  mergedByOthers,
} from "./pr.js";
import type { Nothing } from "./nothing.js";
import { markReady } from "./ready.js";
import {
  linkStack,
  planStack,
  stackBase,
  type StackOutcome,
  type StackPlan,
} from "./stack.js";
import { PROGRAM_TIMEOUT_MS, TOOL_ENV } from "./programs.js";
import { branchCommit } from "./push.js";
import { pushLooked } from "./pushed.js";
import { deliveryStartedWithoutEnd, taskOnto } from "./state.js";
import type { Tracker } from "./tracker.js";
import { DELIVER_TITLE_MAX, type DeliverSpec } from "./settings.js";
import {
  deliveryTarget,
  findTools,
  remoteOf,
  stopped,
  toolRunner,
  type DeliverProblem,
  type DeliveryTarget,
  type DeliveryTools,
  type RunTool,
  type Step,
} from "./target.js";
import type {
  DeliverNothingPayload,
  DeliverPullRequestPayload,
  DeliverPushedPayload,
  DeliverStartedPayload,
} from "./types.js";

export interface DeliveryOutcome {
  events: NewEvent[];
  /** Set when the delivery did not finish: the stage's attempt fails with this reason. */
  failed?: { reason: string };
  /**
   * The URL of the pull request this delivery opened or updated. The runtime adds it to the
   * delivering stage's outputs, so a later stage reads it from the log and not from `gh`
   * (docs/delivery.md).
   */
  pullRequest?: string;
  /** Set when there was nothing to deliver: no pull request, and no failure either. */
  nothing?: DeliverNothingPayload;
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
  /**
   * The identities this machine declares (`identities`, docs/config.md): where the token of the
   * name a delivering stage carries (`x-ofs.deliver.as`) comes from. Absent: every stage delivers
   * with `gh`'s own sign-in, and a stage that names an identity fails the attempt.
   */
  identities?: Identities | undefined;
  /** Appends `deliver.started` in its own transaction, before anything is pushed. */
  start: (payload: DeliverStartedPayload) => void;
  /**
   * The log of another task of this factory, by id: the pull requests of the parents of a task
   * started on top of another one are read from their own `deliver.pull_request` events.
   */
  logOf: (taskId: string) => readonly OfsEvent[];
  /** The last look of a stage that syncs, just before anything is pushed (`fresh.ts`). */
  beforePush?: BeforePush | undefined;
  /** The factory's stages that land a pull request (`landingStages`). */
  landing: ReadonlySet<string>;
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
  /** Where a pull request somebody else merged is noted (`DeliveryTools.noticed`). */
  noticed: NewEvent[];
  /** The identity the `gh` commands act as, when it is not `default` (docs/events.md). */
  identity: { identity?: string };
}): Promise<Step<DeliverPullRequestPayload & { keptBase?: string }>> {
  const { gh, target, ask, title, bodyFile, run } = input;
  const open = await findPullRequest(gh, target, run);
  if (stopped(open)) return open;
  const { found } = open;
  input.noticed.push(...mergedByOthers(open.merged, ask));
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
  // A pull request that exists keeps the draft state it has; `x-ofs.deliver.draft` says only how
  // one is opened. `x-ofs.deliver.ready` is the one thing that changes it, and only after an
  // approving review (docs/delivery.md).
  const draft = found === undefined ? ask.spec.draft : found.draft;
  const ready = await markReady({
    gh,
    target,
    number: delivered.number,
    draft,
    asked: ask.spec.ready,
    events: ask.events,
    run,
  });
  if (stopped(ready)) return ready;
  const payload: DeliverPullRequestPayload & { keptBase?: string } = {
    visit: ask.visit,
    attempt: ask.attempt,
    action: delivered.action,
    url: delivered.url,
    number: delivered.number,
    // The base the pull request has: a pull request in a stack keeps its own (decision 320).
    base: delivered.keptBase ?? target.base,
    head: target.branch,
    commit: input.commit,
    draft: draft && !ready.readied,
    ...input.identity,
  };
  if (ready.readied) payload.readied = true;
  if (delivered.keptBase !== undefined) payload.keptBase = delivered.keptBase;
  return payload;
}

/**
 * The documents of the task on the pull request it has just opened or updated, when the stage
 * turned artifacts on. It runs **before** the stack step and after the pull request: the pull
 * request the artifacts hang on exists by now, and a publish never fails the delivery, so a stack
 * that cannot be made does not keep the evidence and the spec off the pull request (350).
 */
function deliveredArtifacts(
  ask: DeliveryAsk,
  input: {
    target: DeliveryTarget;
    number: number;
    commit: string;
    gh: string;
    run: RunTool;
    identity: { identity?: string };
  },
): Promise<ArtifactsOutcome> {
  return publishArtifacts({
    spec: ask.spec.artifacts,
    taskId: ask.taskId,
    events: logEvents(ask),
    factoryDir: ask.paths.dir,
    dir: deliverDir(ask),
    at: { visit: ask.visit, attempt: ask.attempt },
    commit: input.commit,
    number: input.number,
    gh: input.gh,
    target: input.target,
    run: input.run,
    identity: input.identity,
  });
}

/** What one delivery produced: the push, the pull request, its artifacts and the stack step. */
interface Delivered {
  pushed: DeliverPushedPayload;
  pr: DeliverPullRequestPayload;
  artifacts: ArtifactsOutcome;
  stack: StackOutcome;
}

/** Where a delivery goes and as whom, known before anything is pushed. */
interface Aim {
  target: DeliveryTarget;
  plan: StackPlan | undefined;
  runGh: RunTool;
  identity: { identity?: string };
}

/** The target, the identity and the stack of a delivery, or that there is nothing to deliver. */
async function aimOf(
  ask: DeliveryAsk,
  tools: DeliveryTools,
): Promise<Step<Aim | Nothing>> {
  const found = await deliveryTarget({
    record: workspaceRecord(ask.events),
    taskDir: taskWorkspacePath(ask.paths, ask.taskId),
    spec: ask.spec,
    git: tools.git,
    run: tools.run,
  });
  if (stopped(found)) return found;
  // Asked before any token and before `gh`, except on top of another task: the forge knows that
  // base. Loaded here, because `ofs doctor` loads this file and delivers nothing.
  const { nothingToDeliver } = await import("./nothing.js");
  const stacked = taskOnto(ask.events) !== undefined;
  const none = stacked ? undefined : await nothingToDeliver(ask, found, tools);
  if (none !== undefined) return none;
  // The identity the `gh` commands of this delivery act as: its token is asked for now, when the
  // one repository the step acts on is known, and reaches nothing but the `gh` processes below
  // (docs/delivery.md). `tools.run`, which runs `git`, is never given it.
  const acting = await actingIdentity({
    as: ask.spec.as,
    identities: ask.identities,
    target: found,
  });
  if (stopped(acting)) return acting;
  const runGh = toolRunner(
    { ...tools.env, ...acting.env },
    PROGRAM_TIMEOUT_MS,
    acting.secrets,
  );
  const identity =
    acting.name === DEFAULT_IDENTITY ? {} : { identity: acting.name };
  // A task on top of another task: which branch this pull request goes against depends on
  // whether the parent's own pull request is open, so the chain is read before anything is
  // pushed (docs/delivery.md).
  const planned = await planStack({
    events: ask.events,
    logOf: ask.logOf,
    declaredBase: ask.spec.base,
    gh: tools.gh,
    target: found,
    run: runGh,
  });
  if (stopped(planned)) return planned;
  const { plan } = planned;
  const target: DeliveryTarget = {
    ...found,
    base: stackBase(found, plan),
  };
  const same = stacked ? await nothingToDeliver(ask, target, tools) : undefined;
  return same ?? { target, plan, runGh, identity };
}

/** The push, the pull request and the stack of one delivery. */
async function deliver(
  ask: DeliveryAsk,
  tools: DeliveryTools,
): Promise<Step<Delivered | Nothing>> {
  const parsed = DeliverOutputs.safeParse(ask.outputs);
  if (!parsed.success) {
    return {
      problem: {
        cause: "bad-outputs",
        reason: `stage ${ask.stage.name} delivers, so its outputs must hold a title, a summary, an approach and a list of key functions, and they do not`,
      },
    };
  }
  const aim = await aimOf(ask, tools);
  if (stopped(aim) || "nothing" in aim) return aim;
  const { target, plan, runGh, identity } = aim;
  // The commit and the description come before the push: a key function the delivered commit
  // does not hold still fails the attempt, and nothing has reached the remote yet.
  const head = await branchCommit(
    tools.git,
    target,
    tools.run,
    ask.spec.rework ? ask.pending : undefined,
  );
  if (stopped(head)) return head;
  const described = await describe(ask, parsed.data, target, {
    commit: head.commit,
    git: tools.git,
    run: tools.run,
    stackedOn: plan?.open.at(-1),
  });
  if (stopped(described)) return described;
  // The last look of a stage that syncs, on the base the commit is published against, as late as
  // it can be: after it come only the text (no git) and the push (docs/delivery.md).
  const looked = await lookBeforePush({
    beforePush: ask.beforePush,
    base: target.base,
    commit: head.commit,
  });
  if (stopped(looked)) return looked;
  const bodyFile = writeBodyFile(ask, described.render(looked.events));
  const started: DeliverStartedPayload = {
    visit: ask.visit,
    attempt: ask.attempt,
    ...remoteOf(target),
    branch: target.branch,
    base: target.base,
    ...identity,
  };
  if (deliveryStartedWithoutEnd(ask.events)) started.again = true;
  ask.start(started);
  const pushed = await pushLooked(tools, target, head, ask.events);
  if (stopped(pushed)) return pushed;
  const opened = await pullRequest({
    gh: tools.gh,
    target,
    ask,
    title: deliveryTitle(parsed.data.title, DELIVER_TITLE_MAX),
    bodyFile,
    commit: pushed.commit,
    run: runGh,
    noticed: tools.noticed,
    identity,
  });
  if (stopped(opened)) return opened;
  const { keptBase, ...pr } = opened;
  const artifacts = await deliveredArtifacts(ask, {
    target,
    number: pr.number,
    commit: pushed.commit,
    gh: tools.gh,
    run: runGh,
    identity,
  });
  // Last of all, and only for a task on top of another: the pull request exists by now, so a
  // stack that cannot be made fails the attempt without taking it back (docs/delivery.md).
  const stack = await linkStack({
    plan,
    at: { visit: ask.visit, attempt: ask.attempt },
    pr: { url: pr.url, number: pr.number },
    base: pr.base,
    keptBase,
    asked: target.base,
    gh: tools.gh,
    target,
    run: runGh,
  });
  return {
    pushed: {
      visit: ask.visit,
      attempt: ask.attempt,
      ...remoteOf(target),
      branch: target.branch,
      commit: pushed.commit,
    },
    pr,
    artifacts,
    stack,
  };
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
  // The name first, before the target is read and long before anything is pushed: a stage that
  // names an identity this machine does not declare fails the attempt here (docs/delivery.md).
  const unknown = unknownIdentity({
    as: ask.spec.as,
    identities: ask.identities,
  });
  if (unknown !== undefined) return failure(ask, unknown, context);
  // `git` runs without anything the named identity could speak through, from the first read of
  // the remote on: the push is git's own and never acts as the identity (docs/delivery.md).
  const found = findTools(
    env,
    gitEnvironment({ env, as: ask.spec.as, identities: ask.identities }),
  );
  if (stopped(found)) return failure(ask, found.problem, context);
  const result = await deliver(ask, found);
  const outcome = outcomeOf(ask, result, context);
  outcome.events.unshift(...inContext(found.noticed, context));
  return outcome;
}

/** What the step of a delivery records, by how it ended. */
function outcomeOf(
  ask: DeliveryAsk,
  result: Step<Delivered | Nothing>,
  context: Partial<EventContext>,
): DeliveryOutcome {
  if (stopped(result)) return failure(ask, result.problem, context);
  if (!("nothing" in result)) return stackedOutcome(result, context);
  const { nothing, noticed } = result;
  // No failure of the attempt: a stage asked again would find the same.
  const events = [
    ...inContext(noticed, context),
    newEvent("deliver.nothing", nothing, context),
  ];
  return { events, nothing };
}

/**
 * The events of a finished delivery: the push, the pull request and what the stack step did. A
 * stack that could not be made fails the stage's attempt **after** the pull request, so these
 * events are kept: the log says the pull request is open, and nothing takes it back.
 */
function stackedOutcome(
  result: Delivered,
  context: Partial<EventContext>,
): DeliveryOutcome {
  const events: NewEvent[] = [
    newEvent("deliver.pushed", result.pushed, context),
    newEvent("deliver.pull_request", result.pr, context),
    // One per document published, and one per document skipped or failed; neither ever fails the
    // delivery (docs/delivery.md).
    ...result.artifacts.published.map((p) =>
      newEvent("deliver.artifact_published", p, context),
    ),
    ...result.artifacts.skipped.map((p) =>
      newEvent("deliver.artifact_skipped", p, context),
    ),
  ];
  const { linked, skipped, failed, problem } = result.stack;
  if (skipped !== undefined)
    events.push(newEvent("deliver.stack_skipped", skipped, context));
  if (linked !== undefined)
    events.push(newEvent("deliver.stack_linked", linked, context));
  if (failed !== undefined)
    events.push(newEvent("deliver.stack_failed", failed, context));
  const outcome: DeliveryOutcome = { events, pullRequest: result.pr.url };
  if (problem !== undefined) outcome.failed = { reason: problem };
  return outcome;
}
