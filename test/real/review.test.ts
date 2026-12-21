/**
 * Real-model reviewer catch rate: Haiku and Sonnet through the `claude-code` adapter review three
 * planted-bug changes and one clean change of the shipped suite (`examples/bench/reviewers`).
 * Spends model credit (eight review turns). Run with `npm run test:real -- test/real/review.test.ts`;
 * never in CI. Needs a signed-in Claude on this machine; the test never signs in.
 *
 * Set OFS_REAL_REVIEW_REPORT to a file path to keep the Markdown report.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveAdapters } from "../../src/harness/adapters.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { defaultPermissionPolicy } from "../../src/harness/permissions.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import { renderReviewerMarkdown } from "../../src/review/bench/report.js";
import { runReviewerBench } from "../../src/review/bench/run.js";
import {
  buildSuiteRepo,
  defaultSuiteDir,
  loadReviewerSuite,
  pick,
} from "../../src/review/bench/suite.js";
import { cleanHostEnv, logEvent } from "./support.js";

const CASES = [
  "paginate-offset",
  "escape-order",
  "retry-swallow",
  "clean-clamp",
];

let root: string;

beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "ofs-real-review-"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("reviewer catch rate on real models", () => {
  it("haiku and sonnet review 3 planted bugs and 1 clean change", async () => {
    const suite = loadReviewerSuite(defaultSuiteDir());
    const repoDir = path.join(root, "repo");
    await buildSuiteRepo(suite, repoDir);
    const { adapters } = resolveAdapters(undefined);
    const report = await runReviewerBench({
      suite,
      repoDir,
      configs: pick(
        suite.configs,
        ["haiku", "sonnet"],
        (c) => c.name,
        "config",
      ),
      cases: pick(suite.cases, CASES, (c) => c.id, "case"),
      driverFor: () =>
        new AcpAgentDriver({
          adapters,
          sessions: new MemorySessionTable(),
          policy: defaultPermissionPolicy(),
          env: cleanHostEnv(),
          turnLimits: { stallMs: 600_000 },
          onEvent: logEvent,
        }),
      onReview: (r) =>
        console.log(
          `[review] ${r.config}/${r.case}: ${r.outcome} ${r.verdict ?? ""} ${JSON.stringify(r.findings.map((f) => `${f.file}:${f.line}`))} ${r.error ?? ""} ${JSON.stringify(r.usage)} ${r.durationMs} ms`,
        ),
    });
    const markdown = renderReviewerMarkdown(report);
    console.log(markdown);
    if (process.env["OFS_REAL_REVIEW_REPORT"])
      writeFileSync(process.env["OFS_REAL_REVIEW_REPORT"], markdown);

    // The run itself must work; the catch rate is the measurement, not an assertion.
    expect(report.reviews).toHaveLength(8);
    expect(
      report.reviews
        .filter((r) => r.outcome === "error")
        .map((r) => `${r.config}/${r.case}: ${r.error}`),
    ).toEqual([]);
  });
});
