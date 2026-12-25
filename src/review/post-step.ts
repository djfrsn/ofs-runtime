/**
 * The posting step the executor asks for when a review stage carries `x-ofs.postReview`: after the
 * stage's outputs were accepted, the runtime posts that review on the task's pull request as a
 * GitHub review (docs/review.md). No model runs in it, and it makes exactly one `gh` call.
 *
 * A failed posting does not fail the task, does not change the verdict and does not change the
 * edge: the review in the task is the truth and the posting is a copy (decision 358).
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
import { logTextOf, withoutLogText } from "../exec/log-evidence.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { ownChangeBase } from "../exec/task-base.js";
import { publishedTarget } from "../deliver/state.js";
import { DEFAULT_IDENTITY } from "../identity/config.js";
import type { Identities } from "../identity/tokens.js";
import { PROGRAM_TIMEOUT_MS, programPath } from "../deliver/programs.js";
import { toolRunner } from "../deliver/target.js";
import type { Json, Stage } from "../model/types.js";
import { gitDiff } from "./diff.js";
import { diffLines } from "./post-diff.js";
import { postIdentity } from "./post-identity.js";
import { reviewRequest, type CommentOnly } from "./post-request.js";
import {
  deliveredPullRequest,
  postedReview,
  sendReview,
  type DeliveredPullRequest,
  type PostProblem,
  type PostStep,
  type SentReview,
} from "./post-send.js";
import type { PostReviewSpec } from "./post-settings.js";
import type {
  ReviewPostedPayload,
  ReviewPostFailedPayload,
} from "./post-types.js";

/** What the runtime sets for the one `gh` of a posting, on top of the cleaned environment. */
const GH_ENV: NodeJS.ProcessEnv = {
  GH_PROMPT_DISABLED: "1",
  GH_NO_UPDATE_NOTIFIER: "1",
  NO_COLOR: "1",
};

/** What one posting needs from the executor. */
export interface PostReviewAsk {
  paths: FactoryPaths;
  taskId: string;
  /** The review stage whose result is posted. */
  stage: Stage;
  visit: number;
  spec: PostReviewSpec;
  /** The result the stage's visit ended with: the verdict and the findings. */
  outputs: Json;
  /** Every event of the task: the pull request, the commit and the base come from the log. */
  events: readonly OfsEvent[];
  /** The machine's rule for the environment of a command the runtime runs. */
  commands?: CommandEnvRule | undefined;
  /** The identities this machine declares (`identities`, docs/config.md). */
  identities?: Identities | undefined;
}

/** The result of one posting: the events it wrote. It never fails the task. */
export interface PostReviewOutcome {
  events: NewEvent[];
}

/** The request of this posting, written where only the runtime and `gh` read it. */
function writeRequestFile(
  ask: PostReviewAsk,
  body: string,
  suffix = "",
): string {
  const dir = join(ask.paths.dir, "review", slugify(ask.taskId));
  mkdirSync(dir, { recursive: true });
  const name = `${slugify(ask.stage.name)}-${ask.visit}${suffix}.json`;
  writeFileSync(join(dir, name), body);
  return join(dir, name);
}

/** The one worktree of the task, from its log: where the diff is read and `gh` runs. */
function worktreeOf(
  ask: PostReviewAsk,
): PostStep<{ dir: string; base: string; repository: string }> {
  const record = workspaceRecord(ask.events);
  const repos = record?.repos ?? [];
  const [only] = repos;
  if (only === undefined || repos.length !== 1) {
    return {
      problem: {
        cause: "no-worktree",
        reason: `posting a review needs exactly one git worktree of the task, and its log holds ${repos.length}`,
      },
    };
  }
  return {
    dir: join(taskWorkspacePath(ask.paths, ask.taskId), only.dir),
    base: only.baseCommit,
    repository: only.repository,
  };
}

/**
 * The lines a comment may be put on: the diff of the delivered base and head, read by the runtime
 * in the task's worktree. The base is the commit the task's branch was cut from, which the log
 * records (`workspace.prepared`), and the head is the commit the delivery pushed — the commit the
 * review saw (decision 356).
 */
async function linesOf(
  dir: string,
  base: string,
  head: string,
): Promise<PostStep<{ patch: string }>> {
  try {
    const { text } = await gitDiff(dir, base, head);
    return { patch: text };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return {
      problem: {
        cause: /not installed|not on PATH/.test(why)
          ? "git-missing"
          : "diff-failed",
        reason: `the diff of the delivered commit could not be read, so which lines the pull request holds is not known (${why})`,
      },
    };
  }
}

/** Whether the posting acts as the identity the delivery opened the pull request as. */
function sameIdentity(
  posting: string,
  pr: DeliveredPullRequest,
): CommentOnly | undefined {
  return posting === (pr.identity ?? DEFAULT_IDENTITY)
    ? "same-identity"
    : undefined;
}

/** The posting, from the log to the one `gh` call, or the problem that stopped it. */
async function post(
  ask: PostReviewAsk,
  review: Parameters<typeof reviewRequest>[0]["review"],
): Promise<PostStep<SentReview>> {
  const pr = deliveredPullRequest(ask.events);
  if (pr === undefined) {
    return {
      problem: {
        cause: "no-pull-request",
        reason: `the task's log holds no pull request, so there is nothing for the review of stage ${ask.stage.name} to go on; a factory that posts its reviews delivers a draft pull request before the review (docs/review.md)`,
      },
    };
  }
  const tree = worktreeOf(ask);
  if ("problem" in tree) return tree;
  // The pull request's diff starts where the forge's does: after a target sync, at the merge base
  // of the target the published commit was synced with and that commit (decision 409).
  const synced = publishedTarget(ask.events);
  const base = await ownChangeBase(tree.dir, tree.base, synced, pr.commit);
  const diff = await linesOf(tree.dir, base, pr.commit);
  if ("problem" in diff) return diff;
  const env = buildCommandEnv(ask.commands, GH_ENV);
  const gh = programPath("gh", env);
  if (gh === undefined) {
    return {
      problem: {
        cause: "gh-missing",
        reason:
          "the GitHub CLI (gh) is not on the PATH of the commands the runtime runs, so the review cannot be posted; install it from cli.github.com and sign it in with: gh auth login",
      },
    };
  }
  const acting = await postIdentity({
    as: ask.spec.as,
    identities: ask.identities,
    repository: tree.repository,
    host: pr.host,
  });
  if ("problem" in acting) return acting;
  const commentOnly = sameIdentity(acting.name, pr);
  const built = reviewRequest({
    review,
    commit: pr.commit,
    lines: diffLines(diff.patch),
    commentOnly,
    identities: {
      posting: acting.name,
      delivery: pr.identity ?? DEFAULT_IDENTITY,
    },
    taskId: ask.taskId,
    stage: ask.stage.name,
    visit: ask.visit,
  });
  return sendReview({
    gh,
    dir: tree.dir,
    repository: tree.repository,
    host: pr.host,
    pr,
    built,
    commentOnly,
    identity: acting,
    write: (text, suffix) => writeRequestFile(ask, text, suffix),
    run: toolRunner(
      { ...env, ...acting.env },
      PROGRAM_TIMEOUT_MS,
      acting.secrets,
    ),
  });
}

/**
 * The name the posting acts as, when it is not the machine's own sign-in: the reserved `default`
 * is not a name an event carries, and neither is a stage that names none.
 */
function namedIdentity(spec: PostReviewSpec): string | undefined {
  return spec.as === DEFAULT_IDENTITY ? undefined : spec.as;
}

/** The `review.post_failed` event: the reason, with every credential already removed. */
function failure(
  ask: PostReviewAsk,
  problem: PostProblem,
  context: Partial<EventContext>,
): PostReviewOutcome {
  const payload: ReviewPostFailedPayload = {
    visit: ask.visit,
    cause: problem.cause,
    reason: problem.reason,
  };
  if (problem.number !== undefined) payload.number = problem.number;
  const identity = namedIdentity(ask.spec);
  if (identity !== undefined) payload.identity = identity;
  return { events: [newEvent("review.post_failed", payload, context)] };
}

/**
 * The review as it may leave this machine: what a reviewer quotes of another task's log, which the
 * request of a task a loop started holds, is replaced (docs/improve.md, "Loops that start tasks").
 */
function publicReview({ outputs, events }: PostReviewAsk) {
  const review = postedReview(outputs);
  const log = logTextOf(events);
  if (review === undefined || log === undefined) return review;
  return {
    ...review,
    findings: review.findings.map((finding) => ({
      ...finding,
      description: withoutLogText(log, finding.description),
    })),
  };
}

/**
 * Posts the review the stage's outputs hold on the task's pull request. A stage that declares no
 * posting is never asked. Everything that goes wrong is recorded and nothing fails the task.
 */
export async function postStageReview(
  ask: PostReviewAsk,
  context: Partial<EventContext>,
): Promise<PostReviewOutcome> {
  const review = publicReview(ask);
  if (review === undefined) {
    return failure(
      ask,
      {
        cause: "bad-answer",
        reason: `the outputs of review stage ${ask.stage.name} do not hold a verdict and findings, so there is no review to post`,
      },
      context,
    );
  }
  const sent = await post(ask, review);
  if ("problem" in sent) return failure(ask, sent.problem, context);
  const payload: ReviewPostedPayload = {
    visit: ask.visit,
    ...sent.posted,
    verdict: review.verdict,
  };
  const identity = namedIdentity(ask.spec);
  if (identity !== undefined) payload.identity = identity;
  return { events: [newEvent("review.posted", payload, context)] };
}
