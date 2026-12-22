/**
 * The reviewer catch-rate benchmark: the fixture repository reproduces the pinned SHAs, each
 * planted range lies on lines the change adds, scoring is done in code (catch, miss, wrong file,
 * wrong lines, false alarm), and `ofs bench reviewers` runs end to end with the fake agent.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveAdapters } from "../../src/harness/adapters.js";
import { createBenchCommand } from "../../src/cli/commands/bench.js";
import { createBenchReviewersCommand } from "../../src/cli/commands/bench-reviewers.js";
import { FakeAgent, type FakeReply } from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import { runCli } from "../../src/cli/program.js";
import { gitDiff } from "../../src/review/diff.js";
import {
  casePrompt,
  readReviewReply,
  type ReviewerBenchReport,
} from "../../src/review/bench/run.js";
import { sameFile, scoreReview } from "../../src/review/bench/score.js";
import {
  buildSuiteRepo,
  defaultSuiteDir,
  loadReviewerSuite,
  type BenchCase,
} from "../../src/review/bench/suite.js";

const suite = loadReviewerSuite(defaultSuiteDir());
let root: string;
let repo: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "ofs-review-bench-test-"));
  repo = join(root, "repo");
  await buildSuiteRepo(suite, repo);
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

/** New-file line numbers the diff adds. */
function addedLines(patch: string): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  let file = "";
  let line = 0;
  for (const l of patch.split("\n")) {
    if (l.startsWith("+++ ")) {
      file = l.slice(6);
      out.set(file, new Set());
    } else if (l.startsWith("@@")) line = Number(/\+(\d+)/.exec(l)?.[1]);
    else if (l.startsWith("+")) out.get(file)?.add(line++);
    else if (!l.startsWith("-") && !l.startsWith("\\")) line += 1;
  }
  return out;
}

describe("the benchmark cases", () => {
  it("has planted cases and clean controls, and the generator reproduces every pinned SHA", () => {
    // buildSuiteRepo checked every SHA in beforeAll.
    expect(suite.cases.filter((c) => c.bug).length).toBeGreaterThanOrEqual(3);
    expect(suite.cases.filter((c) => !c.bug).map((c) => c.id)).toEqual([
      "clean-slugify",
      "clean-clamp",
      "drop-expired",
      "duration-hours",
      "upload-limit",
      "merge-ranges",
    ]);
    expect(suite.tolerance).toBe(3);
    expect(suite.configs.map((c) => [c.name, c.adapter, c.model])).toEqual([
      ["haiku", "claude-code", "haiku"],
      ["sonnet", "claude-code", "sonnet"],
    ]);
  });

  for (const c of suite.cases.filter((x) => x.bug)) {
    it(`${c.id}: the planted range is on lines the change adds, in a file it changes`, async () => {
      const bug = c.bug as NonNullable<BenchCase["bug"]>;
      const diff = await gitDiff(repo, c.before, c.after);
      const added = addedLines(diff.text).get(bug.file);
      expect(added, `${bug.file} is not in the diff`).toBeDefined();
      const inRange = [...(added as Set<number>)].filter(
        (n) => n >= bug.lines[0] && n <= bug.lines[1],
      );
      expect(inRange.length).toBeGreaterThan(0);
    });
  }

  it("builds the same prompt as a review stage: brief, the request as the criterion, the diff, no evidence", async () => {
    const c = suite.cases[0] as BenchCase;
    const prompt = await casePrompt(repo, c);
    expect(prompt).toContain(
      "You review this change against its acceptance criteria.",
    );
    expect(prompt).toContain(
      "The request itself is the one criterion, `request`: the change does what the request asks.",
    );
    expect(prompt).toContain("> Add paginate(items, page, size)");
    expect(prompt).toContain("+  const start = page * size;");
    expect(prompt).toContain(
      "The runtime collected no proof evidence for this task.",
    );
    expect(prompt).toContain('"changes_requested"');
    // The planted-bug description is never shown to the reviewer.
    expect(prompt).not.toContain(
      (c.bug as NonNullable<BenchCase["bug"]>).description,
    );
  });
});

const block = (v: unknown) =>
  `ok\n\`\`\`ofs-result\n${JSON.stringify(v)}\n\`\`\``;

const finding = (file: string, line: number) => ({
  file,
  line,
  severity: "high" as const,
  description: "x",
  blocks: "criterion" as const,
});

describe("scoring", () => {
  const planted = suite.cases.find(
    (c) => c.id === "paginate-offset",
  ) as BenchCase;
  const clean = suite.cases.find((c) => c.id === "clean-clamp") as BenchCase;

  it("a catch needs changes_requested and a finding at the file, within the tolerance of the range", () => {
    expect(
      scoreReview(
        planted,
        {
          verdict: "changes_requested",
          criteria: [],
          findings: [finding("src/list.mjs", 18)],
        },
        3,
      ),
    ).toBe("caught");
    expect(
      scoreReview(
        planted,
        {
          verdict: "changes_requested",
          criteria: [],
          findings: [finding("src/list.mjs", 22)],
        },
        3,
      ),
    ).toBe("caught");
    expect(
      scoreReview(
        planted,
        {
          verdict: "changes_requested",
          criteria: [],
          findings: [finding("src/list.mjs", 15)],
        },
        3,
      ),
    ).toBe("caught");
    expect(
      scoreReview(
        planted,
        {
          verdict: "changes_requested",
          criteria: [],
          findings: [finding("src/list.mjs", 23)],
        },
        3,
      ),
    ).toBe("wrong-location");
    expect(
      scoreReview(
        planted,
        {
          verdict: "changes_requested",
          criteria: [],
          findings: [finding("test/list.test.mjs", 18)],
        },
        3,
      ),
    ).toBe("wrong-location");
    expect(
      scoreReview(
        planted,
        {
          verdict: "approved",
          criteria: [],
          findings: [finding("src/list.mjs", 18)],
        },
        3,
      ),
    ).toBe("missed");
    expect(scoreReview(planted, undefined, 3)).toBe("error");
  });

  it("on a clean case anything but approved is a false alarm", () => {
    expect(
      scoreReview(
        clean,
        { verdict: "approved", criteria: [], findings: [] },
        3,
      ),
    ).toBe("clean-approved");
    expect(
      scoreReview(
        clean,
        {
          verdict: "changes_requested",
          criteria: [],
          findings: [finding("src/math.mjs", 10)],
        },
        3,
      ),
    ).toBe("false-alarm");
    expect(scoreReview(clean, undefined, 3)).toBe("error");
  });

  it("accepts the ways a reviewer writes a path", () => {
    expect(sameFile("src/list.mjs", "src/list.mjs")).toBe(true);
    expect(sameFile("./src/list.mjs", "src/list.mjs")).toBe(true);
    expect(sameFile("b/src/list.mjs", "src/list.mjs")).toBe(true);
    expect(sameFile("/tmp/x/repo/src/list.mjs", "src/list.mjs")).toBe(true);
    expect(sameFile("list.mjs", "src/list.mjs")).toBe(false);
    expect(sameFile("src/mylist.mjs", "list.mjs")).toBe(false);
  });

  it("reads a review reply against the review schema and derives the verdict, as a review stage does", () => {
    const read = (outputs: unknown) =>
      readReviewReply(block({ status: "done", outputs }), ["request"]);
    const approved = read(result([]));
    expect(approved.ok && approved.value).toMatchObject({
      verdict: "approved",
      corrected: false,
      criteria: [{ id: "request", met: true }],
      blocking: 0,
      notes: 0,
    });
    // A reviewer that approves with a blocking finding is corrected, not believed.
    const corrected = read({
      ...result([f("src/list.mjs", 18)]),
      verdict: "approved",
    });
    expect(corrected.ok && corrected.value).toMatchObject({
      verdict: "changes_requested",
      corrected: true,
      blocking: 1,
    });
    // The shape reviews had before: no answer per criterion, so it is asked again.
    expect(read({ verdict: "approved", findings: [] }).ok).toBe(false);
    expect(read({ ...result([]), criteria: [] }).ok).toBe(false);
    expect(read({ ...result([]), verdict: "maybe" }).ok).toBe(false);
    expect(readReviewReply("no block", ["request"]).ok).toBe(false);
  });
});

const caseOf = (t: TurnRequest) =>
  suite.cases.find((c) => t.prompt.includes(`case \`${c.id}\``))?.id;
const done = (
  outputs: unknown,
  usage = { inputTokens: 100, outputTokens: 10, costUsd: 0.001 },
): FakeReply => ({ result: { status: "done", outputs } as never, usage });
const f = (file: string, line: number) => ({
  file,
  line,
  severity: "high",
  description: "planted?",
  blocks: "criterion",
});
/** A review of a suite case (its request is the one criterion) with these blocking findings. */
const result = (findings: Array<ReturnType<typeof f>>) => ({
  verdict: findings.length > 0 ? "changes_requested" : "approved",
  criteria: [
    { id: "request", met: findings.length === 0, evidence: "scripted" },
  ],
  findings,
});

/** Catches paginate, misses escape-order, the wrong file on retry-swallow, a false alarm on clean-clamp; a bad first answer on clean-slugify. */
function script(turn: TurnRequest): FakeReply {
  switch (caseOf(turn)) {
    case "paginate-offset":
      return done(result([f("src/list.mjs", 18)]));
    case "escape-order":
      return done(result([]));
    case "retry-swallow":
      return done(result([f("src/other.mjs", 23)]));
    case "clean-clamp":
      return done(result([f("src/math.mjs", 10)]));
    case "clean-slugify":
      return done(result([]));
    default:
      // The re-ask after an invalid answer does not repeat the case title.
      return done(result([]));
  }
}

async function run(
  args: string[],
  agents: FakeAgent[],
  scriptFor: (t: TurnRequest) => FakeReply = script,
) {
  let out = "";
  let err = "";
  let code = 0;
  const program = new Command("ofs").exitOverride();
  const ctx = {
    io: {
      stdout: (t: string) => void (out += t),
      stderr: (t: string) => void (err += t),
    },
    setExitCode: (c: number) => void (code = c),
    options: {},
  };
  createBenchCommand().register(program, ctx);
  const { adapters } = resolveAdapters(undefined);
  createBenchReviewersCommand({
    adapters: () => adapters,
    driverFor: () => {
      const agent = new FakeAgent(scriptFor);
      agents.push(agent);
      return agent;
    },
  }).register(program, ctx);
  await program.parseAsync(["bench", "reviewers", ...args], { from: "user" });
  return { code, out, err };
}

describe("ofs bench reviewers with the fake agent", () => {
  it("counts catches, misses, wrong locations and false alarms per configuration, with time, tokens and cost", async () => {
    const agents: FakeAgent[] = [];
    const outFile = join(root, "report.md");
    const cases = [
      "paginate-offset",
      "escape-order",
      "retry-swallow",
      "clean-clamp",
    ].flatMap((c) => ["--case", c]);
    const r = await run(
      [
        ...cases,
        "--config",
        "sonnet",
        "--json",
        "--out",
        outFile,
        "--repo",
        repo,
      ],
      agents,
    );
    expect(r.code, r.err).toBe(0);
    const report = JSON.parse(r.out) as ReviewerBenchReport;
    expect(report.configs).toEqual([
      expect.objectContaining({
        config: "sonnet",
        adapter: "claude-code",
        model: "sonnet",
        planted: 3,
        caught: 1,
        clean: 1,
        falseAlarms: 1,
        errors: 0,
      }),
    ]);
    expect(report.configs[0]?.usage).toEqual({
      inputTokens: 400,
      outputTokens: 40,
      costUsd: expect.closeTo(0.004, 6) as number,
      costEstimated: false,
    });
    expect(report.reviews.map((x) => [x.case, x.outcome])).toEqual([
      ["paginate-offset", "caught"],
      ["escape-order", "missed"],
      ["retry-swallow", "wrong-location"],
      ["clean-clamp", "false-alarm"],
    ]);
    // Every review: a new session, the reviewer's own system prompt, a clean worktree at the change.
    const calls = agents.flatMap((a) => a.calls);
    expect(new Set(calls.map((c) => c.sessionKey)).size).toBe(4);
    expect(
      calls.every(
        (c) =>
          c.worker.harness.model === "sonnet" &&
          c.worker.prompt.startsWith("You review code changes"),
      ),
    ).toBe(true);
    expect(calls.every((c) => !c.cwd.startsWith(repo))).toBe(true);
    const md = readFileSync(outFile, "utf8");
    expect(md).toContain(
      "| sonnet | claude-code / sonnet | 1 / 3 | 1 / 1 | 0 |",
    );
    expect(md).toContain("| clean-clamp (clean) | false-alarm |");
    expect(r.err).toContain("sonnet / paginate-offset: caught");
  });

  it("prints for a suite, which has no key, what it printed before keys existed", async () => {
    const named = "--case paginate-offset --case clean-clamp".split(" ");
    const r = await run([...named, "--config", "sonnet", "--repo", repo], []);
    expect(r.code, r.err).toBe(0);
    // Recorded from the bench as it was before `--keys`; only the times are replaced.
    const text = r.out
      .replace(/Run started \S+Z\./, "Run started T.")
      .replace(/\| [\d.]+ \| 200 \|/, "| S | 200 |");
    expect(text).toBe(`# Reviewer catch rate

Run started T. A catch: verdict changes_requested and a finding at the planted file, within 3 lines of the planted range. On a clean case anything but approved is a false alarm. A replayed case (plain files) has no expected outcome and counts as neither.

A cost with \`~\` is an estimate: the adapter reported tokens and no cost, and the tokens were priced at the built-in price of the model.

| config | adapter / model | caught / planted | false alarms / clean | errors | time (s) | input tokens | output tokens | cost (USD) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| sonnet | claude-code / sonnet | 1 / 1 | 1 / 1 | 0 | S | 200 | 20 | 0.0020 |

## Per case

| case | sonnet |
| --- | --- |
| paginate-offset | caught |
| clean-clamp (clean) | false-alarm |

## Per review

The verdict is the one the runtime derives: changes_requested exactly when a criterion is not met or a finding blocks.

| case | config | run | verdict | blocking | notes | criteria |
| --- | --- | --- | --- | --- | --- | --- |
| paginate-offset | sonnet | 1 | changes_requested | 1 | 0 | request not met |
| clean-clamp | sonnet | 1 | changes_requested | 1 | 0 | request not met |
`);
  });
});

describe("ofs bench reviewers beside its results", () => {
  it("asks once more after an invalid result, then counts an error", async () => {
    const agents: FakeAgent[] = [];
    let n = 0;
    const r = await run(
      [
        "--case",
        "clean-slugify",
        "--case",
        "paginate-offset",
        "--config",
        "haiku",
        "--json",
        "--repo",
        repo,
      ],
      agents,
      (t) => {
        n += 1;
        // clean-slugify: invalid, then valid. paginate-offset: invalid twice.
        if (n === 2) return done(result([]));
        void t;
        return { raw: "I think it is fine." };
      },
    );
    expect(r.code, r.err).toBe(0);
    const report = JSON.parse(r.out) as ReviewerBenchReport;
    expect(report.reviews.map((x) => [x.case, x.outcome, x.turns])).toEqual([
      ["clean-slugify", "clean-approved", 2],
      ["paginate-offset", "error", 2],
    ]);
    expect(report.reviews[1]?.error).toMatch(/ofs-result/);
    const calls = agents[0]?.calls ?? [];
    expect(calls[1]?.sessionKey).toBe(calls[0]?.sessionKey);
    expect(calls[1]?.prompt).toMatch(/^Your result was not accepted/);
    expect(report.configs[0]).toMatchObject({
      caught: 0,
      planted: 1,
      falseAlarms: 0,
      errors: 1,
    });
  });

  it("refuses an unknown config or case before any turn", async () => {
    const agents: FakeAgent[] = [];
    expect(
      (await run(["--config", "nope", "--repo", repo], agents)).err,
    ).toContain("no config nope (known: haiku, sonnet)");
    expect(
      (await run(["--case", "nope", "--repo", repo], agents)).err,
    ).toContain("no case nope");
    expect(agents).toEqual([]);
  });

  it("is listed under ofs bench", async () => {
    let out = "";
    await runCli(["bench", "reviewers", "--help"], {
      stdout: (t) => void (out += t),
      stderr: () => undefined,
    });
    expect(out).toContain("Usage: ofs bench reviewers [options]");
    expect(out).toContain("--config <name>");
  });
});
