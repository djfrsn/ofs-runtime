// @module-tag protection
/**
 * A review through the whole runtime (registry, git worktree, executor, CLI) with the fake
 * agent: a reviewer's verdict that disagrees with its own answers is corrected and the task goes
 * on with the derived one, a later review is shown the repair before the whole change, an
 * inconsistent result is asked again, and `ofs verify` is clean on such a task.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import {
  cli,
  fakeDrivers,
  taskIdFrom,
  useTemp,
  saysOf,
} from "../runtime/helpers.js";
import { logOf, registered, reviewResult, reviewRules } from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();

const IDS = ["AC1", "AC2"];
const CRITERIA =
  "1. Given a name, greet returns `Hello, <name>!`.\n2. Given no name, greet returns `Hello, world!`.\n";
const MISSING = {
  file: "src/greet.js",
  line: 1,
  severity: "medium",
  description: "no name gives `Hello, undefined!`",
};

/** The foreman follows the verdict the review stage ended with, as its context shows it. */
const followVerdict: FakeRule = {
  kind: "edge",
  stage: "review",
  reply: (turn: TurnRequest) =>
    reply.edge(turn.prompt.includes('"verdict": "changes_requested"') ? 1 : 2),
};

/** The second visit of `implement` repairs the file the first one wrote. */
const repair: FakeRule = {
  kind: "stage",
  stage: "implement",
  visit: 2,
  reply: reply.done(
    { summary: "repaired" },
    {
      files: {
        "src/greet.js":
          "export const greet = (name = 'world') => `Hello, ${name}!`;\n",
      },
    },
  ),
};

function review(visit: number, outputs: unknown): FakeRule {
  return {
    kind: "stage",
    stage: "review",
    visit,
    reply: {
      result: { status: "done", outputs: JSON.parse(JSON.stringify(outputs)) },
    },
  };
}

async function started(extra: FakeRule[]) {
  const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
  const file = join(temp("criteria"), "criteria.txt");
  writeFileSync(file, CRITERIA);
  const drivers = fakeDrivers(
    reviewRules({ extra: [...extra, followVerdict] }),
  );
  const run = await cli(
    ["run", "Add greet to src/greet.js.", "--criteria", file],
    {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    },
  );
  const reviews = () =>
    drivers
      .calls()
      .filter((c) => c.kind === "stage" && c.meta.stage === "review");
  return { home, run, reviews };
}

describe("a review of a task with acceptance criteria", () => {
  it("corrects an approving verdict over a criterion not met, sends the change back and shows the next review the repair", async () => {
    const lenient = { ...reviewResult([MISSING], IDS), verdict: "approved" };
    const { home, run, reviews } = await started([
      review(1, lenient),
      repair,
      review(2, reviewResult([], IDS)),
    ]);
    expect(run.code, run.err).toBe(0);
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));

    // The task went on with the derived verdict, and the log says the reviewer's was another.
    const accepted = (await logOf(home, taskId)).filter(
      (e) => e.type === "output.accepted" && e.stage === "review",
    );
    expect(accepted[0]?.payload["outputs"]).toMatchObject({
      verdict: "changes_requested",
      verdictCorrected: true,
      reviewerVerdict: "approved",
      criteria: [
        { id: "AC1", met: false },
        { id: "AC2", met: true },
      ],
    });
    expect(accepted[1]?.payload["outputs"]).toEqual(reviewResult([], IDS));

    const [first, second, ...more] = reviews();
    expect(more).toEqual([]);
    // The first review: the whole change, and no repair section.
    expect(first?.prompt).not.toContain("Changed since review");
    expect(first?.prompt).toContain("No earlier review of this change");
    // The second: where it stands, then the repair, then the whole change.
    const prompt = second?.prompt ?? "";
    expect(prompt).toContain(
      "- Review 1 (entry 1): changes_requested, 1 finding(s); not met: AC1",
    );
    expect(prompt).toContain(
      "`src/greet.js:1` (medium, blocked: criterion): no name gives `Hello, undefined!`",
    );
    const change = prompt.slice(
      prompt.indexOf("## The change"),
      prompt.indexOf("## Evidence collected by the runtime"),
    );
    const [repairPart = "", wholePart = ""] = change.split(
      "### The whole change",
    );
    expect(repairPart).toContain("### Changed since review 1");
    expect(repairPart).toContain("-export const greet = (name) =>");
    expect(repairPart).toContain("+export const greet = (name = 'world') =>");
    // The whole change is the file as it is now, added in one piece.
    expect(wholePart).toContain("+export const greet = (name = 'world') =>");
    expect(wholePart).not.toContain("-export const greet");

    const verified = await cli(["verify", taskId], { home });
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("asks again in the same session for a result that leaves a criterion out", async () => {
    const partial = {
      verdict: "approved",
      criteria: [{ id: "AC1", met: true, evidence: "src/greet.js:1" }],
      findings: [],
    };
    const { run, reviews } = await started([
      { ...review(1, partial), attempt: 1 },
      review(1, reviewResult([], IDS)),
    ]);
    expect(run.code, run.err).toBe(0);
    const [first, again, ...more] = reviews();
    expect(more).toEqual([]);
    expect(again?.sessionKey).toBe(first?.sessionKey);
    expect(again?.prompt).toContain("`criteria` does not answer `AC2`");
  });

  it("a note never sends a change back, whatever the reviewer's verdict says", async () => {
    const strict = {
      ...reviewResult([{ ...MISSING, blocks: "none" }], IDS),
      verdict: "changes_requested",
    };
    const { home, run, reviews } = await started([review(1, strict)]);
    expect(run.code, run.err).toBe(0);
    expect(reviews()).toHaveLength(1);
    const accepted = (await logOf(home, taskIdFrom(run.out))).find(
      (e) => e.type === "output.accepted" && e.stage === "review",
    );
    expect(accepted?.payload["outputs"]).toMatchObject({
      verdict: "approved",
      verdictCorrected: true,
      reviewerVerdict: "changes_requested",
    });
  });
});
