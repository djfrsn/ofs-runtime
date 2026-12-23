/**
 * The claim of `examples/claim-factory` as a lease: it is renewed by an edit, runs out by the
 * tracker's own times, is taken over once, and is removed or marked done at its task's end.
 */
import { describe, expect, it } from "vitest";
import {
  claim,
  type ClaimAnswer,
  claimsIn,
  end,
} from "../../examples/claim-factory/source/github.mjs";
import { apiOf, Issue, orders, Turns } from "./claim-factory-fake.js";

const alex = { number: 7, claimant: "alex/r-alex", branch: "ofs/I-7" };
const sam = { number: 7, claimant: "sam/r-sam", branch: "ofs/I-7" };
const free = new Turns([]);

/** Alex holds the issue with a lease of ten minutes. */
async function held(): Promise<Issue> {
  const issue = new Issue();
  await claim(apiOf(issue, "alex", free), { ...alex, leaseSeconds: 600 });
  return issue;
}

describe("a claim on an issue is a lease", () => {
  it("stands while it has not run out: another claimant writes nothing", async () => {
    const issue = await held();
    issue.pass(500);
    expect(
      await claim(apiOf(issue, "sam", free), { ...sam, now: issue.now }),
    ).toEqual({
      claimed: false,
      by: "alex (alex/r-alex)",
      since: "2026-03-04T10:00:01Z",
    });
    expect(issue.comments).toHaveLength(1);
  });

  it("is taken over once it ran out, and the new claim says from whom", async () => {
    const issue = await held();
    issue.pass(700);
    const took = {
      claimed: true,
      after: { by: "alex (alex/r-alex)", expired: "2026-03-04T10:10:01Z" },
    };
    expect(
      await claim(apiOf(issue, "sam", free), { ...sam, now: issue.now }),
    ).toEqual(took);
    // Asked again before its task exists, it gives the same answer.
    expect(
      await claim(apiOf(issue, "sam", free), { ...sam, now: issue.now }),
    ).toEqual(took);
    expect(claimsIn(issue.comments).map((c) => c.claimant)).toEqual([
      "sam/r-sam",
    ]);
    // The holder that was gone comes back: it is told it lost the issue, its edit does not
    // bring its claim back, and its comment is taken away.
    expect(
      await claim(apiOf(issue, "alex", free), { ...alex, now: issue.now }),
    ).toMatchObject({ claimed: false, by: "sam (sam/r-sam)" });
    expect(issue.comments.map((c) => c.login)).toEqual(["sam"]);
  });

  it("is not taken over by a machine whose clock runs ahead: the tracker's times decide", async () => {
    const issue = await held();
    issue.pass(300);
    // Sam's machine believes an hour has passed. Its claim is written, found not to count, and
    // taken back.
    expect(
      await claim(apiOf(issue, "sam", free), {
        ...sam,
        now: issue.now + 3_600_000,
      }),
    ).toMatchObject({ claimed: false, by: "alex (alex/r-alex)" });
    expect(issue.comments.map((c) => c.login)).toEqual(["alex"]);
  });

  it("gives the issue to one of the two when a renewal and a take-over meet", async () => {
    // Each makes three calls: read, write (alex edits, sam claims after alex), read.
    for (const order of orders()) {
      const issue = await held();
      issue.pass(700);
      const turns = new Turns(order);
      const answers: Record<string, ClaimAnswer> = {};
      await Promise.all(
        [
          ["alex", alex],
          ["sam", sam],
        ].map(async ([login, ask]) => {
          const who = String(login);
          try {
            answers[who] = await claim(apiOf(issue, who, turns), {
              ...(ask === alex ? alex : sam),
              now: issue.now,
            });
          } finally {
            turns.end(who);
          }
        }),
      );
      const holders = Object.values(answers).filter((a) => a.claimed);
      expect(holders, order.join(" ")).toHaveLength(1);
    }
  });
});

describe("the end of a task, on its issue", () => {
  it("is removed when its task was cancelled, and the issue is anybody's at once", async () => {
    const issue = await held();
    await end(apiOf(issue, "alex", free), {
      ...alex,
      status: "cancelled",
      reason: "not wanted",
      pullRequest: "",
    });
    expect(issue.comments).toEqual([]);
    expect(
      await claim(apiOf(issue, "sam", free), { ...sam, now: issue.now }),
    ).toEqual({ claimed: true });
  });

  it("is marked done with the pull request when its task completed, and never runs out", async () => {
    const issue = await held();
    await end(apiOf(issue, "alex", free), {
      ...alex,
      status: "completed",
      reason: "",
      pullRequest: "https://example.test/pull/9",
    });
    expect(issue.comments).toHaveLength(1);
    expect(issue.comments[0]?.body).toContain(
      "Finished by the runtime of alex/r-alex: https://example.test/pull/9.",
    );
    issue.pass(90 * 86_400);
    expect(
      await claim(apiOf(issue, "sam", free), { ...sam, now: issue.now }),
    ).toMatchObject({ claimed: false, by: "alex (alex/r-alex)" });
    expect(issue.comments).toHaveLength(1);
  });

  it("stays taken over once the new holder's task completed", async () => {
    const issue = await held();
    issue.pass(700);
    await claim(apiOf(issue, "sam", free), { ...sam, now: issue.now });
    await end(apiOf(issue, "sam", free), {
      ...sam,
      status: "completed",
      reason: "",
      pullRequest: "https://example.test/pull/9",
    });
    issue.pass(700);
    const before = issue.comments.length;
    expect(
      await claim(apiOf(issue, "kim", free), {
        number: 7,
        claimant: "kim/r-kim",
        branch: "ofs/I-7",
        now: issue.now,
      }),
    ).toMatchObject({ claimed: false, by: "sam (sam/r-sam)" });
    expect(issue.comments).toHaveLength(before);
    // The holder that was gone is told it lost the issue, also now.
    expect(
      await claim(apiOf(issue, "alex", free), { ...alex, now: issue.now }),
    ).toMatchObject({ claimed: false, by: "sam (sam/r-sam)" });
    expect(issue.comments.map((c) => c.login)).toEqual(["sam"]);
  });

  it("stands for one more lease when its task failed, and is then anybody's", async () => {
    const issue = await held();
    issue.pass(500);
    await end(apiOf(issue, "alex", free), {
      ...alex,
      status: "failed",
      reason: "the check failed\nthree times",
      pullRequest: "",
    });
    expect(issue.comments[0]?.body).toContain("failed: the check failed.");
    issue.pass(500);
    expect(
      await claim(apiOf(issue, "sam", free), { ...sam, now: issue.now }),
    ).toMatchObject({ claimed: false });
    issue.pass(200);
    expect(
      await claim(apiOf(issue, "sam", free), { ...sam, now: issue.now }),
    ).toMatchObject({ claimed: true, after: { by: "alex (alex/r-alex)" } });
  });
});
