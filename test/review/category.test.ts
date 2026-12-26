/**
 * The category of a finding (docs/review.md): which one is recorded, that it decides nothing and
 * is never asked for again, and that every reader of findings takes one with it and one without.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reviewDocument } from "../../src/deliver/review-html.js";
import { reviewSection } from "../../src/deliver/review-section.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { JsonObject, TurnRequest } from "../../src/model/types.js";
import type { LooseEvent } from "../../src/review/evidence.js";
import { judgeReview, reviewResultLines } from "../../src/review/judge.js";
import { defaultReviewRules } from "../../src/review/rules.js";
import { earlierReviews, standingSection } from "../../src/review/rounds.js";
import { foldCourse } from "../../src/ui/server/api/course.js";
import type { CourseVisitView } from "../../src/ui/server/api/course-types.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import { tamper } from "../runtime/verify-helpers.js";
import { logOf, registered, reviewResult, reviewRules } from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();

const IDS = ["AC1", "AC2"];

const finding = (blocks: string, more: JsonObject = {}): JsonObject => ({
  file: "src/greet.js",
  line: 1,
  severity: "medium",
  description: "no name gives `Hello, undefined!`",
  blocks,
  ...more,
});

/** What a review with these findings is accepted as. */
function judged(findings: JsonObject[]) {
  const result = judgeReview(
    reviewResult(findings, IDS),
    IDS,
    defaultReviewRules(),
  );
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/** The categories in the table of docs/review.md. */
function documented(): string[] {
  const table = readFileSync("docs/review.md", "utf8")
    .split("| Category | What the finding is about |")[1]
    ?.split("\n\n")[0];
  return [...(table ?? "").matchAll(/^\| `([a-z-]+)` \|/gm)].flatMap(
    ([, name]) => name ?? [],
  );
}

describe("the category a finding is recorded with", () => {
  it("is the one a note names, for each of the documented list, which the prompt names too", () => {
    const listed = documented();
    expect(listed).toHaveLength(11);
    const said = reviewResultLines(defaultReviewRules()).find((line) =>
      line.startsWith("`category` is one of "),
    );
    for (const category of listed) {
      const note = finding("none", { category });
      expect(judged([note]).outputs["findings"]).toEqual([note]);
      expect(said).toContain(`\`${category}\``);
    }
  });

  it("is the kind a finding blocks as, whatever category it names", () => {
    const names: JsonObject[] = [
      { category: "upkeep" },
      { category: "typo" },
      {},
    ];
    for (const named of names) {
      const value = judged([finding("regression", named)]);
      expect(value.verdict).toBe("changes_requested");
      expect(value.outputs["findings"]).toEqual([
        finding("regression", { category: "regression" }),
      ]);
    }
  });

  it("is none for a note that names none, or one that is not on the list", () => {
    const names: JsonObject[] = [
      {},
      { category: "typo" },
      { category: "none" },
      { category: null },
      { category: 3 },
    ];
    for (const named of names) {
      const value = judged([finding("none", named)]);
      expect(value).toMatchObject({ verdict: "approved", notes: 1 });
      expect(value.outputs["findings"]).toStrictEqual([finding("none")]);
    }
  });
});

const Recorded = z.object({
  verdict: z.string(),
  findings: z.array(z.object({ category: z.string().optional() })),
});

/** The visits of a task as the control room reads them from its log. */
function courseOf(events: readonly LooseEvent[]): CourseVisitView[] {
  const visits: CourseVisitView[] = [];
  for (const [i, event] of events.entries())
    foldCourse(
      visits,
      { ...event, id: `e-${i}`, time: "2026-12-01T10:00:00.000Z" },
      i + 1,
    );
  return visits;
}

/** The review stage answers this on its nth visit. */
const review = (visit: number, outputs: JsonObject): FakeRule => ({
  kind: "stage",
  stage: "review",
  visit,
  reply: reply.done(outputs),
});

/** The foreman follows the verdict the review ended with. */
const followVerdict: FakeRule = {
  kind: "edge",
  stage: "review",
  reply: (turn: TurnRequest) =>
    reply.edge(turn.prompt.includes('"verdict": "changes_requested"') ? 1 : 2),
};

/** A task whose first review has these findings; the foreman follows the verdict, and a repair is approved. */
async function taskReviewedWith(findings: JsonObject[]) {
  const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
  const criteria = join(temp("criteria"), "criteria.txt");
  writeFileSync(criteria, "1. Greets a name.\n2. Greets the world.\n");
  const drivers = fakeDrivers(
    reviewRules({
      extra: [
        review(1, reviewResult(findings, IDS)),
        review(2, reviewResult([], IDS)),
        followVerdict,
      ],
    }),
  );
  const run = await cli(["run", "Add greet.", "--criteria", criteria], {
    home,
    cwd: repo,
    driverFactory: drivers.factory,
  });
  expect(run.code, run.err).toBe(0);
  const taskId = taskIdFrom(run.out);
  const log = await logOf(home, taskId);
  const accepted = log.find(
    (e) => e.type === "output.accepted" && e.stage === "review",
  );
  const recorded = Recorded.parse(accepted?.payload["outputs"]);
  return {
    verdict: recorded.verdict,
    categories: recorded.findings.map((f) => f.category),
    stages: log.filter((e) => e.type === "stage.started").map((e) => e.stage),
    reviewTurns: drivers
      .calls()
      .filter((c) => c.kind === "stage" && c.meta.stage === "review").length,
    home,
    taskId,
  };
}

describe("a task whose review names categories", () => {
  it("goes the way it goes without them, and nothing is asked again", async () => {
    const named = await taskReviewedWith([
      finding("criterion", { category: "upkeep" }),
      finding("none", { category: "looks" }),
      finding("none", { category: "typo" }),
    ]);
    const plain = await taskReviewedWith([
      finding("criterion"),
      finding("none"),
      finding("none"),
    ]);
    expect(named.categories).toEqual(["criterion", "looks", undefined]);
    expect(plain.categories).toEqual(["criterion", undefined, undefined]);
    for (const went of [named, plain])
      expect(went).toMatchObject({
        verdict: "changes_requested",
        stages: ["implement", "review", "implement", "review"],
        // One turn for each visit of the review stage.
        reviewTurns: 2,
      });
  });

  it("goes on after a review of notes only, whatever they name", async () => {
    const went = await taskReviewedWith([
      finding("none", { category: "security" }),
      finding("none", { category: "typo" }),
      finding("none"),
    ]);
    expect(went).toMatchObject({
      verdict: "approved",
      categories: ["security", undefined, undefined],
      stages: ["implement", "review"],
      reviewTurns: 1,
    });
  });
});

describe("a task reviewed before findings had a category", () => {
  // What an older version recorded, one that blocks and a note.
  const OLD: JsonObject = {
    ...reviewResult([], IDS),
    verdict: "changes_requested",
    findings: [
      finding("regression", { description: "an empty name is refused now" }),
      finding("none", { description: "the greeting has no test" }),
    ],
  };

  it("is shown by `ofs show` and read by the control room with its findings as they were", async () => {
    const { home, taskId } = await taskReviewedWith([finding("none")]);
    const [factory = ""] = readdirSync(join(home, "factories"));
    const outputs = JSON.stringify(OLD);
    tamper(join(home, "factories", factory, "state.db"), [
      "DROP TRIGGER events_no_update",
      `UPDATE events SET body = json_set(body, '$.payload.outputs', json('${outputs}'))
         WHERE type = 'output.accepted' AND json_extract(body, '$.stage') = 'review'`,
      `UPDATE stage_outputs SET outputs = '${outputs}' WHERE stage = 'review'`,
    ]);

    const text = await cli(["show", taskId], { home });
    expect(text.code, text.err).toBe(0);
    expect(text.out).toContain(`    review (visit 1): ${outputs}\n`);
    const json = await cli(["show", taskId, "--json"], { home });
    expect(JSON.parse(json.out)).toMatchObject({
      outputs: { review: { visit: 1, outputs: OLD } },
    });

    const visits = courseOf(await logOf(home, taskId));
    const read = visits.find((v) => v.stage === "review")?.review?.findings;
    expect(read).toStrictEqual(OLD["findings"]);
  });
});

describe("what reads the findings of a review", () => {
  const RISK: LooseEvent = {
    type: "risk.computed",
    stage: "review",
    payload: {},
  };
  const accepted = (more: JsonObject): LooseEvent => ({
    type: "output.accepted",
    stage: "review",
    payload: {
      visit: 1,
      attempt: 1,
      outputs: {
        verdict: "changes_requested",
        findings: [finding("regression", more), finding("none", more)],
      },
    },
  });

  it("the next review, the description and the page of the reviews say the same with and without one", () => {
    const said = (more: JsonObject) => {
      const events = [RISK, accepted(more)];
      const earlier = earlierReviews(events, "review", 2);
      expect(earlier[0]?.findings).toHaveLength(2);
      return {
        standing: standingSection({ visit: 2, maxVisits: 5, earlier }),
        section: reviewSection(events, true),
        page: reviewDocument(events, "t-1"),
      };
    };
    expect(said({ category: "looks" })).toEqual(said({}));
    expect(said({ category: 3 })).toEqual(said({}));
  });

  it("the read of the control room passes it on, and leaves it out where there is none", () => {
    const read = (more: JsonObject) => {
      const visits = courseOf([
        { type: "stage.started", stage: "review", payload: { visit: 1 } },
        accepted(more),
      ]);
      return visits[0]?.review?.findings;
    };
    expect(read({ category: "looks" })).toEqual([
      finding("regression", { category: "looks" }),
      finding("none", { category: "looks" }),
    ]);
    expect(read({})).toStrictEqual([finding("regression"), finding("none")]);
  });
});
