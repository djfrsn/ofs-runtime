/**
 * What the wait of `examples/review-loop-factory` decides from GitHub's answer
 * (docs/review-loop.md). The lines of `node` under test are the example's own, read from its
 * `factory.yaml` (`x-ofs.run.env.DECIDE`) and run as the command runs them: the answer on standard
 * input, the outputs file named by `OFS_OUTPUTS_FILE`, the result as an exit code.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import {
  EARLIER,
  EXAMPLE,
  pullRequestJson,
  type FakePullRequest,
} from "../helpers/review-loop.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();

const Factory = z.object({
  blueprint: z.object({
    stages: z.object({
      wait_for_review: z.object({
        "x-ofs": z.object({
          run: z.object({
            command: z.string(),
            env: z.object({ QUERY: z.string(), DECIDE: z.string() }),
            exitCodes: z.record(z.string(), z.string()),
          }),
        }),
      }),
    }),
  }),
});

const RUN = Factory.parse(
  parse(readFileSync(join(EXAMPLE, "factory.yaml"), "utf8")),
).blueprint.stages.wait_for_review["x-ofs"].run;

interface Decided {
  code: number | null;
  /** What the exit code means to the runtime, by the example's own `exitCodes`. */
  result: string | undefined;
  said: string;
  outputs: unknown;
}

/** Runs the example's decision on one answer of `gh`. */
function decide(answer: string): Decided {
  const file = join(temp("outputs"), "outputs.json");
  const ran = spawnSync(process.execPath, ["-e", RUN.env.DECIDE], {
    input: answer,
    encoding: "utf8",
    env: { ...process.env, OFS_OUTPUTS_FILE: file },
  });
  return {
    code: ran.status,
    result: RUN.exitCodes[String(ran.status)] ?? RUN.exitCodes["default"],
    said: ran.stderr,
    outputs: existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null,
  };
}

const of = (pr: FakePullRequest): Decided => decide(pullRequestJson(pr));

describe("the wait's decision: nothing to act on yet", () => {
  it("runs again while the pull request has no review decision", () => {
    for (const decision of [null, "REVIEW_REQUIRED"] as const) {
      const d = of({ decision, reviews: [{ state: "COMMENTED", body: "?" }] });
      expect([d.code, d.result, d.outputs]).toEqual([75, "retry", null]);
      expect(d.said).toContain("no review decision yet");
    }
  });

  it("runs again while the only request for changes is on an earlier commit", () => {
    // GitHub keeps CHANGES_REQUESTED after the fix is pushed, until the reviewer reviews again:
    // without this the loop would plan the same fix again from the same comments.
    const d = of({
      decision: "CHANGES_REQUESTED",
      reviews: [
        { state: "CHANGES_REQUESTED", body: "old", commit: EARLIER },
        { state: "COMMENTED", body: "looking" },
      ],
    });
    expect([d.code, d.result, d.outputs]).toEqual([75, "retry", null]);
    expect(d.said).toContain("earlier commit");
  });

  it("runs again when gh's answer is not the pull request", () => {
    const d = decide("upstream connect error");
    expect([d.code, d.result, d.outputs]).toEqual([71, "retry", null]);
  });
});

describe("the wait's decision: a review is in", () => {
  it("ends with the changes requested on the delivered commit, and what was written about it", () => {
    const d = of({
      decision: "CHANGES_REQUESTED",
      reviews: [
        { state: "CHANGES_REQUESTED", body: "fixed since", commit: EARLIER },
        {
          state: "CHANGES_REQUESTED",
          body: "Two things.",
          login: "hubot",
          comments: [
            { path: "src/a.ts", line: 12, body: "Rename this." },
            { path: "src/b.ts", line: null, body: "Outdated line." },
          ],
        },
        {
          state: "COMMENTED",
          comments: [{ path: "src/a.ts", line: 3, body: "And this?" }],
        },
        { state: "APPROVED" },
        { state: "PENDING", body: "a draft nobody submitted" },
      ],
    });
    expect([d.code, d.result]).toEqual([0, "success"]);
    expect(d.outputs).toEqual({
      state: "changes_requested",
      comments: [
        "hubot (CHANGES_REQUESTED): Two things.",
        "  src/a.ts:12: Rename this.",
        "  src/b.ts: Outdated line.",
        "octocat (COMMENTED):",
        "  src/a.ts:3: And this?",
      ].join("\n"),
    });
  });

  it("ends as approved on GitHub's decision, whichever commit the approval was made on", () => {
    const d = of({
      decision: "APPROVED",
      reviews: [{ state: "APPROVED", body: "Good.", commit: EARLIER }],
    });
    expect([d.code, d.result]).toEqual([0, "success"]);
    expect(d.outputs).toEqual({ state: "approved", comments: "" });
  });

  it("ends as approved when the approved pull request was merged already", () => {
    const d = of({
      state: "MERGED",
      decision: "APPROVED",
      reviews: [{ state: "APPROVED", body: "Ship it." }],
    });
    expect([d.code, d.result]).toEqual([0, "success"]);
    expect(d.outputs).toEqual({
      state: "approved",
      comments: "octocat (APPROVED): Ship it.",
    });
  });
});

describe("the wait's decision: the pull request is gone", () => {
  it("fails when it was merged without an approval, or closed", () => {
    const gone: FakePullRequest[] = [
      { state: "MERGED" },
      { state: "MERGED", decision: "CHANGES_REQUESTED" },
      { state: "CLOSED" },
      { state: "CLOSED", decision: "APPROVED" },
    ];
    for (const pr of gone) {
      const d = of(pr);
      expect([d.code, d.result, d.outputs], JSON.stringify(pr)).toEqual([
        70,
        "fail",
        null,
      ]);
      expect(d.said).toContain(
        `the pull request is not open any more (${String(pr.state)}`,
      );
    }
  });

  it("fails when the address is no pull request", () => {
    const d = decide(JSON.stringify({ data: { resource: null } }));
    expect([d.code, d.result]).toEqual([70, "fail"]);
    expect(d.said).toContain("not found");
  });
});

describe("the wait's command", () => {
  it("only reads, and takes the pull request's address from a variable", () => {
    expect(RUN.env.QUERY.startsWith("query(")).toBe(true);
    expect(RUN.env.QUERY).not.toContain("mutation");
    expect(RUN.command).toContain('-f url="$PR_URL"');
    expect(RUN.command).not.toContain("{{");
  });
});
