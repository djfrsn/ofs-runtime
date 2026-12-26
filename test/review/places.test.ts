/**
 * The proof of each criterion (docs/review.md): the places a review names for it and whether
 * anything shows it, as they are recorded, as `GET /api/task/<id>/evidence` gives them and as
 * `ofs show` prints them; and that neither decides a verdict or is ever asked for again.
 */
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { Json, JsonObject } from "../../src/model/types.js";
import { judgeReview } from "../../src/review/judge.js";
import { defaultReviewRules } from "../../src/review/rules.js";
import { repositoryFiles } from "../../src/review/place-files.js";
import { evidenceOf } from "../../src/ui/server/api/evidence.js";
import type { VisitEvent } from "../../src/numbers/index.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  taskIdFrom,
  useTemp,
} from "../runtime/helpers.js";
import { logOf, registered, reviewResult, reviewRules } from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();

const IDS = ["AC1", "AC2", "AC3"];
const TEXTS = ["Greets a name.", "Greets the world.", "Is fast."];
const MISSING: JsonObject = {
  file: "src/greet.js",
  line: 1,
  severity: "medium",
  description: "nothing measures the time",
  blocks: "criterion",
};
const met = (id: string, more: JsonObject = {}): JsonObject => ({
  id,
  met: true,
  evidence: `${id} holds.`,
  ...more,
});
const unmet = (id: string, more: JsonObject = {}): JsonObject => ({
  id,
  met: false,
  evidence: `${id} does not hold.`,
  ...more,
});

/** The answers a review of these is recorded with, and its verdict. */
function judged(criteria: JsonObject[], findings: JsonObject[] = []) {
  const result = judgeReview(
    { verdict: "approved", criteria, findings },
    criteria.map((c) => String(c["id"])),
    defaultReviewRules(),
  );
  if (!result.ok) throw new Error(result.error);
  return {
    verdict: result.value.verdict,
    criteria: result.value.outputs["criteria"],
  };
}

describe("the places and `shown` of an answer", () => {
  it("are left out where they cannot be read or lead out of the repository, and the review counts", () => {
    const written: Json[] = [
      { file: "./src/a.ts", line: 3, note: "x" },
      { file: "src\\b.ts", line: 4 },
      { file: "../other/a.ts", line: 1 },
      { file: "src/../../a.ts", line: 1 },
      { file: "/etc/passwd", line: 1 },
      { file: "C:\\a.ts", line: 1 },
      { file: "src/a\n.ts", line: 1 },
      { file: "src/a.ts" },
      { file: "src/a.ts", line: 0 },
      "src/a.ts:3",
    ];
    expect(judged([met("AC1", { places: written })])).toEqual({
      verdict: "approved",
      criteria: [
        met("AC1", {
          places: [
            { file: "src/a.ts", line: 3 },
            { file: "src/b.ts", line: 4 },
          ],
        }),
      ],
    });
    for (const places of ["src/a.ts:3", null, 3, [], [{ file: "../a" }]])
      expect(judged([met("AC1", { places })]).criteria).toStrictEqual([
        met("AC1"),
      ]);
  });

  it("`shown` is kept as false on a criterion not met only, and the verdict is the same with it", () => {
    const told = judged([unmet("AC1", { shown: false })], [MISSING]);
    const untold = judged([unmet("AC1")], [MISSING]);
    expect(told.criteria).toStrictEqual([unmet("AC1", { shown: false })]);
    expect(untold.criteria).toStrictEqual([unmet("AC1")]);
    expect(told.verdict).toBe("changes_requested");
    expect(untold.verdict).toBe("changes_requested");
    for (const answer of [
      met("AC1", { shown: false }),
      met("AC1", { shown: true }),
    ])
      expect(judged([answer]).criteria).toStrictEqual([met("AC1")]);
    expect(
      judged([unmet("AC1", { shown: "no" })], [MISSING]).criteria,
    ).toStrictEqual([unmet("AC1")]);
  });
});

describe("the files a place may name", () => {
  it("are the ones git tracks, in any of the task's work trees", async () => {
    const root = temp("repos");
    for (const name of ["one", "two"]) {
      const repo = makeRepo(join(root, name), `git@github.com:e/${name}.git`);
      writeFileSync(join(repo, `${name}.ts`), "x\n");
      gitIn(repo, "add", "-A");
      writeFileSync(join(repo, "untracked.ts"), "x\n");
    }
    const one = await repositoryFiles({ cwd: join(root, "one"), git: true });
    expect(["one.ts", "two.ts", "untracked.ts"].map(one)).toEqual([
      true,
      false,
      false,
    ]);
    const repos = ["one", "two"].map((dir) => ({
      dir,
      repository: `e/${dir}`,
      baseCommit: "b",
      branch: "main",
    }));
    const both = await repositoryFiles({ cwd: root, git: false, repos });
    expect(["one.ts", "two.ts", "untracked.ts"].map(both)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("are those in the folder where there is no git, and none a link leads out to", async () => {
    const root = temp("plain");
    const outside = temp("outside");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src/a.ts"), "x\n");
    writeFileSync(join(outside, "b.ts"), "x\n");
    symlinkSync(outside, join(root, "out"), "junction");
    const isFile = await repositoryFiles({ cwd: root, git: false });
    expect(["src/a.ts", "src", "src/no.ts", "out/b.ts"].map(isFile)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });
});

const place = (file: string, line = 1) => ({ file, line });

/** The implementer writes the function, a test of it and a file the repository ignores. */
const implement: FakeRule = {
  kind: "stage",
  stage: "implement",
  reply: reply.done(
    { summary: "done" },
    {
      files: {
        ".gitignore": "cache/\n",
        "cache/a.js": "1;\n",
        "src/greet.js": "export const greet = (name) => name;\n",
        "test/greet.test.js": "greet('Ada');\n",
      },
    },
  ),
};

/** A finished task of three criteria: its first review answers `first`, the next one `last`. */
async function reviewed(last: JsonObject, first?: JsonObject) {
  const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
  const file = join(temp("criteria"), "criteria.txt");
  writeFileSync(file, TEXTS.map((text, i) => `${i + 1}. ${text}\n`).join(""));
  const answers = first === undefined ? [last] : [first, last];
  const drivers = fakeDrivers(
    reviewRules({
      extra: [
        implement,
        ...answers.map(
          (outputs, i): FakeRule => ({
            kind: "stage",
            stage: "review",
            visit: i + 1,
            reply: reply.done(outputs),
          }),
        ),
        {
          kind: "edge",
          stage: "review",
          reply: (turn) =>
            reply.edge(
              turn.prompt.includes('"verdict": "changes_requested"') ? 1 : 2,
            ),
        },
      ],
    }),
  );
  const run = await cli(["run", "Add greet.", "--criteria", file], {
    home,
    cwd: repo,
    driverFactory: drivers.factory,
  });
  expect(run.code, run.err).toBe(0);
  const taskId = taskIdFrom(run.out);
  const log = await logOf(home, taskId);
  const events = log.map(
    (e, i): VisitEvent => ({ ...e, id: `e-${i}`, time: "" }),
  );
  const criteria = TEXTS.map((text, i) => ({ id: `AC${i + 1}`, text }));
  /** What the evidence route answers from the log up to the end of the nth review. */
  const evidence = (nth: number) => {
    const ends = events.flatMap((e, i) =>
      e.type === "output.accepted" && e.stage === "review" ? [i + 1] : [],
    );
    const read = evidenceOf(
      { criteria, changed: false },
      events.slice(0, ends[nth - 1]),
    );
    return read.criteria.map((c) => c.review);
  };
  const show = await cli(["show", taskId], { home });
  expect(show.code, show.err).toBe(0);
  const reviews = drivers
    .calls()
    .filter((c) => c.kind === "stage" && c.meta.stage === "review");
  return { evidence, shown: show.out, prompts: reviews.map((c) => c.prompt) };
}

describe("a task whose review names what shows each criterion", () => {
  it("has a sentence and the places per criterion, without those outside the repository, and is asked once", async () => {
    const test = place("test/greet.test.js");
    const code = place("src/greet.js");
    const went = await reviewed({
      verdict: "approved",
      criteria: [
        met("AC1", {
          places: [test, code, place("/etc/hosts"), place("cache/a.js")],
        }),
        met("AC2", {
          places: [test, code, place("src/greet.js", 2), place(".gitignore")],
        }),
        met("AC3", { places: [place("src/none.js"), place("../greet.js")] }),
      ],
      findings: [],
    });
    expect(went.prompts).toHaveLength(1);
    expect(went.prompts[0]).toContain("the test first and then the code");
    expect(went.evidence(1)).toStrictEqual([
      { met: true, evidence: "AC1 holds.", places: [test, code] },
      {
        met: true,
        evidence: "AC2 holds.",
        places: [test, code, place("src/greet.js", 2), place(".gitignore")],
      },
      { met: true, evidence: "AC3 holds." },
    ]);
    expect(went.shown).toContain(
      [
        "    AC1: Greets a name.",
        "      review: met: test/greet.test.js:1, src/greet.js:1",
        "    AC2: Greets the world.",
        "      review: met: test/greet.test.js:1, src/greet.js:1, src/greet.js:2 and 1 more",
        "    AC3: Is fast.",
        "  status: completed",
      ].join("\n"),
    );
  });

  it("tells a criterion nothing shows from one that fails, and sends the change back for either", async () => {
    const places = [{ file: "src/greet.js", line: 1 }];
    const answer: JsonObject = {
      verdict: "changes_requested",
      criteria: [
        met("AC1"),
        unmet("AC2", { places }),
        unmet("AC3", { shown: false }),
      ],
      findings: [MISSING],
    };
    const went = await reviewed(reviewResult([], IDS), answer);
    expect(went.prompts).toHaveLength(2);
    expect(went.evidence(1)).toStrictEqual([
      { met: true, evidence: "AC1 holds." },
      { met: false, evidence: "AC2 does not hold.", places },
      { met: false, evidence: "AC3 does not hold.", shown: false },
    ]);
    // The later review has neither: it is read and shown as a review was before.
    expect(went.evidence(2)).toStrictEqual(
      IDS.map(() => ({ met: true, evidence: "scripted" })),
    );
    expect(went.shown).toContain(
      "    AC1: Greets a name.\n    AC2: Greets the world.\n    AC3: Is fast.\n  status:",
    );
  });
});
