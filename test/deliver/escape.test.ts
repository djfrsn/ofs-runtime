// @module-tag protection
/**
 * What text an agent wrote may be in the description of a pull request (docs/delivery.md): it
 * cannot open or close a section, write a heading, forge a checkbox, make a link, carry an HTML
 * tag or notify a person. Each of those is given to the escaper here and looked at afterwards.
 */
import { describe, expect, it } from "vitest";
import {
  codeSpan,
  deliveryTitle,
  escapeAsCutLine,
  escapeAsLine,
  escapeForDescription,
} from "../../src/deliver/escape.js";
import {
  DELIVER_SUMMARY_MAX,
  DELIVER_TITLE_MAX,
} from "../../src/deliver/settings.js";

/** A bell and an escape, built rather than written, so this file holds no control character. */
const BELL = String.fromCharCode(7);
const ESCAPE = String.fromCharCode(27);

const escape = (text: string) =>
  escapeForDescription(text, DELIVER_SUMMARY_MAX);

describe("text of an agent in a description", () => {
  it("writes no heading, so it cannot open or close a section", () => {
    const escaped = escape("## Test plan\n# Summary\nplain");
    expect(escaped).not.toMatch(/^#/m);
    expect(escaped).toBe("&#35;# Test plan\n&#35; Summary\nplain");
  });

  it("writes no checkbox", () => {
    const escaped = escape("- [x] the suite passes\n1. [ ] not done");
    expect(escaped).not.toContain("[x]");
    expect(escaped).not.toContain("[ ]");
    expect(escaped).toContain("- &#91;x&#93; the suite passes");
  });

  it("writes no link, and no bare address a renderer would turn into one", () => {
    const escaped = escape("see [the docs](https://evil.example/pay)");
    expect(escaped).not.toContain("](");
    expect(escaped).toContain(
      "&#91;the docs&#93;(https:&#47;&#47;evil.example/pay)",
    );
    // A renderer links a bare address and a host that starts with www. by itself.
    expect(escape("go to www.evil.example")).toBe("go to www&#46;evil.example");
    expect(escape("ftp://evil.example/x")).toBe("ftp:&#47;&#47;evil.example/x");
  });

  it("writes no HTML tag", () => {
    const escaped = escape('<img src=x onerror="alert(1)"> and <b>bold</b>');
    expect(escaped).not.toContain("<");
    expect(escaped).not.toContain(">");
    expect(escaped).toContain("&lt;b&gt;bold&lt;/b&gt;");
  });

  it("notifies nobody: a mention loses its at-sign", () => {
    expect(escape("thanks @octocat and @a-user")).toBe(
      "thanks octocat and a-user",
    );
    expect(escape("@first at the start")).toBe("first at the start");
    // An address is not a mention: the at-sign does not start a word.
    expect(escape("write to team@example.com")).toBe(
      "write to team@example.com",
    );
  });

  it("opens no fenced block and writes no break or underline", () => {
    // A fence left open would make every section after it code.
    expect(escape("```\nnot code")).toBe("&#96;``\nnot code");
    expect(escape("Summary\n===")).toBe("Summary\n&#61;==");
    // One character is enough of an underline to make the line above a heading.
    expect(escape("Summary\n=")).toBe("Summary\n&#61;");
    expect(escape("Test plan\n--  ")).toBe("Test plan\n&#45;-");
    expect(escape("one\n---\ntwo")).toBe("one\n&#45;--\ntwo");
    // A list of short points is what the approach is for, so a bullet stays a bullet.
    expect(escape("- start at deliver.ts\n- then pr.ts")).toBe(
      "- start at deliver.ts\n- then pr.ts",
    );
  });

  it("drops control characters but keeps line breaks and tabs", () => {
    const escaped = escape(`one\r\ntwo${BELL}\tthree${ESCAPE}[31mred`);
    expect(escaped).toBe("one\ntwo\tthree&#91;31mred");
  });

  it("keeps at most the limit of what the agent wrote", () => {
    const long = "x".repeat(DELIVER_SUMMARY_MAX + 500);
    expect(escape(long)).toHaveLength(DELIVER_SUMMARY_MAX);
  });

  it("makes one line of a finding or a reason", () => {
    expect(escapeAsLine("two\nlines\tand  spaces", 100)).toBe(
      "two lines and spaces",
    );
  });

  it("marks a line it cut, and only a line it cut", () => {
    expect(escapeAsCutLine("two\nlines  of a finding", 100)).toBe(
      "two lines of a finding",
    );
    expect(escapeAsCutLine("x".repeat(100), 100)).toBe("x".repeat(100));
    expect(escapeAsCutLine(`${"x".repeat(100)} and more`, 100)).toBe(
      `${"x".repeat(100)}…`,
    );
    // The limit counts what the agent wrote, not the entities the escaping writes for it.
    expect(escapeAsCutLine("<<<<", 4)).toBe("&lt;&lt;&lt;&lt;");
  });
});

describe("the title of a delivered pull request", () => {
  it("is one line without a mention, cut at its limit", () => {
    expect(deliveryTitle("  Add the\n greeting  for @octocat ", 120)).toBe(
      "Add the greeting for octocat",
    );
    expect(
      deliveryTitle("y".repeat(DELIVER_TITLE_MAX + 5), DELIVER_TITLE_MAX),
    ).toHaveLength(DELIVER_TITLE_MAX);
  });
});

describe("a code span of the runtime's own text", () => {
  it("cannot be ended by a backtick in it", () => {
    expect(codeSpan("npm test `whoami`")).toBe("`npm test 'whoami'`");
  });
});
