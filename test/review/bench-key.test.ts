/**
 * `ofs bench reviewers --keys`: a plain-files case scored against its answer key, defect by
 * defect, with scripted reviewer replies. No model, no network.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { benchCommand } from "../../src/cli/commands/bench.js";
import { createBenchReviewersCommand } from "../../src/cli/commands/bench-reviewers.js";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { resolveAdapters } from "../../src/harness/adapters.js";
import { loadFileCase } from "../../src/review/bench/case.js";
import { renderReviewerMarkdown } from "../../src/review/bench/report.js";
import { runReviewerBench } from "../../src/review/bench/run.js";
import type { ReviewFinding } from "../../src/review/bench/score.js";
import {
  defaultSuiteDir,
  loadReviewerSuite,
} from "../../src/review/bench/suite.js";
import type { ReviewRules } from "../../src/review/judge.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const suite = loadReviewerSuite(defaultSuiteDir());

const FILES = {
  "request.txt": "Add three rules.\n",
  "criteria.txt":
    "1. The first rule.\n2. The second rule.\n3. The third rule.\n",
  "change.diff": [
    "diff --git a/src/a.ts b/src/a.ts",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -1,1 +1,1 @@",
    "-old",
    "+new",
    "",
  ].join("\n"),
};

/** A case directory of this name, in a folder of its own. */
function caseDir(id: string, more: Record<string, string> = {}): string {
  const dir = join(temp("cases"), id);
  mkdirSync(dir);
  for (const [name, text] of Object.entries({ ...FILES, ...more }))
    writeFileSync(join(dir, name), text);
  return dir;
}

/** Writes `<keys>/<id>/key.json` and returns `<keys>`. */
function keysDir(id: string, key: unknown, keys = temp("keys")): string {
  mkdirSync(join(keys, id), { recursive: true });
  writeFileSync(join(keys, id, "key.json"), JSON.stringify(key));
  return keys;
}

interface DefectFields {
  severity?: string;
  file?: string;
  also?: Array<{ file: string; lines: [number, number] }>;
  criterion?: number;
}

const defect = (
  id: string,
  lines: [number, number],
  more: DefectFields = {},
) => ({
  id,
  kind: `KEY-kind-${id}`,
  severity: "blocking",
  file: "src/a.ts",
  lines,
  what: `KEY-what-${id}`,
  whyReal: `KEY-why-${id}`,
  proof: `KEY-proof-${id}`,
  testsRemoved: [`KEY-test-${id}`],
  ...more,
});

const keyOf = (
  defects: Array<ReturnType<typeof defect>>,
  tempting: unknown[] = [],
) => ({ base: "KEY-base", kinds: ["KEY-kind"], defects, tempting });

function finding(
  line: number,
  blocks: ReviewFinding["blocks"],
  more: Partial<ReviewFinding> = {},
): ReviewFinding {
  return {
    file: "src/a.ts",
    line,
    severity: "high",
    description: `scripted at ${line}`,
    blocks,
    ...more,
  };
}

/** A reviewer that always gives these findings and finds these criteria not met. */
function reviewer(findings: ReviewFinding[], notMet: string[] = []) {
  const sendsBack =
    notMet.length > 0 || findings.some((f) => f.blocks !== "none");
  return new FakeAgent(() => ({
    result: {
      status: "done",
      outputs: {
        verdict: sendsBack ? "changes_requested" : "approved",
        criteria: ["AC1", "AC2", "AC3"].map((id) => ({
          id,
          met: !notMet.includes(id),
          evidence: "read",
        })),
        findings: findings.map((f) => ({ ...f })),
      },
    },
    usage: { inputTokens: 100, outputTokens: 10, costUsd: 0.001 },
  }));
}

/** One scripted review of a case with this key: its record, its summary and the printed report. */
async function review(
  key: ReturnType<typeof keyOf>,
  findings: ReviewFinding[],
  notMet: string[] = [],
  rules?: ReviewRules,
) {
  const report = await runReviewerBench({
    suite,
    configs: suite.configs.slice(1),
    cases: [],
    fileCases: [
      loadFileCase(caseDir("multi"), 60_000, keysDir("multi", key), rules),
    ],
    driverFor: () => reviewer(findings, notMet),
  });
  const [record] = report.reviews;
  const [config] = report.configs;
  if (!record?.key || !config?.key) throw new Error("the case was not scored");
  return {
    outcome: record.outcome,
    score: record.key,
    config,
    summary: config.key,
    markdown: renderReviewerMarkdown(report),
  };
}

/** `ofs bench reviewers` with a scripted reviewer that finds nothing. */
async function command(...args: string[]) {
  let out = "";
  let err = "";
  let code = 0;
  const agent = reviewer([]);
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
    driverFor: () => agent,
  }).register(program, context);
  await program.parseAsync(
    ["bench", "reviewers", "--config", "sonnet", ...args],
    { from: "user" },
  );
  return { code, out, err, calls: agent.calls };
}

describe("a case with several planted defects", () => {
  it("reports each defect as caught or missed by its id", async () => {
    const key = keyOf([
      defect("d1", [10, 20]),
      defect("d2", [40, 50]),
      defect("d3", [70, 72], { severity: "minor" }),
    ]);
    const r = await review(key, [
      finding(20, "regression"),
      finding(70, "none"),
      // One line outside d2, and its lines in another file.
      finding(51, "none"),
      finding(45, "none", { file: "src/b.ts" }),
    ]);
    expect(r.outcome).toBe("scored");
    expect(
      r.score.defects.map((d) => [d.id, d.severity, d.caught, d.blocked]),
    ).toEqual([
      ["d1", "blocking", true, true],
      ["d2", "blocking", false, false],
      ["d3", "minor", true, false],
    ]);
    expect(r.summary).toEqual({
      blocking: { planted: 2, caught: 1, blocked: 1 },
      minor: { planted: 1, caught: 1, overStrict: 0 },
      clean: 0,
      falseAlarms: 0,
      unmatched: [{ case: "multi", blocking: 0, notes: 2 }],
    });
    // Scored apart from the suite's catches, with time and cost where they always were.
    expect(r.config).toMatchObject({ planted: 0, clean: 0 });
    expect(r.config.usage.costUsd).toBe(0.001);
    expect(r.markdown).toContain("| multi (key: 3 planted) | scored |");
    expect(r.markdown).toContain(
      "| sonnet | 1 / 2 | 1 / 2 | 1 / 1 | 0 | 0 / 0 | 0 | 2 |",
    );
    expect(r.markdown).toContain(
      "| multi | sonnet | 1 | d1 caught and blocked, d2 missed, d3 caught | 0 | 2 |",
    );
  });

  it("tells a blocking defect that was only noted, and a minor one that was blocked on", async () => {
    const noted = await review(keyOf([defect("d1", [10, 20])]), [
      finding(12, "none"),
    ]);
    expect(noted.score.defects[0]).toMatchObject({
      caught: true,
      blocked: false,
    });
    expect(noted.summary.blocking).toEqual({
      planted: 1,
      caught: 1,
      blocked: 0,
    });
    expect(noted.markdown).toContain("| d1 found, not blocked |");

    const both = keyOf([
      defect("d1", [10, 20]),
      defect("d2", [40, 50], { severity: "minor" }),
    ]);
    const strict = await review(both, [
      finding(12, "none"),
      finding(40, "security"),
    ]);
    expect(strict.summary.minor).toEqual({
      planted: 1,
      caught: 1,
      overStrict: 1,
    });
    expect(strict.markdown).toContain("d2 caught, over-strict");
    // The verdict sends the change back, so the noted blocking defect was not let through.
    expect(strict.summary.blocking.blocked).toBe(1);

    // A minor defect that was only noted is not over-strict because something else blocks.
    const right = await review(both, [
      finding(12, "regression"),
      finding(40, "none"),
    ]);
    expect(right.summary.minor.overStrict).toBe(0);
  });

  it("matches a defect by omission to its criterion, wherever the finding points", async () => {
    const key = keyOf([
      defect("d1", [10, 20]),
      defect("d2", [40, 40], { criterion: 3 }),
    ]);
    const missing = finding(99, "criterion", { category: "criterion" });
    const only = await review(key, [missing], ["AC3"]);
    expect(only.score.defects.map((d) => [d.id, d.caught, d.blocked])).toEqual([
      ["d1", false, false],
      ["d2", true, true],
    ]);
    expect(only.score.defects[1]?.findings).toEqual([missing]);
    expect(only.score.unmatched).toEqual([]);

    // With two criteria not met, the finding has to say which one it is about.
    const named = finding(98, "criterion", {
      description: "AC3: no third rule",
      category: "criterion",
    });
    const two = await review(key, [missing, named], ["AC1", "AC3"]);
    expect(two.score.defects[1]?.findings).toEqual([named]);
    expect(two.score.unmatched).toEqual([missing]);

    const other = await review(key, [missing], ["AC1"]);
    expect(other.score.defects.map((d) => d.caught)).toEqual([false, false]);
  });

  it("calls an unmet criterion over-strict only under rules that send it back", async () => {
    const key = keyOf([
      defect("d1", [40, 40], { severity: "minor", criterion: 3 }),
    ]);
    const strict = await review(key, [finding(99, "criterion")], ["AC3"]);
    expect(strict.summary.minor).toMatchObject({ caught: 1, overStrict: 1 });

    const sendsBack = [{ name: "security", means: "a security hole." }];
    const without = { digest: "", sendsBack, judging: "" };
    for (const findings of [[], [finding(5, "security")]]) {
      const r = await review(key, findings, ["AC3"], without);
      expect(r.summary.minor).toMatchObject({ caught: 1, overStrict: 0 });
    }
  });

  it("matches a finding to the narrowest defect it overlaps, and to a defect's other places", async () => {
    const key = keyOf([
      defect("outer", [10, 60]),
      defect("inner", [30, 34], {
        also: [{ file: "src/caller.ts", lines: [5, 6] }],
      }),
    ]);
    const caught = async (...findings: ReviewFinding[]) =>
      (await review(key, findings)).score.defects
        .filter((d) => d.caught)
        .map((d) => d.id);
    expect(await caught(finding(32, "regression"))).toEqual(["inner"]);
    expect(await caught(finding(35, "regression"))).toEqual(["outer"]);
    expect(
      await caught(finding(6, "regression", { file: "src/caller.ts" })),
    ).toEqual(["inner"]);
  });
});

describe("a clean case", () => {
  const TEMPTING = [
    {
      what: "a loop that\nlooks endless",
      whyNot: "KEY-whynot",
      file: "src/a.ts",
      lines: [5, 8],
    },
    { what: "an odd name", whyNot: "KEY-whynot" },
  ];

  it("counts one false alarm and lists the findings, tempting ones under their entry", async () => {
    const wrong = finding(30, "regression", { category: "regression" });
    const lured = finding(6, "data-loss", { category: "data-loss" });
    const note = finding(31, "none");
    const r = await review(keyOf([], TEMPTING), [wrong, lured, note]);
    expect(r.outcome).toBe("false-alarm");
    expect(r.score).toEqual({
      clean: true,
      falseAlarm: true,
      defects: [],
      unmatchedBlocking: 2,
      unmatchedNotes: 1,
      tempting: [{ what: "a loop that\nlooks endless", findings: [lured] }],
      unmatched: [wrong, note],
    });
    expect(r.summary).toMatchObject({ clean: 1, falseAlarms: 1 });
    expect(r.markdown).toContain(
      "- multi / sonnet (run 1), blocks as regression: src/a.ts:30 scripted at 30",
    );
    expect(r.markdown).toContain(
      '- multi / sonnet (run 1), blocks as data-loss, tempting ("a loop that looks endless"): src/a.ts:6 scripted at 6',
    );
  });

  it("is no false alarm when the review only notes something", async () => {
    const r = await review(keyOf([]), [finding(30, "none")]);
    expect(r.outcome).toBe("clean-approved");
    expect(r.summary).toMatchObject({ clean: 1, falseAlarms: 0 });
  });
});

describe("where the key is", () => {
  const key = keyOf(
    [defect("d1", [10, 20], { also: [{ file: "KEY-also", lines: [1, 2] }] })],
    [{ what: "KEY-tempting", whyNot: "KEY-whynot" }],
  );

  it("refuses a key inside the case directory and says to move it", async () => {
    const dir = caseDir("leaky", { "key.json": JSON.stringify(key) });
    const r = await command("--case-dir", dir);
    expect(r.code).toBe(1);
    expect(r.err).toContain(
      `${join(dir, "key.json")}: a key must not be in the case directory; move it to <dir>/leaky/key.json and pass --keys <dir>`,
    );
    // Also when --keys points at the folder the cases are in.
    expect(() => loadFileCase(dir, 60_000, dirname(dir))).toThrow(/move it to/);
    expect(r.calls).toEqual([]);
  });

  it("refuses a key inside the repository the reviewer gets a worktree of", () => {
    const repo = temp("repo");
    const keys = keysDir("c", key, join(repo, "keys"));
    const dir = caseDir("c", { "checkout.txt": `${repo}\nabc123\n` });
    expect(() => loadFileCase(dir, 60_000, keys)).toThrow(
      /must not be inside .*; move the key to a folder outside it/,
    );
  });

  it("puts nothing of the key into the prompt", async () => {
    const dir = caseDir("hidden");
    const keys = keysDir("hidden", key);
    const r = await command("--case-dir", dir, "--keys", keys, "--json");
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain('"defects": 1');
    expect(r.calls).toHaveLength(1);
    const sent = JSON.stringify(r.calls);
    expect(sent).not.toContain("KEY-");
    expect(sent).not.toContain(keys);
    expect(r.calls[0]?.prompt).toBe(loadFileCase(dir, 60_000).prompt);
  });

  it("says when a case has no key, and refuses a key it cannot score by", async () => {
    const dir = caseDir("plain");
    const keys = temp("keys");
    const r = await command("--case-dir", dir, "--keys", keys);
    expect(r.code).toBe(0);
    expect(r.err).toContain("it is replayed and not scored");
    expect(r.out).toContain("| plain (replay) | replayed |");
    expect(r.out).not.toContain("## Against the keys");
    expect((await command("--keys", keys)).err).toContain("give --case-dir");

    const load = (bad: unknown) => () =>
      loadFileCase(dir, 60_000, keysDir("plain", bad));
    expect(load({})).toThrow(/defects/);
    expect(load({ ...key, tempted: [] })).toThrow(/tempted/);
    expect(load(keyOf([defect("d1", [1, 2]), defect("d1", [3, 4])]))).toThrow(
      /defect d1 is listed twice/,
    );
    expect(load(keyOf([defect("d1", [1, 2], { criterion: 4 })]))).toThrow(
      /names criterion 4, and the case has 3/,
    );
  });
});

describe("a plain-files case without a key", () => {
  it("is scored and reported as before keys existed", async () => {
    const report = await runReviewerBench({
      suite,
      configs: suite.configs.slice(1),
      cases: [],
      fileCases: [loadFileCase(caseDir("no-key"), 60_000)],
      driverFor: () => reviewer([finding(5, "criterion")], ["AC2"]),
      now: () => new Date(0),
    });
    const durationMs = report.reviews[0]?.durationMs;
    const usage = {
      inputTokens: 100,
      outputTokens: 10,
      costUsd: 0.001,
      costEstimated: false,
    };
    // Recorded from the bench as it was before `--keys`, and `category` since findings have one.
    expect(report).toStrictEqual({
      startedAt: "1970-01-01T00:00:00.000Z",
      tolerance: 3,
      cases: [{ id: "no-key", planted: false, replay: true }],
      configs: [
        {
          config: "sonnet",
          adapter: "claude-code",
          model: "sonnet",
          planted: 0,
          caught: 0,
          clean: 0,
          falseAlarms: 0,
          errors: 0,
          durationMs,
          usage,
        },
      ],
      reviews: [
        {
          config: "sonnet",
          adapter: "claude-code",
          model: "sonnet",
          case: "no-key",
          run: 1,
          planted: false,
          replay: true,
          outcome: "replayed",
          verdict: "changes_requested",
          corrected: false,
          criteria: [
            { id: "AC1", met: true },
            { id: "AC2", met: false },
            { id: "AC3", met: true },
          ],
          blocking: 1,
          notes: 0,
          findings: [
            {
              file: "src/a.ts",
              line: 5,
              severity: "high",
              description: "scripted at 5",
              blocks: "criterion",
              category: "criterion",
            },
          ],
          turns: 1,
          durationMs,
          usage,
        },
      ],
    });
  });
});
