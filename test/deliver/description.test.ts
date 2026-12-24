/**
 * The description of a pull request (decision 251, docs/delivery.md): the sections and their
 * order, the ticket line, the key functions as links to their lines at the delivered commit, the
 * test plan's boxes, and the review section only when the factory asks for it, and last.
 */
import { describe, expect, it } from "vitest";
import {
  deliveryBody,
  type DeliveryDescription,
} from "../../src/deliver/description.js";
import { ticketLine } from "../../src/deliver/tracker.js";
import { namedTasks } from "../../src/runtime/found-work-git.js";

const COMMIT = "a".repeat(40);
const JIRA = {
  name: "Jira",
  url: "https://example.atlassian.net/browse/{key}",
};

function description(
  over: Partial<DeliveryDescription> = {},
): DeliveryDescription {
  return {
    taskId: "t-abc123",
    summary: "Adds greet() and its test.",
    approach: "Start at greet.js; the test covers the empty name.",
    keyFunctions: [
      { path: "src/greet.js", name: "greet", line: 12, why: "the greeting" },
    ],
    commit: COMMIT,
    testPlan: [
      { done: true, text: "check tests: `npm test` — passed, exit 0" },
    ],
    ...over,
  };
}

/** The headings of a body, in order. */
function headings(body: string): string[] {
  return [...body.matchAll(/^#+ .*$/gm)].map((m) => m[0]);
}

describe("the sections of a description", () => {
  it("are Summary, Approach with its key functions, and Test plan, in that order", () => {
    const body = deliveryBody(description());
    expect(headings(body)).toEqual([
      "## Summary",
      "## Approach",
      "### Key functions",
      "## Test plan",
    ]);
    expect(body).toContain("Adds greet() and its test.");
    const lines = body.trimEnd().split("\n");
    expect(lines.at(-3)).toContain(
      "Written by the ofs runtime for task t-abc123",
    );
    // The trailer a squash merge carries into the commit, by which the runner finds the task.
    expect(lines.slice(-2)).toEqual(["", "ofs-task: t-abc123"]);
    expect([...namedTasks(body)]).toEqual(["t-abc123"]);
  });

  it("hold the review section last, and only when the factory asks for one", () => {
    expect(headings(deliveryBody(description()))).not.toContain("## Review");
    const asked = deliveryBody(
      description({ review: ["Verdict: approved, after 2 review(s)."] }),
    );
    expect(headings(asked).at(-1)).toBe("## Review");
    expect(asked).toContain("Verdict: approved, after 2 review(s).");
    // Still before the footer, which ends every description.
    expect(asked.trimEnd().split("\n").at(-3)).toContain(
      "Written by the ofs runtime",
    );
  });

  it("say so when the runtime ran nothing on the delivered commit", () => {
    const body = deliveryBody(description({ testPlan: [] }));
    expect(body).toContain(
      "The runtime ran no check and proved no criterion on the delivered commit.",
    );
  });

  it("leave out Key functions when the stage named none", () => {
    expect(headings(deliveryBody(description({ keyFunctions: [] })))).toEqual([
      "## Summary",
      "## Approach",
      "## Test plan",
    ]);
  });
});

describe("the ticket line", () => {
  it("is there only when the task has a key, right after the summary", () => {
    const line = ticketLine("OFS-13", JIRA) ?? "";
    expect(line).toBe(
      "Jira: [OFS-13](https://example.atlassian.net/browse/OFS-13)",
    );
    const body = deliveryBody(description({ ticket: line }));
    expect(body.split("\n\n")[1]).toBe(line);
    expect(deliveryBody(description())).not.toContain("Jira:");
  });

  it("is text with no link when the factory declares no tracker", () => {
    expect(ticketLine("OFS-13", undefined)).toBe("Ticket: OFS-13");
  });

  it("is absent for a task with no key, and for a key the pattern refuses", () => {
    expect(ticketLine(undefined, JIRA)).toBeUndefined();
    expect(ticketLine("../../etc", JIRA)).toBeUndefined();
  });

  it("percent-encodes the key it puts into the address", () => {
    expect(ticketLine("OFS#13", JIRA)).toBe(
      "Jira: [OFS#13](https://example.atlassian.net/browse/OFS%2313)",
    );
  });
});

describe("a key function in the description", () => {
  it("is a link to its line at the delivered commit's full hash", () => {
    const body = deliveryBody(
      description({ repo: "github.com/example/demo-app" }),
    );
    expect(body).toContain(
      `- [src/greet.js:12](https://github.com/example/demo-app/blob/${COMMIT}/src/greet.js#L12) — greet: the greeting`,
    );
  });

  // The runtime never guesses a host: a remote that is a local path has none.
  it("is its place as text when the remote's URL is not a forge URL", () => {
    const body = deliveryBody(description());
    expect(body).toContain("- src/greet.js:12 — greet: the greeting");
    expect(body).not.toContain("](http");
  });

  it("escapes the name and the reason the agent wrote", () => {
    const body = deliveryBody(
      description({
        keyFunctions: [
          {
            path: "src/greet.js",
            name: "<b>greet</b>",
            line: 1,
            why: "see [here](https://evil.example) @octocat",
          },
        ],
      }),
    );
    expect(body).toContain(
      "- src/greet.js:1 — &lt;b&gt;greet&lt;/b&gt;: see &#91;here&#93;(https:&#47;&#47;evil.example) octocat",
    );
  });
});

describe("the boxes of the test plan", () => {
  it("are ticked only for a line the runtime marked done", () => {
    const body = deliveryBody(
      description({
        testPlan: [
          { done: true, text: "check tests: `npm test` — passed, exit 0" },
          { done: false, text: "c1 the bug is fixed — failed: exit 1" },
        ],
      }),
    );
    expect(body).toContain("- [x] check tests: `npm test` — passed, exit 0");
    expect(body).toContain("- [ ] c1 the bug is fixed — failed: exit 1");
  });
});
