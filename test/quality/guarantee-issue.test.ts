/**
 * The issue for a broken guarantee: the factory's poll must turn it into a task with criteria, it
 * must hold what a person needs to see the fault again, and it must not be opened twice.
 */
import { describe, expect, it } from "vitest";
import { itemsOf } from "../../factory/poll/issues.mjs";
import { alreadyAsked, FIX_LABEL } from "../../quality/fix-issue.ts";
import {
  type Finding,
  guaranteeIssue,
  parseGuaranteeReport,
  runAgain,
} from "../../quality/guarantee-issue.ts";
import { lastWords } from "../../stress/lib/report.mjs";
import { expectOutcomes } from "./outcomes.ts";

const RUN = "https://example.test/runs/1";
const SETTINGS = { OFS_STRESS_SEED: 77, OFS_STRESS_TASKS: 60 };
const STRESS: Finding = {
  id: "many-tasks",
  kind: "stress",
  status: "broken",
  says: "Many tasks run side by side.",
  measured: 26.4,
  limit: 240,
  unit: "s",
  message: `the command ended with exit code 1: ${lastWords(["t-1 ran `twice`"], SETTINGS)}`,
  command: "node stress/many-tasks.mjs",
};
const BUDGET: Finding = {
  id: "start-time",
  kind: "budget",
  status: "broken",
  says: "The command answers at once.",
  measured: 300,
  limit: 250,
  unit: "ms",
  message: "300 ms is over the limit of 250 ms.",
  command: "node scripts/startup-time.mjs",
};

describe("the issue for a broken guarantee", () => {
  const issue = guaranteeIssue(STRESS, RUN);

  it("becomes a task of the factory with its promise, its numbers, its seed and criteria", () => {
    const [item] = itemsOf([
      {
        number: 9,
        ...issue,
        html_url: "https://example.test/issues/9",
        author_association: "NONE",
        user: { login: "github-actions[bot]", type: "Bot" },
        labels: [{ name: FIX_LABEL }],
      },
    ]);
    for (const part of [
      STRESS.says,
      RUN,
      "t-1 ran  twice",
      "ran for 26.4 s; it may take 240 s",
      "OFS_STRESS_SEED=77 OFS_STRESS_TASKS=60 node guarantees/check.mjs --only many-tasks",
      // The method, which no criterion holds.
      "Run the command three times with the change",
      "a test that fails without the change",
      "gh workflow run guarantees.yml --ref <branch> -f only=many-tasks -f seed=77\n",
    ])
      expect(item?.request).toContain(part);
    expect(item?.criteria).toHaveLength(2);
    expectOutcomes(item?.criteria);
  });

  it("gives the number and the limit of a budget, which has no seed", () => {
    const { body } = guaranteeIssue(BUDGET, RUN);
    expect(body).toContain("Measured: 300 ms. The limit: 250 ms.");
    expect(body).toContain("--ref <branch> -f only=start-time\n");
    expect(runAgain(BUDGET)).toBe(
      "node guarantees/check.mjs --only start-time",
    );
  });

  it("is asked for once for each guarantee, whatever the run and the seed", () => {
    const later = guaranteeIssue({ ...STRESS, message: "other" }, "another");
    expect(alreadyAsked(later, [issue])).toBe(true);
    expect(alreadyAsked(guaranteeIssue(BUDGET, RUN), [issue])).toBe(false);
  });
});

describe("a report of the checker", () => {
  it("is read as the checker writes it, and refused when it is something else", () => {
    const text = JSON.stringify({
      version: 1,
      findings: [{ ...BUDGET, seconds: 1.2 }],
      errors: [],
    });
    expect(parseGuaranteeReport(text).findings).toEqual([BUDGET]);
    expect(() => parseGuaranteeReport("{}")).toThrow("version");
  });
});
