/**
 * The issues that ask for a fix of a slow test file or suite: each must be one the factory's poll
 * turns into a task with criteria, and the same thing must not be asked for twice.
 */
import { describe, expect, it } from "vitest";
import { itemsOf } from "../../factory/poll/issues.mjs";
import { alreadyAsked, FIX_LABEL } from "../../quality/fix-issue.ts";
import { fixIssue, suiteIssue } from "../../quality/time-issue.ts";
import { expectOutcomes } from "./outcomes.ts";

const PIN = { job: "tests", margin: 0.25, fileSeconds: 32, totalSeconds: 100 };
const RUN = "https://example.test/runs/1";
/** What one run says of a median. */
const took = (seconds: number) => ({
  median: seconds,
  lowest: seconds - 1,
  highest: seconds + 1,
  runs: [{ url: RUN, started: "2026-01-01T00:00:00Z", seconds }],
});
const SLOW = { name: "test/exec/slow.test.ts", took: took(33.72) };

/** What the factory's poll makes of the issue: the request, and the criteria apart from it. */
function polled(issue: { title: string; body: string }) {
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
  return item;
}

describe("the issue for a file over its pin", () => {
  const issue = fixIssue("gate-linux", SLOW, PIN, RUN);

  it("becomes a task of the factory, with its criteria", () => {
    const item = polled(issue);
    expect(item?.request).toContain(
      "In the suite `gate-linux` the test file `test/exec/slow.test.ts` took 33.7 s, the median of 1 runs of main (lowest 32.7 s, highest 34.7 s), and one file may take 32 s",
    );
    expect(item?.request).toContain(RUN);
    expect(item?.criteria).toHaveLength(3);
  });

  it("has outcomes as criteria, against the limit the forge reports, and the method in its text", () => {
    const item = polled(issue);
    expectOutcomes(item?.criteria);
    expect(item?.criteria?.[0]).toContain("longer than the 32 s");
    expect(item?.request).toContain("compare on one machine");
    expect(item?.request).toContain('"Test time, gate-linux"');
    expect(item?.request).not.toContain("gh workflow run");
  });

  it("says how the forge is asked for the browser suite, which no pull request runs", () => {
    const item = polled(fixIssue("browser", SLOW, PIN, RUN));
    expectOutcomes(item?.criteria);
    expect(item?.request).toContain(
      "gh workflow run browser.yml --ref <branch>",
    );
  });

  it("is asked for once: another run's time and address do not make it another issue", () => {
    const later = fixIssue(
      "gate-linux",
      { ...SLOW, took: took(40) },
      PIN,
      "other",
    );
    expect(alreadyAsked(later, [issue])).toBe(true);
    expect(
      alreadyAsked(fixIssue("gate-windows", SLOW, PIN, RUN), [issue]),
    ).toBe(false);
    expect(alreadyAsked(issue, [])).toBe(false);
  });
});

describe("the issue for a suite over its budget", () => {
  const total = took(1225.3);
  const slow = ["   26.9 s  test/a.test.ts", "   24.5 s  test/b.test.ts"];
  const files = { slow, worked: [] };
  const issue = suiteIssue("gate-linux", total, files, PIN, RUN);

  it("becomes a task of the factory that names the slowest files", () => {
    const item = polled(issue);
    expect(item?.request).toContain(
      "1225.3 s, the median of 1 runs of main (lowest 1224.3 s, highest 1226.3 s), pinned 100 s",
    );
    expect(item?.request).toContain(slow.join("\n"));
    expect(item?.criteria).toHaveLength(3);
  });

  it("has outcomes as criteria, against the budget the forge reports, and the method in its text", () => {
    const item = polled(issue);
    expectOutcomes(item?.criteria);
    expect(item?.criteria?.[0]).toContain("the budget of 100 s");
    expect(item?.request).toContain("compare on one machine");
    expect(item?.request).toContain("at least a tenth of the budget");
    expect(item?.request).toContain('"Test time, gate-linux"');
  });

  it("is asked for once for each suite, beside the issue for a file", () => {
    const later = suiteIssue("gate-linux", took(1300), files, PIN, "other");
    expect(alreadyAsked(later, [issue])).toBe(true);
    const windows = suiteIssue("gate-windows", total, files, PIN, RUN);
    expect(alreadyAsked(windows, [issue])).toBe(false);
    expect(alreadyAsked(issue, [fixIssue("gate-linux", SLOW, PIN, RUN)])).toBe(
      false,
    );
  });
});
