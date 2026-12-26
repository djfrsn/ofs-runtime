/**
 * `ofs bench reviewers` beyond the planted-bug suite: a recorded review round replayed from plain
 * files (`--case-dir`), a case reviewed several times (`--trials`), and the report's lines per
 * review: the derived verdict, blocking findings, notes and the answer per criterion.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createBenchReviewersCommand } from "../../src/cli/commands/bench-reviewers.js";
import { benchCommand } from "../../src/cli/commands/bench.js";
import { FakeAgent, type FakeReply } from "../../src/exec/fake-agent.js";
import { resolveAdapters } from "../../src/harness/adapters.js";
import type { TurnRequest } from "../../src/model/types.js";
import { loadFileCase, prepareSuiteCase } from "../../src/review/bench/case.js";
import {
  buildSuiteRepo,
  defaultSuiteDir,
  loadReviewerSuite,
} from "../../src/review/bench/suite.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();

const CHANGE = [
  "diff --git a/src/greet.js b/src/greet.js",
  "--- /dev/null",
  "+++ b/src/greet.js",
  "@@ -0,0 +1,1 @@",
  "+export const greet = (name = 'world') => `Hello, ${name}!`;",
  "",
].join("\n");
const REPAIR = [
  "diff --git a/src/greet.js b/src/greet.js",
  "--- a/src/greet.js",
  "+++ b/src/greet.js",
  "@@ -1,1 +1,1 @@",
  "-export const greet = (name) => `Hello, ${name}!`;",
  "+export const greet = (name = 'world') => `Hello, ${name}!`;",
  "",
].join("\n");
const EARLIER = [
  {
    verdict: "changes_requested",
    criteria: [
      { id: "AC1", met: true, evidence: "src/greet.js:1" },
      { id: "AC2", met: false, evidence: "" },
    ],
    findings: [
      {
        file: "src/greet.js",
        line: 1,
        severity: "medium",
        description: "no name gives Hello, undefined!",
        blocks: "criterion",
      },
    ],
  },
];

/** A case directory named `round-2` with these files. */
function caseDir(files: Record<string, string>): string {
  const dir = join(temp("cases"), "round-2");
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(dir, name), text);
  return dir;
}

const FULL = {
  "request.txt": "Add greet to src/greet.js.\n",
  "criteria.txt":
    "1. Given a name, greet names it.\r\n2. Given no name, greet says world.\r\n",
  "change.diff": CHANGE,
  "repair.diff": REPAIR,
  "earlier.json": JSON.stringify(EARLIER),
};

const Report = z.looseObject({
  cases: z.array(
    z.object({ id: z.string(), planted: z.boolean(), replay: z.boolean() }),
  ),
  configs: z.array(
    z.looseObject({
      config: z.string(),
      planted: z.number(),
      clean: z.number(),
      falseAlarms: z.number(),
      errors: z.number(),
    }),
  ),
  reviews: z.array(
    z.looseObject({
      case: z.string(),
      run: z.number(),
      replay: z.boolean(),
      outcome: z.string(),
      verdict: z.string().nullable(),
      corrected: z.boolean(),
      blocking: z.number(),
      notes: z.number(),
      criteria: z.array(z.object({ id: z.string(), met: z.boolean() })),
    }),
  ),
});

async function bench(args: string[], script: (t: TurnRequest) => FakeReply) {
  let out = "";
  let err = "";
  let code = 0;
  const agents: FakeAgent[] = [];
  const program = new Command("ofs").exitOverride();
  const context = {
    io: {
      stdout: (t: string) => void (out += t),
      stderr: (t: string) => void (err += t),
    },
    setExitCode: (c: number) => void (code = c),
    options: {},
  };
  benchCommand.register(program, context);
  const { adapters } = resolveAdapters(undefined);
  createBenchReviewersCommand({
    adapters: () => adapters,
    driverFor: () => {
      const agent = new FakeAgent(script);
      agents.push(agent);
      return agent;
    },
  }).register(program, context);
  await program.parseAsync(["bench", "reviewers", ...args], { from: "user" });
  return { code, out, err, calls: () => agents.flatMap((a) => a.calls) };
}

const done = (outputs: unknown): FakeReply => ({
  raw: `ok\n\`\`\`ofs-result\n${JSON.stringify({ status: "done", outputs })}\n\`\`\``,
});

/** Both criteria met, one note; the reviewer's own verdict asks for changes anyway. */
const NOTE_ONLY = {
  verdict: "changes_requested",
  criteria: [
    { id: "AC1", met: true, evidence: "src/greet.js:1" },
    { id: "AC2", met: true, evidence: "src/greet.js:1" },
  ],
  findings: [
    {
      file: "src/greet.js",
      line: 1,
      severity: "low",
      description: "a rare case: a name that is an object",
      blocks: "none",
    },
  ],
};

describe("a case given as plain files", () => {
  it("builds the prompt of a later review: criteria, where it stands, the repair, then the whole change", () => {
    const prepared = loadFileCase(caseDir(FULL), 60_000);
    expect(prepared).toMatchObject({
      id: "round-2",
      replay: true,
      criteria: ["AC1", "AC2"],
    });
    expect(prepared.checkout).toBeUndefined();
    const { prompt } = prepared;
    expect(prompt).toContain("# Review case `round-2`");
    expect(prompt).toContain("- `AC2` Given no name, greet says world.");
    expect(prompt).toContain("> Add greet to src/greet.js.");
    expect(prompt).toContain(
      "This is review 2 of this change in this task. The task may enter this stage 3 time(s) and this is entry 2.",
    );
    expect(prompt).toContain(
      "- Review 1 (entry 1): changes_requested, 1 finding(s); not met: AC2",
    );
    const repairAt = prompt.indexOf("### Changed since review 1");
    const wholeAt = prompt.indexOf("### The whole change");
    expect(repairAt).toBeGreaterThan(0);
    expect(wholeAt).toBeGreaterThan(repairAt);
    expect(prompt.slice(repairAt, wholeAt)).toContain(
      "-export const greet = (name) =>",
    );
    expect(prompt.slice(wholeAt)).toContain("--- /dev/null");
  });

  it("needs only the request and the change: a first review of the request as the one criterion", () => {
    const prepared = loadFileCase(
      caseDir({
        "request.txt": FULL["request.txt"],
        "change.diff": CHANGE,
      }),
      60_000,
    );
    expect(prepared.criteria).toEqual(["request"]);
    expect(prepared.prompt).not.toContain("## Where this review stands");
    expect(prepared.prompt).not.toContain("Changed since review");
    expect(prepared.prompt).toContain(
      "The request itself is the one criterion",
    );
  });

  it("keeps the diff's size limit and lists the files of a cut patch", () => {
    const prepared = loadFileCase(caseDir(FULL), 100);
    expect(prepared.prompt).toContain("**The diff was truncated**");
    expect(prepared.prompt).toContain("- src/greet.js (+1 -0)");
    expect(prepared.prompt).toContain("- src/greet.js (+1 -1)");
  });

  it("reads the repository and commit the reviewer works in from checkout.txt", () => {
    const dir = caseDir({ ...FULL, "checkout.txt": "repo\n abc123 \n" });
    const prepared = loadFileCase(dir, 60_000);
    expect(prepared.checkout).toBe("abc123");
    expect(prepared.checkoutRepo).toBe(join(dir, "repo"));
    expect(loadFileCase(caseDir(FULL), 60_000).checkout).toBeUndefined();
    expect(() =>
      loadFileCase(caseDir({ ...FULL, "checkout.txt": "repo\n" }), 100),
    ).toThrow(/checkout\.txt needs two lines/);
  });

  it("names the file that is missing or wrong", () => {
    expect(() => loadFileCase(caseDir({ "change.diff": CHANGE }), 100)).toThrow(
      /request\.txt does not exist/,
    );
    expect(() =>
      loadFileCase(caseDir({ ...FULL, "criteria.txt": "\n" }), 100),
    ).toThrow(/criteria\.txt holds no criterion/);
    expect(() =>
      loadFileCase(caseDir({ ...FULL, "earlier.json": "{" }), 100),
    ).toThrow(/earlier\.json is not JSON/);
    expect(() =>
      loadFileCase(
        caseDir({ ...FULL, "earlier.json": '[{"verdict":"x"}]' }),
        100,
      ),
    ).toThrow(/1 of the earlier reviews are not review results/);
  });
});

describe("ofs bench reviewers --case-dir --trials", () => {
  it("--rules judges by a file of rules, and names a kind of theirs in the report", async () => {
    const rules = join(temp("rules"), "rules.md");
    writeFileSync(
      rules,
      "---\nsendsBack: [{ name: missing-test, means: no test shows it. }]\n---\n",
    );
    const key = join(temp("keys"), "round-2");
    mkdirSync(key, { recursive: true });
    writeFileSync(join(key, "key.json"), '{"defects":[]}');
    const blocking = {
      ...NOTE_ONLY,
      findings: [{ ...NOTE_ONLY.findings[0], blocks: "missing-test" }],
    };
    const args = ["--case-dir", caseDir(FULL), "--configuration", "sonnet"];
    const r = await bench(
      [...args, "--keys", join(key, ".."), "--rules", rules],
      () => done(blocking),
    );
    expect(r.code, r.err).toBe(0);
    expect(r.calls()[0]?.prompt).toContain(
      "- `missing-test`: no test shows it.",
    );
    expect(r.out).toContain(
      "| round-2 | sonnet | 1 | changes_requested | 1 | 0 |",
    );
    expect(r.out).toContain("blocks as missing-test");

    writeFileSync(rules, "---\n---\n");
    const bad = await bench([...args, "--rules", rules], () => done(blocking));
    expect(bad.code).toBe(1);
    expect(bad.err).toContain("needs the list `sendsBack`");
  });

  it("replays the round without a fixture repository and reports the derived verdict per review", async () => {
    const outFile = join(temp("out"), "report.md");
    const r = await bench(
      [
        "--case-dir",
        caseDir(FULL),
        "--configuration",
        "sonnet",
        "--trials",
        "2",
        "--json",
        "--out",
        outFile,
      ],
      () => done(NOTE_ONLY),
    );
    expect(r.code, r.err).toBe(0);
    const report = Report.parse(JSON.parse(r.out));
    expect(report.cases).toEqual([
      { id: "round-2", planted: false, replay: true },
    ]);
    // A replayed round is neither planted nor clean: nothing says what it should have found.
    expect(report.configs).toEqual([
      expect.objectContaining({
        config: "sonnet",
        planted: 0,
        clean: 0,
        falseAlarms: 0,
        errors: 0,
      }),
    ]);
    expect(
      report.reviews.map((x) => [x.case, x.run, x.outcome, x.verdict]),
    ).toEqual([
      ["round-2", 1, "replayed", "approved"],
      ["round-2", 2, "replayed", "approved"],
    ]);
    expect(report.reviews[0]).toMatchObject({
      replay: true,
      corrected: true,
      blocking: 0,
      notes: 1,
      criteria: [
        { id: "AC1", met: true },
        { id: "AC2", met: true },
      ],
    });
    // Each run is a session of its own, in an empty directory.
    const calls = r.calls();
    expect(new Set(calls.map((c) => c.sessionKey)).size).toBe(2);
    expect(
      calls.every((c) => c.prompt.includes("### Changed since review 1")),
    ).toBe(true);
    const md = readFileSync(outFile, "utf8");
    expect(md).toContain("| round-2 (replay) | replayed, replayed |");
    expect(md).toContain(
      "| round-2 | sonnet | 2 | approved (corrected) | 0 | 1 | AC1 met, AC2 met |",
    );
    expect(r.err).toContain("sonnet / round-2 (run 2): replayed");
  });

  it("takes the old names of both options for the same", async () => {
    const reviewed = async (...options: string[]) => {
      const r = await bench(["--case-dir", caseDir(FULL), ...options], () =>
        done(NOTE_ONLY),
      );
      expect(r.code, r.err).toBe(0);
      return r.err.replaceAll(/ in [\d.]+ s/g, "").split("\n");
    };
    const now = await reviewed("--configuration", "sonnet", "--trials", "2");
    expect(now.filter((line) => line !== "")).toHaveLength(2);
    expect(await reviewed("--config", "sonnet", "--repeat", "2")).toEqual(now);
  });

  it("refuses a --trials that is no whole number from 1 to 50", async () => {
    const r = await bench(
      [
        "--case-dir",
        caseDir(FULL),
        "--configuration",
        "sonnet",
        "--trials",
        "0",
      ],
      () => done(NOTE_ONLY),
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain("--trials must be a whole number from 1 to 50");
    expect(r.calls()).toEqual([]);
  });
});

describe("a case of the suite", () => {
  it("can carry criteria, earlier reviews and the commit a repair starts from", async () => {
    const suite = loadReviewerSuite(defaultSuiteDir());
    const repo = join(temp("fixture"), "repo");
    await buildSuiteRepo(suite, repo);
    const [first] = suite.cases;
    if (first === undefined) throw new Error("the suite has no case");
    const plain = await prepareSuiteCase(repo, first, 60_000);
    expect(plain).toMatchObject({
      replay: false,
      criteria: ["request"],
      checkout: first.after,
    });
    expect(plain.prompt).not.toContain("Changed since review");
    const later = await prepareSuiteCase(
      repo,
      {
        ...first,
        criteria: [
          "Page 1 is the first `size` items.",
          "A page past the end is empty.",
        ],
        earlier: EARLIER,
        repairFrom: first.before,
      },
      60_000,
    );
    expect(later.criteria).toEqual(["AC1", "AC2"]);
    expect(later.prompt).toContain("- `AC1` Page 1 is the first `size` items.");
    expect(later.prompt).toContain("### Changed since review 1");
    expect(later.prompt).toContain(
      `git diff ${first.before.slice(0, 12)}..${first.after.slice(0, 12)}`,
    );
    expect(later.bug).toEqual(first.bug);
  });
});
