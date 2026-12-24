/**
 * The issue that asks for a fix of a slow test file: it must be one the factory's poll turns into
 * a task with criteria, and the same file must not be asked for twice.
 */
import { describe, expect, it } from "vitest";
import { itemsOf } from "../../factory/poll/issues.mjs";
import { alreadyAsked, FIX_LABEL } from "../../quality/fix-issue.ts";
import { fixIssue } from "../../quality/time-issue.ts";

const PIN = { job: "tests", margin: 0.25, fileSeconds: 32, totalSeconds: 100 };
const SLOW = { name: "test/exec/slow.test.ts", seconds: 33.72 };
const RUN = "https://example.test/runs/1";

describe("the issue for a file over its pin", () => {
  const issue = fixIssue("gate-linux", SLOW, PIN, RUN);

  it("becomes a task of the factory, with its criteria", () => {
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
    expect(item?.request).toContain(
      "`test/exec/slow.test.ts` took 33.7 s in the suite `gate-linux`, and one file may take 32 s",
    );
    expect(item?.request).toContain(RUN);
    expect(item?.criteria).toHaveLength(3);
  });

  it("is asked for once: another run's time and address do not make it another issue", () => {
    const later = fixIssue(
      "gate-linux",
      { ...SLOW, seconds: 40 },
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
