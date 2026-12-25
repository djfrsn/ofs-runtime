/**
 * A factory that posts each of its reviews on the pull request (docs/review.md), end to end with
 * the scripted agent, a fake `gh` and a local bare repository as the remote: what the one request
 * holds, a finding outside the diff moved into the body, an approval, a second round, a failed
 * posting that does not fail the task, and `ofs verify` clean.
 *
 * The identities a posting acts as are in `post-review-identity.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import {
  apiCalls,
  createsReview,
  ghCallsOf,
  logOf,
  POST_PR_URL,
  POSTED_REVIEW_URL,
  postReplies,
  requestOf,
  setupPostReview,
} from "../helpers/post-review.js";
import {
  cli,
  present,
  taskIdFrom,
  useTemp,
  saysOf,
} from "../runtime/helpers.js";
import { reviewResult } from "./helpers.js";

const temp = useTemp("file");

/**
 * A review that asks for changes: one finding on a line the diff holds, one on a line of the same
 * file that it does not, and one on a file the change never touched.
 */
const CHANGES = reviewResult([
  {
    file: "greet.js",
    line: 2,
    severity: "high",
    description: "the greeting drops an empty name",
  },
  {
    file: "greet.js",
    line: 99,
    severity: "medium",
    description: "a line the diff does not hold",
  },
  {
    file: "README.md",
    line: 2,
    severity: "low",
    description: "the README does not mention greet()",
  },
]);

const APPROVED = reviewResult();

describe("a review stage that posts its review", BESIDE, () => {
  it("sends one request with the commit, the event and one comment per finding in the diff", async () => {
    const s = await setupPostReview(temp, {
      name: "post-changes",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      reviews: [CHANGES, APPROVED],
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const events = logOf(s.home, "post-changes", s.factory, taskId);
    // Nothing went wrong on the way: a failed posting would say why here.
    const failures = events.filter((e) => e.type === "review.post_failed");
    expect(failures.map((e) => e.payload)).toEqual([]);

    // Exactly one `gh api` per review, and it is the create-a-review call of the pull request.
    const calls = apiCalls(s.gh.calls());
    expect(calls.map((c) => c.args.join(" "))).toHaveLength(2);
    const first = present(calls[0], "the first gh api call");
    expect(first.args.slice(0, 4)).toEqual([
      "api",
      "--method",
      "POST",
      "repos/example/demo-app/pulls/5/reviews",
    ]);
    expect(first.args[4]).toBe("--input");

    // The request: the commit the review saw, the verdict's own event, and the finding that is in
    // the diff as a comment on its line.
    const delivered = present(
      events.find((e) => e.type === "deliver.pull_request"),
      "deliver.pull_request",
    );
    const commit =
      delivered.type === "deliver.pull_request" ? delivered.payload.commit : "";
    const request = requestOf(first);
    expect(request.commit_id).toBe(commit);
    expect(request.event).toBe("REQUEST_CHANGES");
    expect(request.comments).toEqual([
      {
        path: "greet.js",
        line: 2,
        side: "RIGHT",
        body: "**high** — the greeting drops an empty name",
      },
    ]);

    // The finding on a file the diff does not hold is in the body, under a heading that says so,
    // and is never a comment.
    const body = request.body;
    expect(body).toContain("changes requested, 3 finding(s)");
    expect(body).toContain(
      "## Findings on a file or line this pull request's diff does not hold",
    );
    expect(body).toContain("the README does not mention greet()");
    expect(body).toContain("a line the diff does not hold");
    expect(body).not.toContain("the greeting drops an empty name");

    // The event: the review's id and URL, the event sent, and the two counts.
    const posted = events.filter((e) => e.type === "review.posted");
    expect(posted).toHaveLength(2);
    const firstPosted = present(posted[0], "the first review.posted");
    expect(
      firstPosted.type === "review.posted" && firstPosted.payload,
    ).toMatchObject({
      visit: 1,
      reviewId: 9001,
      url: POSTED_REVIEW_URL,
      event: "REQUEST_CHANGES",
      verdict: "changes_requested",
      comments: 1,
      inBody: 2,
      number: 5,
      commit,
    });

    // `ofs log` says it, and `ofs verify` is clean.
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).toContain(
      "review posted as review-bot on pull request #5: REQUEST_CHANGES for changes_requested, 1 comment(s) and 2 finding(s) in the body",
    );
    const verified = await cli(["verify", taskId], s.opts);
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("posts an approval as APPROVE, with no comment", async () => {
    const s = await setupPostReview(temp, {
      name: "post-approval",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      reviews: [APPROVED],
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    const calls = apiCalls(s.gh.calls());
    expect(calls).toHaveLength(1);
    const request = requestOf(present(calls[0], "the gh api call"));
    expect(request.event).toBe("APPROVE");
    expect(request.comments).toEqual([]);
    expect(request.body).toContain("approved, 0 finding(s)");
    const posted = logOf(s.home, "post-approval", s.factory, taskId).filter(
      (e) => e.type === "review.posted",
    );
    expect(posted[0]?.type === "review.posted" && posted[0].payload.event).toBe(
      "APPROVE",
    );
  });

  it("posts a second review when the task comes back for a second round", async () => {
    const s = await setupPostReview(temp, {
      name: "post-rounds",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      reviews: [CHANGES, APPROVED],
      replies: postReplies([
        { ...createsReview(9001), once: true },
        { ...createsReview(9002), once: true },
      ]),
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    const posted = logOf(s.home, "post-rounds", s.factory, taskId).filter(
      (e) => e.type === "review.posted",
    );
    expect(
      posted.map((e) =>
        e.type === "review.posted"
          ? [e.payload.visit, e.payload.reviewId, e.payload.event]
          : [],
      ),
    ).toEqual([
      [1, 9001, "REQUEST_CHANGES"],
      [2, 9002, "APPROVE"],
    ]);
    // Two reviews, two requests, and the pull request was opened once and updated once.
    const subcommands = ghCallsOf(s.gh.calls()).map((c) =>
      c.args.slice(0, 2).join(" "),
    );
    expect(subcommands.filter((c) => c.startsWith("api"))).toHaveLength(2);
    expect(subcommands.filter((c) => c === "pr create")).toHaveLength(1);
    expect(subcommands.filter((c) => c === "pr edit")).toHaveLength(1);
  });
});

describe("what a posted review leaves behind", BESIDE, () => {
  it("records a request that failed and leaves the task, the verdict and the edge alone", async () => {
    const s = await setupPostReview(temp, {
      name: "post-failed",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      reviews: [APPROVED],
      replies: postReplies([
        {
          match: ["api"],
          stderr:
            "gh: HTTP 422: Unprocessable Entity (the review was refused)\n",
          exitCode: 1,
        },
      ]),
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    // The task finished on the review's own verdict: a failed posting is a failed copy.
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const events = logOf(s.home, "post-failed", s.factory, taskId);
    expect(events.some((e) => e.type === "review.posted")).toBe(false);
    const failed = present(
      events.find((e) => e.type === "review.post_failed"),
      "review.post_failed",
    );
    expect(
      failed.type === "review.post_failed" && failed.payload,
    ).toMatchObject({ visit: 1, cause: "gh-failed", number: 5 });
    expect(
      failed.type === "review.post_failed" && failed.payload.reason,
    ).toContain("HTTP 422");
    // The verdict in the task is unchanged, and the edge it decided was taken.
    const accepted = events.filter(
      (e) => e.type === "output.accepted" && e.stage === "review",
    );
    expect(
      accepted[0]?.type === "output.accepted" && accepted[0].payload.outputs,
    ).toMatchObject({ verdict: "approved" });
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).toContain("review not posted (gh-failed)");
    const verified = await cli(["verify", taskId], s.opts);
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("marks the draft pull request ready at the step after an approving review", async () => {
    const s = await setupPostReview(temp, {
      name: "post-publish",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      publish: true,
      reviews: [APPROVED],
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const ready = ghCallsOf(s.gh.calls()).filter(
      (c) => c.args[0] === "pr" && c.args[1] === "ready",
    );
    expect(ready).toHaveLength(1);
    expect(ready[0]?.args).toContain("5");
    const delivered = logOf(s.home, "post-publish", s.factory, taskId).filter(
      (e) => e.type === "deliver.pull_request",
    );
    const last = present(delivered.at(-1), "the last deliver.pull_request");
    expect(last.type === "deliver.pull_request" && last.payload).toMatchObject({
      action: "updated",
      draft: false,
      readied: true,
      url: POST_PR_URL,
    });
  });
});

describe("a factory that declares no posting", BESIDE, () => {
  it("posts nothing and makes no call of its own", async () => {
    const s = await setupPostReview(temp, {
      name: "post-none",
      reviews: [APPROVED],
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    expect(apiCalls(s.gh.calls())).toEqual([]);
    expect(
      ghCallsOf(s.gh.calls()).map((c) => c.args.slice(0, 2).join(" ")),
    ).toEqual(["pr list", "pr create"]);
    const events = logOf(s.home, "post-none", s.factory, taskId);
    expect(
      events.filter(
        (e) => e.type === "review.posted" || e.type === "review.post_failed",
      ),
    ).toEqual([]);
  });
});
