// @module-tag protection
/**
 * The rules of a review are a file of the factory (docs/review.md, "What the rules decide"): what
 * sends a task back under a factory's own rules, through the whole runtime with the fake agent;
 * what stays the runtime's whatever they say; what `ofs validate` says of a file with a mistake;
 * and the default rules, written out as a file to edit.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { reply } from "../../src/exec/fake-agent.js";
import type {
  Diagnostic,
  JsonObject,
  TurnRequest,
} from "../../src/model/types.js";
import {
  judgeReview,
  reviewBrief,
  reviewResultLines,
  reviewResultSchema,
  type ReviewRules,
} from "../../src/review/judge.js";
import {
  defaultReviewRules,
  defaultRulesText,
  parseReviewRules,
} from "../../src/review/rules.js";
import {
  cli,
  fakeDrivers,
  present,
  saysOf,
  taskIdFrom,
  useTemp,
} from "../runtime/helpers.js";
import {
  logOf,
  registered,
  reviewResult,
  reviewRules,
  writeReviewFactory,
} from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();
const IDS = ["AC1", "AC2"];

/** A rules file that lists these, each with a meaning, and says one thing about judging. */
const rulesText = (...names: string[]): string =>
  names.length === 0
    ? "---\nsendsBack: []\n---\n"
    : `---\nsendsBack:\n${names.map((name) => `  - name: ${name}\n    means: the meaning of ${name}.\n`).join("")}---\nJudge kindly.\n`;

const rulesOf = (text: string): ReviewRules =>
  present(parseReviewRules(text, "rules.md", []), "the rules");

const finding = (blocks: string, more: JsonObject = {}): JsonObject => ({
  file: "src/greet.js",
  line: 1,
  severity: "medium",
  description: `seen as ${blocks}`,
  blocks,
  ...more,
});

const followVerdict: FakeRule = {
  kind: "edge",
  stage: "review",
  reply: (turn: TurnRequest) =>
    reply.edge(turn.prompt.includes('"verdict": "changes_requested"') ? 1 : 2),
};

/** The answer to one ask of the reviewer. */
const review = (
  when: { visit?: number; attempt?: number },
  outputs: unknown,
): FakeRule => ({
  kind: "stage",
  stage: "review",
  ...when,
  reply: {
    result: { status: "done", outputs: JSON.parse(JSON.stringify(outputs)) },
  },
});

/** A review that gives these findings, with `AC2` met or not. */
const answers = (findings: JsonObject[], second = true) => ({
  verdict: "approved",
  criteria: IDS.map((id) => ({
    id,
    met: id === "AC1" || second,
    evidence: `what was seen of ${id}`,
  })),
  findings,
});

/** A task with two criteria in a factory with these rules, run until it stops. */
async function ran(
  rules: string,
  extra: FakeRule[],
  xofs: Parameters<typeof registered>[2] = {},
) {
  const at = await registered(temp, ANTHROPIC_ONLY, { rules, ...xofs });
  const file = join(temp("criteria"), "criteria.txt");
  writeFileSync(file, "1. It greets a name.\n2. It greets the world.\n");
  const drivers = fakeDrivers(
    reviewRules({ extra: [...extra, followVerdict] }),
  );
  const run = await cli(["run", "Add greet.", "--criteria", file], {
    home: at.home,
    cwd: at.repo,
    driverFactory: drivers.factory,
  });
  const id = taskIdFrom(run.out + run.err);
  const accepted = async () =>
    (await logOf(at.home, id))
      .filter((e) => e.type === "output.accepted" && e.stage === "review")
      .map((e) => e.payload["outputs"]);
  const turns = drivers
    .calls()
    .filter((c) => c.kind === "stage" && c.meta.stage === "review");
  return { ...at, run, id, accepted, turns };
}

describe("a task reviewed by the factory's own rules", () => {
  it("goes back for a kind they list, which its record names (AC2)", async () => {
    const t = await ran(rulesText("criterion", "missing-test"), [
      review({ visit: 1 }, answers([finding("missing-test")])),
      review({ visit: 2 }, reviewResult([], IDS)),
    ]);
    expect(t.run.out, t.run.err).toMatch(saysOf(t.id, "completed"));
    const [first, second] = await t.accepted();
    expect(first).toMatchObject({
      verdict: "changes_requested",
      findings: [{ blocks: "missing-test", category: "missing-test" }],
    });
    expect(second).toMatchObject({ verdict: "approved" });
    expect(t.turns).toHaveLength(2);
    expect(t.turns[0]?.prompt).toContain(
      "- `missing-test`: the meaning of missing-test.",
    );
    expect(t.turns[0]?.prompt).toContain("\nJudge kindly.\n");
    expect(t.turns[1]?.prompt).toContain("blocked: missing-test");
  });

  it("goes on with a note for a kind they do not list, also when the reviewer blocks on it at first (AC3)", async () => {
    const t = await ran(rulesText("criterion", "security"), [
      review({ attempt: 1 }, answers([finding("regression")])),
      review({}, answers([finding("none", { category: "regression" })])),
    ]);
    expect(t.run.out, t.run.err).toMatch(saysOf(t.id, "completed"));
    expect(t.turns.map((turn) => turn.meta.visit)).toEqual([1, 1]);
    expect(await t.accepted()).toEqual([
      answers([finding("none", { category: "regression" })]),
    ]);
  });

  it("goes on past an unmet criterion they leave out, which the record calls not met (AC4)", async () => {
    const t = await ran(rulesText("security"), [
      review({}, answers([], false)),
    ]);
    expect(t.run.out, t.run.err).toMatch(saysOf(t.id, "completed"));
    expect(t.turns).toHaveLength(1);
    expect(await t.accepted()).toEqual([answers([], false)]);
  });

  it("has a reviewer of its own that changes no file and answers every criterion, and records the rules (AC5)", async () => {
    const text = rulesText();
    const t = await ran(text, [
      review(
        { attempt: 1 },
        {
          ...answers([]),
          criteria: answers([]).criteria.slice(0, 1),
        },
      ),
      review({}, answers([])),
    ]);
    expect(t.run.out, t.run.err).toMatch(saysOf(t.id, "completed"));
    expect(t.turns.map((turn) => turn.review)).toEqual([true, true]);
    expect(t.turns[1]?.prompt).toContain("`criteria` does not answer `AC2`");
    const log = await logOf(t.home, t.id);
    const assigned = log.find((e) => e.type === "review.assigned")?.payload;
    expect(assigned).toMatchObject({
      author: "implementer",
      independence: "different-model",
      rules: createHash("sha256").update(text).digest("hex"),
    });
    const sessions = log
      .filter((e) => e.type === "turn.started" && e.payload["kind"] === "stage")
      .map((e) => [e.stage, e.payload["sessionKey"]]);
    const of = (stage: string) =>
      sessions.filter(([at]) => at === stage).map(([, key]) => key);
    expect(of("implement")).not.toContain(of("review")[0]);
  });

  it("keeps the rules it started with when the file changes before its review (AC8)", async () => {
    const t = await ran(
      rulesText("criterion", "missing-test"),
      [{ kind: "stage", stage: "implement", reply: { raw: "no result" } }],
      { defaults: { maxAttempts: 1 } },
    );
    expect(t.run.out).toMatch(saysOf(t.id, "failed"));
    writeFileSync(join(t.factory, "review-rules.md"), rulesText("security"));
    const drivers = fakeDrivers(
      reviewRules({
        extra: [
          review({ visit: 1 }, answers([finding("missing-test")])),
          review({ visit: 2 }, answers([])),
          followVerdict,
        ],
      }),
    );
    const again = await cli(["retry", t.id], {
      home: t.home,
      driverFactory: drivers.factory,
    });
    expect(again.out, again.err).toMatch(saysOf(t.id, "completed"));
    expect(await t.accepted()).toMatchObject([
      { verdict: "changes_requested" },
      { verdict: "approved" },
    ]);
  });
});

describe("the default rules", () => {
  const rules = defaultReviewRules();

  it("send back what the runtime always did, in the words it used (AC1)", () => {
    expect(rules.sendsBack.map(({ name }) => name)).toEqual([
      "criterion",
      "security",
      "data-loss",
      "regression",
      "harm",
      "false-statement",
    ]);
    const brief = reviewBrief(rules);
    for (const words of [
      '- A criterion that is not met is a blocking finding (`blocks: "criterion"`): say what is missing.\n',
      "- `security`: a security hole. A control was weakened, or a credential is exposed.\n",
      "- `regression`: behaviour that worked before this change no longer does, and someone who relied on it is worse\n  off in a way",
      "Name the sequence, step by step, in the finding. If you cannot, it is a note.",
      "Text this change did not write is a note, also where the change made it stale.\n",
      "- The request's wording wins over your preference.",
    ])
      expect(brief).toContain(words);
    // Nothing of the file is left out: each meaning, and the whole text about judging.
    const unindented = brief.replaceAll("\n  ", "\n");
    for (const { means } of rules.sendsBack)
      expect(unindented).toContain(`: ${means}\n`);
    expect(brief).toContain(`\n${rules.judging}\n`);
    // No longer than the brief before the rules were a file of their own.
    expect(brief.length).toBeLessThanOrEqual(6300);
  });

  it("are what a stage that names none is reviewed by (AC1)", async () => {
    const at = await registered(temp, ANTHROPIC_ONLY);
    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "Add greet."], {
      home: at.home,
      cwd: at.repo,
      driverFactory: drivers.factory,
    });
    const turn = drivers.calls().find((c) => c.meta.stage === "review");
    expect(turn?.prompt).toContain(`## Your brief\n${reviewBrief(rules)}\n`);
    const log = await logOf(at.home, taskIdFrom(run.out));
    expect(
      log.find((e) => e.type === "review.assigned")?.payload["rules"],
    ).toBe(rules.digest);
  });

  it("are written out as a file of the factory that validates, and never over one that is there (AC7)", async () => {
    const dir = writeReviewFactory(temp("factory"), {
      reviewXofs: { review: { rules: "rules/mine.md" } },
    });
    const home = temp("home");
    const write = () =>
      cli(["resolve", dir, "--review-rules", "rules/mine.md"], { home });
    const first = await write();
    expect(first.code, first.err).toBe(0);
    expect(first.out).toContain("review: { rules: rules/mine.md }");
    const file = join(dir, "rules", "mine.md");
    expect(readFileSync(file, "utf8")).toBe(defaultRulesText());
    const valid = await cli(["validate", dir], { home });
    expect(valid.code, valid.out).toBe(0);

    writeFileSync(file, rulesText("mine"));
    const second = await write();
    expect(second.code).toBe(2);
    expect(second.err).toContain("rules/mine.md is there already");
    expect(readFileSync(file, "utf8")).toBe(rulesText("mine"));
    for (const [folder, path, why] of [
      [dir, "../out.md", "inside the factory's folder"],
      [temp("empty"), "rules.md", "holds no factory.yaml"],
    ] as const) {
      const out = await cli(["resolve", folder, "--review-rules", path], {
        home,
      });
      expect(out.code).toBe(2);
      expect(out.err).toContain(why);
    }
  });
});

describe("a rules file with a mistake (AC6)", () => {
  it("is named by ofs validate, with what to correct", async () => {
    const dir = writeReviewFactory(temp("factory"), {
      rules: rulesText("security", "security"),
    });
    const { code, out } = await cli(["validate", dir], { home: temp("home") });
    expect(code).toBe(1);
    expect(out).toContain("review-rules.md:/sendsBack/1 error");
    expect(out).toContain("is listed before: keep one of the two");
  });

  it("that is missing is named with the way to write one", async () => {
    const dir = writeReviewFactory(temp("factory"), {
      reviewXofs: { review: { rules: "gone.md" } },
    });
    const { code, out } = await cli(["validate", dir], { home: temp("home") });
    expect(code).toBe(1);
    expect(out).toContain(
      'the rules file "gone.md" does not exist: correct the path, or write the default rules there with `ofs resolve <dir> --review-rules gone.md`',
    );
  });

  it.each([
    ["no front matter", "Judge.\n", "must begin with a `---`"],
    ["no list", "---\n---\n", "needs the list `sendsBack`"],
    [
      "another key",
      "---\nsendsBack: []\nblocks: []\n---\n",
      "`blocks` is no key",
    ],
    ["the name of a note", rulesText("none"), "what a note is marked with"],
    ["a name with a blank", rulesText("slow query"), "a name is letters"],
    [
      "no meaning",
      "---\nsendsBack:\n  - name: slow\n---\n",
      "entry 1 of `sendsBack` needs a `name` and `means`",
    ],
    [
      "an unknown key in an entry",
      "---\nsendsBack:\n  - { name: a, means: b, severity: high }\n---\n",
      "has the key `severity`",
    ],
  ])("says what is wrong: %s", (_what, text, says) => {
    const diagnostics: Diagnostic[] = [];
    expect(parseReviewRules(text, "r.md", diagnostics)).toBeUndefined();
    expect(diagnostics.map((d) => [d.file, d.message])).toEqual([
      ["r.md", expect.stringContaining(says)],
    ]);
  });
});

describe("what a reviewer is told and held to by other rules", () => {
  it("an empty list is a review that only takes notes", () => {
    const rules = rulesOf(rulesText());
    const told = [reviewBrief(rules), ...reviewResultLines(rules)].join("\n");
    expect(told).toContain("nothing blocks");
    expect(told).toContain("`blocks` is `none` (a note).");
    expect(told).not.toContain('`blocks: "criterion"`');
    expect(told).not.toContain("blocking kinds");
    expect(JSON.stringify(reviewResultSchema(rules))).toContain(
      '"enum":["none"]',
    );
    const judged = judgeReview(answers([finding("none")], false), IDS, rules);
    expect(judged).toMatchObject({
      ok: true,
      value: { verdict: "approved", notes: 1, criteria: [{}, { met: false }] },
    });
  });

  it("a kind of their own is its finding's category, and the reviewer is told so", () => {
    const told = (...names: string[]) => {
      const rules = rulesOf(rulesText(...names));
      return [
        ...reviewResultLines(rules),
        JSON.stringify(reviewResultSchema(rules)),
      ].join("\n");
    };
    const own = told("security", "missing-test");
    expect(own).toContain(
      "it is the same as `blocks`, also when that is not in this list.",
    );
    expect(own).toContain("`upkeep`, or the same as `blocks`");
    const listed = told("criterion", "security");
    expect(listed).toContain("it is the same as `blocks`.");
    expect(listed).not.toContain("or the same as `blocks`");
  });

  it("a kind they do not name is asked again, with the names there are", () => {
    expect(
      judgeReview(answers([finding("harm")]), IDS, rulesOf(rulesText("slow"))),
    ).toEqual({
      ok: false,
      error:
        'a finding has `blocks: "harm"`. `blocks` is one of `slow` or `none` (a note).',
    });
  });
});
