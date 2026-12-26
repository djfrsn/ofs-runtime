/**
 * What every review is held to (docs/review.md), piece by piece: the brief, the criteria a
 * review answers, the verdict derived in code and a reviewer's verdict corrected, the repair
 * diff of a later review and its fallback, and what the earlier reviews and the pull request's
 * description say of a finding that blocked. Through the whole runtime: `judge-runtime.test.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reviewSection } from "../../src/deliver/review-section.js";
import { criterionIds, judgeReview } from "../../src/review/judge.js";
import { gitDiff, renderDiff, type TaskDiff } from "../../src/review/diff.js";
import {
  readReviewContext,
  type LooseEvent,
} from "../../src/review/evidence.js";
import { reviewPrompt } from "../../src/review/prompt.js";
import { defaultReviewRules } from "../../src/review/rules.js";
import { previousReviewHead, repairDiff } from "../../src/review/repair.js";
import { earlierReviews, standingSection } from "../../src/review/rounds.js";
import { gitIn, makeRepo, useTemp } from "../runtime/helpers.js";
import { REVIEW_BRIEF } from "./helpers.js";

const temp = useTemp();

const created = (criteria?: unknown): LooseEvent => ({
  type: "task.created",
  payload:
    criteria === undefined ? { request: "r" } : { request: "r", criteria },
});
const GIVEN = [
  { id: "AC1", text: "Given a name, then it is greeted." },
  { id: "AC2", text: "Given no name, then the world is greeted." },
];
const NO_DIFF = renderDiff(
  { available: false, reason: "test", repos: [] },
  100,
);

const finding = (blocks: string, file = "src/a.ts") => ({
  file,
  line: 3,
  severity: "medium",
  description: `about ${file}`,
  blocks,
});
const answer = (id: string, met: boolean) => ({
  id,
  met,
  evidence: "src/a.ts:3",
});

describe("the criteria a review reads", () => {
  it("criteria given with the request are the third source, with the request as context", () => {
    const context = readReviewContext([created(GIVEN)], "Add greet.");
    expect(context).toEqual({
      criteriaSource: "request-criteria",
      criteria: GIVEN,
      request: "Add greet.",
      proof: [],
      checks: [],
    });
    expect(criterionIds(context)).toEqual(["AC1", "AC2"]);
  });

  it("a task.created without criteria, or with ones that are no list, reads as the request", () => {
    for (const events of [[created()], [created("AC1")], []])
      expect(readReviewContext(events, "Add greet.")).toEqual({
        criteriaSource: "request",
        criteria: [{ text: "Add greet." }],
        proof: [],
        checks: [],
      });
    // A review answers by id, so the request itself is the criterion `request`.
    expect(criterionIds(readReviewContext([], "Add greet."))).toEqual([
      "request",
    ]);
  });
});

describe("the prompt", () => {
  const context = readReviewContext([created(GIVEN)], "Add greet.");

  it("has the brief, then the factory's prompt, the criteria with the request as context, and the result shape", () => {
    const prompt = reviewPrompt({
      title: "x",
      context,
      diff: NO_DIFF,
      instructions: "FACTORY-RULE",
      protocol: "PROTOCOL",
    });
    expect(prompt).toContain(`## Your brief\n${REVIEW_BRIEF}\n`);
    expect(prompt).not.toContain("You are an adversarial code reviewer");
    expect(prompt.indexOf("FACTORY-RULE")).toBeGreaterThan(
      prompt.indexOf(REVIEW_BRIEF),
    );
    expect(prompt).toContain(
      "## Acceptance criteria\nGiven with the task's request:\n- `AC1` Given a name, then it is greeted.\n- `AC2` Given no name, then the world is greeted.\n\nThe request itself, as context for them:\n\n> Add greet.\n",
    );
    expect(prompt).toContain(
      "`blocks` is one of `criterion`, `security`, `data-loss`, `regression`, `harm`, `false-statement` or `none` (a note).",
    );
    expect(prompt).toContain("## The change\nNo diff is available: test.\n");
    expect(prompt).not.toContain("Changed since review");
  });

  it("the brief says each rule of the mode in plain words", () => {
    for (const words of [
      "For each acceptance criterion decide: met or not met.",
      "A criterion that is not met is a blocking finding",
      "A control was weakened, or a credential is exposed.",
      "data is lost or corrupted",
      "behaviour that worked before this change no longer does",
      "It never blocks.",
      "Do not hunt for rare inputs, timing windows or hypothetical misuse outside the criteria.",
      "the thing under review is the",
      "Do not review again code that an earlier review already passed.",
      "The request's wording wins over your preference.",
      "do not split it into criteria of your own",
    ])
      expect(REVIEW_BRIEF).toContain(words);
  });

  it("a request without criteria is itself the one criterion, `request`", () => {
    const plain = readReviewContext([], "Add greet.");
    expect(
      reviewPrompt({
        title: "x",
        context: plain,
        diff: NO_DIFF,
        protocol: "P",
      }),
    ).toContain(
      "The request itself is the one criterion, `request`: the change does what the request asks.\n\n> Add greet.",
    );
  });

  it("a later review shows the repair first, then the whole change", () => {
    const whole = renderDiff(
      {
        available: true,
        repos: [
          {
            repository: null,
            base: "a".repeat(40),
            head: "c".repeat(40),
            text: "WHOLE\n",
            files: [],
          },
        ],
      },
      1000,
    );
    const ask = { title: "x", context, diff: whole, protocol: "P" };
    const prompt = reviewPrompt({
      ...ask,
      repair: {
        review: 2,
        diff: { text: "REPAIR-DIFF", truncated: false, bytes: 11 },
      },
    });
    const change = prompt.slice(prompt.indexOf("## The change"));
    expect(change).toContain("### Changed since review 2\n");
    expect(change.indexOf("REPAIR-DIFF")).toBeLessThan(
      change.indexOf("### The whole change"),
    );
    expect(change.indexOf("WHOLE")).toBeGreaterThan(
      change.indexOf("### The whole change"),
    );
    // The fallback: no repair diff, and the prompt says why.
    const fallback = reviewPrompt({
      ...ask,
      repair: { review: 2, unavailable: "the commit is gone" },
    });
    expect(fallback).toContain(
      "What changed since review 2 cannot be shown: the commit is gone. Below is the whole change",
    );
    expect(fallback).not.toContain("### Changed since review");
    expect(fallback).toContain("### The whole change");
  });
});

describe("the derived verdict", () => {
  const ids = ["AC1", "AC2"];
  const rules = defaultReviewRules();
  const judge = (outputs: unknown) =>
    judgeReview(JSON.parse(JSON.stringify(outputs)), ids, rules);
  const judged = (outputs: unknown) => {
    const result = judge(outputs);
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };

  it("approves when every criterion is met and nothing blocks; notes never block", () => {
    const value = judged({
      verdict: "approved",
      criteria: [answer("AC1", true), answer("AC2", true)],
      findings: [finding("none")],
    });
    expect(value).toMatchObject({
      verdict: "approved",
      corrected: false,
      blocking: 0,
      notes: 1,
      criteria: [
        { id: "AC1", met: true },
        { id: "AC2", met: true },
      ],
    });
    expect(value.outputs).not.toHaveProperty("verdictCorrected");
  });

  it("requests changes for a criterion not met, and for each blocking kind", () => {
    expect(
      judged({
        verdict: "changes_requested",
        criteria: [answer("AC1", true), answer("AC2", false)],
        findings: [finding("criterion")],
      }),
    ).toMatchObject({
      verdict: "changes_requested",
      corrected: false,
      blocking: 1,
    });
    for (const kind of [
      "security",
      "data-loss",
      "regression",
      "harm",
      "false-statement",
    ])
      expect(
        judged({
          verdict: "changes_requested",
          criteria: [answer("AC1", true), answer("AC2", true)],
          findings: [finding(kind), finding("none")],
        }),
      ).toMatchObject({ verdict: "changes_requested", blocking: 1, notes: 1 });
  });

  it("replaces a reviewer's verdict that disagrees and records that it did, both ways", () => {
    const lenient = judged({
      verdict: "approved",
      criteria: [answer("AC1", true), answer("AC2", true)],
      findings: [finding("regression")],
    });
    expect(lenient.corrected).toBe(true);
    expect(lenient.outputs).toMatchObject({
      verdict: "changes_requested",
      verdictCorrected: true,
      reviewerVerdict: "approved",
    });
    const strict = judged({
      verdict: "changes_requested",
      criteria: [answer("AC1", true), answer("AC2", true)],
      findings: [finding("none"), finding("none", "src/b.ts")],
      extra: "kept",
    });
    expect(strict.outputs).toMatchObject({
      verdict: "approved",
      verdictCorrected: true,
      reviewerVerdict: "changes_requested",
      extra: "kept",
    });
    expect(strict.notes).toBe(2);
  });

  it("asks again for answers that are not consistent", () => {
    const error = (outputs: unknown) => {
      const result = judge(outputs);
      return result.ok ? "accepted" : result.error;
    };
    const met = [answer("AC1", true), answer("AC2", true)];
    expect(
      error({
        verdict: "approved",
        criteria: [answer("AC1", true)],
        findings: [],
      }),
    ).toContain("`criteria` does not answer `AC2`");
    expect(
      error({
        verdict: "approved",
        criteria: [...met, answer("AC9", true)],
        findings: [],
      }),
    ).toContain("names `AC9`, which is no acceptance criterion of this task");
    expect(
      error({
        verdict: "approved",
        criteria: [...met, answer("AC1", true)],
        findings: [],
      }),
    ).toContain("lists `AC1` more than once");
    expect(
      error({
        verdict: "changes_requested",
        criteria: [answer("AC1", false), answer("AC2", true)],
        findings: [finding("none")],
      }),
    ).toContain('`AC1` not met, and no finding has `blocks: "criterion"`');
    expect(
      error({
        verdict: "changes_requested",
        criteria: met,
        findings: [finding("criterion")],
      }),
    ).toContain("every criterion is answered as met");
    expect(error({ verdict: "approved", findings: [] })).toContain(
      "not a review result",
    );
  });
});

const started = (visit: number, headCommit: string | null): LooseEvent => ({
  type: "stage.started",
  stage: "review",
  payload: { visit, kind: "leaf", mode: "child", headCommit, baseCommit: null },
});
const accepted = (visit: number, outputs: unknown): LooseEvent => ({
  type: "output.accepted",
  stage: "review",
  payload: { visit, attempt: 1, outputs },
});

describe("the repair of a later review", () => {
  const review = {
    verdict: "changes_requested",
    findings: [finding("regression")],
  };

  it("starts from the commit the latest earlier review saw; a skipped entry is no review", () => {
    const events = [
      started(1, "1".repeat(40)),
      accepted(1, review),
      { ...started(1, "9".repeat(40)), stage: "implement" },
      started(2, "2".repeat(40)),
      accepted(2, { verdict: "approved", findings: [], skipped: true }),
      started(3, "3".repeat(40)),
    ];
    expect(previousReviewHead(events, "review", 3)).toBe("1".repeat(40));
    expect(
      previousReviewHead([...events, accepted(3, review)], "review", 4),
    ).toBe("3".repeat(40));
    expect(previousReviewHead(events, "review", 1)).toBeUndefined();
    // A workspace that is not one git work tree records no commit.
    expect(
      previousReviewHead([started(1, null), accepted(1, review)], "review", 2),
    ).toBeUndefined();
  });

  it("is the diff since that commit, and falls back to the whole change when it cannot be used", async () => {
    const repo = makeRepo(
      join(temp("repo"), "app"),
      "git@github.com:example/app.git",
    );
    const base = gitIn(repo, "rev-parse", "HEAD");
    const commit = (file: string, text: string): string => {
      writeFileSync(join(repo, file), text);
      gitIn(repo, "add", "-A");
      gitIn(repo, "commit", "-q", "-m", `write ${file}`);
      return gitIn(repo, "rev-parse", "HEAD");
    };
    const first = commit("a.txt", "first\n");
    const head = commit("b.txt", "repair\n");
    const diff: TaskDiff = {
      available: true,
      repos: [
        { repository: null, base, head, ...(await gitDiff(repo, base, head)) },
      ],
    };
    const ask = {
      workspace: { cwd: repo, git: true },
      diff,
      since: first,
      review: 1,
      maxBytes: 60_000,
    };
    const repair = await repairDiff(ask);
    expect(repair.review).toBe(1);
    expect(repair.diff?.text).toContain(
      `git diff ${first.slice(0, 12)}..${head.slice(0, 12)}`,
    );
    expect(repair.diff?.text).toContain("+repair");
    expect(repair.diff?.text).not.toContain("+first");
    // The size limit of the whole change holds for the repair too.
    const cut = await repairDiff({ ...ask, since: base, maxBytes: 120 });
    expect(cut.diff?.truncated).toBe(true);
    expect(cut.diff?.text).toContain("**The diff was truncated**");

    expect((await repairDiff({ ...ask, since: head })).diff?.text).toBe(
      "Nothing was committed since review 1: the change is as that review saw it.",
    );
    const gone = await repairDiff({ ...ask, since: "f".repeat(40) });
    expect(gone.diff).toBeUndefined();
    expect(gone.unavailable).toContain(
      "(ffffffffffff) is no longer in the task's repository",
    );
    expect((await repairDiff({ ...ask, since: undefined })).unavailable).toBe(
      "the task's log holds no commit for that review",
    );
    expect(
      (await repairDiff({ ...ask, workspace: { cwd: repo, git: false } }))
        .unavailable,
    ).toContain("not one git work tree");
    expect(
      (await repairDiff({ ...ask, diff: { available: false, repos: [] } }))
        .unavailable,
    ).toBe("no diff of the task is available");
  });
});

describe("what earlier reviews and the description say of a finding that blocked", () => {
  const risk: LooseEvent = {
    type: "risk.computed",
    stage: "review",
    payload: {},
  };
  const first = accepted(1, {
    verdict: "changes_requested",
    criteria: [answer("AC1", true), answer("AC2", false)],
    findings: [finding("criterion"), finding("none", "src/n.ts")],
  });

  it("the standing says per finding whether it blocked, and which criteria were not met", () => {
    const earlier = earlierReviews([first], "review", 2);
    expect(earlier[0]?.notMet).toEqual(["AC2"]);
    const text = standingSection({ visit: 2, maxVisits: 5, earlier }).join(
      "\n",
    );
    expect(text).toContain(
      "- Review 1 (entry 1): changes_requested, 2 finding(s); not met: AC2",
    );
    expect(text).toContain(
      "`src/a.ts:3` (medium, blocked: criterion): about src/a.ts",
    );
    expect(text).toContain(
      "`src/n.ts:3` (medium, a note: did not block): about src/n.ts",
    );
  });

  it("a review recorded before findings said what they block reads and prints as before", () => {
    const old = accepted(1, {
      verdict: "changes_requested",
      findings: [
        { file: "src/a.ts", line: 3, severity: "high", description: "wrong" },
      ],
    });
    const earlier = earlierReviews([old], "review", 2);
    expect(earlier).toEqual([
      {
        visit: 1,
        verdict: "changes_requested",
        findings: [
          { file: "src/a.ts", line: 3, severity: "high", description: "wrong" },
        ],
      },
    ]);
    const text = standingSection({ visit: 2, maxVisits: 5, earlier }).join(
      "\n",
    );
    expect(text).toContain(
      "- Review 1 (entry 1): changes_requested, 1 finding(s)\n",
    );
    expect(text).toContain("  - `src/a.ts:3` (high): wrong");
  });

  it("the description lists blocking findings apart from notes, and an older review's as one list", () => {
    const section = reviewSection([risk, first], true) ?? [];
    const at = (line: string) => section.findIndex((l) => l.startsWith(line));
    expect(at("What the last review found (2):")).toBeGreaterThanOrEqual(0);
    expect(at("Blocking (1):")).toBe(at("What the last review found (2):") + 1);
    expect(section[at("Blocking (1):") + 1]).toContain("src/a.ts:3");
    expect(section[at("Notes, which did not block (1):") + 1]).toContain(
      "src/n.ts:3",
    );
    const plain = reviewSection(
      [
        risk,
        accepted(1, {
          verdict: "changes_requested",
          findings: [
            {
              file: "src/a.ts",
              line: 3,
              severity: "high",
              description: "wrong",
            },
          ],
        }),
      ],
      true,
    );
    expect(plain?.join("\n")).not.toContain("Blocking");
    expect(plain?.join("\n")).toContain(
      "What the last review found (1):\n- high, ",
    );
  });
});
