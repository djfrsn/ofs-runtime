/**
 * The description of the pull request (docs/delivery.md): the summary of the delivering stage,
 * escaped so that text an agent wrote holds no HTML tag and no mention of a person, and one
 * footer line that says the runtime wrote it.
 */
import { describe, expect, it } from "vitest";
import {
  deliveryBody,
  deliveryTitle,
  escapeForDescription,
} from "../../src/deliver/body.js";
import {
  DELIVER_SUMMARY_MAX,
  DELIVER_TITLE_MAX,
} from "../../src/deliver/settings.js";

/** A bell and an escape, built rather than written, so this file holds no control character. */
const BELL = String.fromCharCode(7);
const ESCAPE = String.fromCharCode(27);

describe("the body of a delivered pull request", () => {
  it("is the summary and one footer line with the task id", () => {
    const body = deliveryBody({
      taskId: "t-abc123",
      summary: "Adds the greeting and its test.",
    });
    expect(body).toBe(
      "Adds the greeting and its test.\n\nWritten by the ofs runtime for task t-abc123; the summary above is the delivering stage's own.\n",
    );
  });

  it("holds no HTML tag", () => {
    const body = deliveryBody({
      taskId: "t-1",
      summary: '<img src=x onerror="alert(1)"> and <b>bold</b>',
    });
    expect(body).not.toContain("<");
    expect(body).not.toContain(">");
    expect(body).toContain("&lt;img src=x");
    expect(body).toContain("&lt;b&gt;bold&lt;/b&gt;");
  });

  it("notifies nobody: a mention loses its at-sign", () => {
    expect(escapeForDescription("thanks @octocat and @a-user")).toBe(
      "thanks octocat and a-user",
    );
    expect(escapeForDescription("@first at the start")).toBe(
      "first at the start",
    );
    // An address is not a mention: the at-sign does not start a word.
    expect(escapeForDescription("write to team@example.com")).toBe(
      "write to team@example.com",
    );
  });

  it("drops control characters but keeps line breaks and tabs", () => {
    const escaped = escapeForDescription(
      `one\r\ntwo${BELL}\tthree${ESCAPE}[31mred`,
    );
    expect(escaped).toBe("one\ntwo\tthree[31mred");
  });

  it("cuts a summary and a title at their limits", () => {
    const long = "x".repeat(DELIVER_SUMMARY_MAX + 500);
    expect(escapeForDescription(long)).toHaveLength(DELIVER_SUMMARY_MAX);
    expect(deliveryTitle("y".repeat(DELIVER_TITLE_MAX + 5))).toHaveLength(
      DELIVER_TITLE_MAX,
    );
  });

  it("makes the title one line without a mention", () => {
    expect(deliveryTitle("  Add the\n greeting  for @octocat ")).toBe(
      "Add the greeting for octocat",
    );
  });
});
