// @module-tag protection
/**
 * The identity a posted review acts as (docs/review.md): one identity makes a comment review,
 * two identities make the verdict's own event, the token reaches the one `gh` process and nothing
 * else, and a name this machine does not declare is recorded and does not fail the task.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import {
  apiCalls,
  createsReview,
  ghCallsOf,
  logOf,
  postReplies,
  requestOf,
  setupPostReview,
  TWO_IDENTITIES,
} from "../helpers/post-review.js";
import { holding } from "../helpers/identity.js";
import { cli, present, taskIdFrom, useTemp } from "../runtime/helpers.js";
import { reviewResult } from "./helpers.js";

const temp = useTemp("file");

const CHANGES = reviewResult([
  {
    file: "greet.js",
    line: 2,
    severity: "high",
    description: "the greeting drops an empty name",
  },
]);

/** The second entry approves, so every task of this file ends after one round of rework. */
const APPROVED = reviewResult();

const ROUNDS = [CHANGES, APPROVED];

describe(
  "a posting that acts as the identity the delivery acted as",
  BESIDE,
  () => {
    it("sends a comment review whose first line says what the verdict was and why", async () => {
      const s = await setupPostReview(temp, {
        name: "post-one-identity",
        deliverAs: "pr-bot",
        post: { as: "pr-bot" },
        reviews: ROUNDS,
        identities: { "pr-bot": "the-only-token" },
      });
      const run = await cli(["run", "Add a greeting."], s.opts);
      expect(run.err).toBe("");
      const taskId = taskIdFrom(run.out);
      const request = requestOf(
        present(apiCalls(s.gh.calls())[0], "the gh api call"),
      );
      // The two names decided it, before the request: GitHub was never asked and never refused.
      expect(request.event).toBe("COMMENT");
      const body = request.body;
      expect(body.split("\n\n")[0]).toContain(
        "**The verdict of this review is changes requested.**",
      );
      expect(body).toContain(
        "posted as pr-bot and the pull request was opened as pr-bot",
      );
      // The comment on the line that is in the diff still goes up with it.
      expect(request.comments).toHaveLength(1);
      const posted = present(
        logOf(s.home, "post-one-identity", s.factory, taskId).find(
          (e) => e.type === "review.posted",
        ),
        "review.posted",
      );
      expect(posted.type === "review.posted" && posted.payload).toMatchObject({
        event: "COMMENT",
        verdict: "changes_requested",
        commentOnly: "same-identity",
        identity: "pr-bot",
      });
      const log = await cli(["log", taskId], s.opts);
      expect(log.out).toContain(
        "(a comment: the posting identity opened the pull request)",
      );
    });

    it("sends the comment form once when GitHub refuses the verdict's event anyway", async () => {
      const s = await setupPostReview(temp, {
        name: "post-refused",
        deliverAs: "pr-bot",
        post: { as: "review-bot" },
        reviews: ROUNDS,
        replies: postReplies([
          {
            match: ["api"],
            once: true,
            stderr:
              "gh: Unprocessable Entity (HTTP 422)\nCan not request changes on your own pull request\n",
            exitCode: 1,
          },
          { ...createsReview(9100), once: true },
          createsReview(9200),
        ]),
      });
      const run = await cli(["run", "Add a greeting."], s.opts);
      expect(run.err).toBe("");
      const taskId = taskIdFrom(run.out);
      // The refusal is answered once, with the comment form; the second round is its own call.
      const calls = apiCalls(s.gh.calls());
      expect(calls).toHaveLength(3);
      expect(requestOf(present(calls[0], "the first call")).event).toBe(
        "REQUEST_CHANGES",
      );
      expect(requestOf(present(calls[1], "the second call")).event).toBe(
        "COMMENT",
      );
      expect(requestOf(present(calls[2], "the third call")).event).toBe(
        "APPROVE",
      );
      const posted = present(
        logOf(s.home, "post-refused", s.factory, taskId).find(
          (e) => e.type === "review.posted",
        ),
        "review.posted",
      );
      expect(posted.type === "review.posted" && posted.payload).toMatchObject({
        reviewId: 9100,
        event: "COMMENT",
        commentOnly: "refused",
      });
      const log = await cli(["log", taskId], s.opts);
      expect(log.out).toContain(
        "(a comment: GitHub refused the verdict's own event)",
      );
    });
  },
);

describe("the token of the identity a posting acts as", BESIDE, () => {
  it("is removed from a message gh itself printed it in", async () => {
    const token = TWO_IDENTITIES["review-bot"];
    const s = await setupPostReview(temp, {
      name: "post-scrub",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      reviews: ROUNDS,
      replies: postReplies([
        {
          match: ["api"],
          stderr: `gh: HTTP 401: Bad credentials (the token ${token} was refused)\n`,
          exitCode: 1,
        },
      ]),
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    const taskId = taskIdFrom(run.out);
    const failed = present(
      logOf(s.home, "post-scrub", s.factory, taskId).find(
        (e) => e.type === "review.post_failed",
      ),
      "review.post_failed",
    );
    const reason =
      failed.type === "review.post_failed" ? failed.payload.reason : "";
    expect(reason).toContain("Bad credentials");
    expect(reason).toContain("***");
    expect(reason).not.toContain(token);
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).not.toContain(token);
    expect(run.out + run.err).not.toContain(token);
    expect(holding(s.home, token)).toEqual([]);
  });

  it("reaches the one gh process of the posting and nothing else", async () => {
    const s = await setupPostReview(temp, {
      name: "post-token",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      reviews: ROUNDS,
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    const pr = TWO_IDENTITIES["pr-bot"];
    const review = TWO_IDENTITIES["review-bot"];
    for (const call of ghCallsOf(s.gh.calls())) {
      const expected = call.args[0] === "api" ? review : pr;
      expect(call.env.GH_TOKEN, call.args.join(" ")).toBe(expected);
    }
    // The posting's token is in the one `gh api` process and in nothing the runtime wrote.
    expect(holding(s.home, review)).toEqual([]);
    const log = await cli(["log", taskId], s.opts);
    expect(log.out).not.toContain(review);
    expect(run.out + run.err).not.toContain(review);
    // The request file the one `gh` reads holds the review and no token.
    const file = present(
      apiCalls(s.gh.calls())[0]?.args.at(-1),
      "the --input file",
    );
    const text = readFileSync(file, "utf8");
    expect(text).toContain("REQUEST_CHANGES");
    expect(text).not.toContain(review);
  });

  it("records a name this machine does not declare and does not fail the task", async () => {
    const s = await setupPostReview(temp, {
      name: "post-unknown",
      deliverAs: "pr-bot",
      post: { as: "nobody" },
      reviews: ROUNDS,
      identities: { "pr-bot": "the-pull-request-token" },
    });
    const run = await cli(["run", "Add a greeting."], s.opts);
    const taskId = taskIdFrom(run.out);
    // The review's own verdict still decided the edge, so the task ran on as it always does.
    expect(run.out).toContain(`task ${taskId}`);
    expect(apiCalls(s.gh.calls())).toEqual([]);
    const failed = present(
      logOf(s.home, "post-unknown", s.factory, taskId).find(
        (e) => e.type === "review.post_failed",
      ),
      "review.post_failed",
    );
    expect(
      failed.type === "review.post_failed" && failed.payload,
    ).toMatchObject({ cause: "unknown-identity", identity: "nobody" });
    expect(
      failed.type === "review.post_failed" && failed.payload.reason,
    ).toContain("nobody");
  });

  it("is named by ofs doctor for the review stage that posts", async () => {
    const s = await setupPostReview(temp, {
      name: "post-doctor",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      reviews: ROUNDS,
    });
    const doctor = await cli(["doctor", "--offline", "--no-sessions"], s.opts);
    expect(doctor.out).toContain("identity pr-bot");
    expect(doctor.out).toContain("identity review-bot");
    expect(doctor.out).not.toContain(TWO_IDENTITIES["review-bot"]);
  });

  it("is reported by ofs validate on a machine that does not declare it", async () => {
    const s = await setupPostReview(temp, {
      name: "post-validate",
      deliverAs: "pr-bot",
      post: { as: "review-bot" },
      reviews: ROUNDS,
      identities: { "pr-bot": "the-pull-request-token" },
    });
    const validated = await cli(["validate", s.factory], s.opts);
    expect(validated.code).not.toBe(0);
    expect(validated.out + validated.err).toContain("identity/unmapped");
    expect(validated.out + validated.err).toContain("review-bot");
    expect(validated.out + validated.err).toContain("posts its review");
  });
});
