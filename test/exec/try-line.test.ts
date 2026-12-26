// @module-tag data
/**
 * The line of what to try (docs/execution.md, "Marking a version done"): only a stage that changes
 * files is asked for it, and only where a person gives a mark; what is no line of text never
 * refuses the result it came with.
 */
import { describe, expect, it } from "vitest";
import type { StageSettings } from "../../src/exec/config.js";
import { parseStageReply } from "../../src/exec/protocol.js";
import { tryPrompt } from "../../src/exec/try-line.js";
import type { JsonObject } from "../../src/model/types.js";

const stage: StageSettings = {
  checks: [],
  maxAttempts: 1,
  maxVisits: 1,
  turn: { stallSeconds: 60 },
  session: "worker",
};
const withStates = (state: JsonObject): JsonObject => ({
  "x-ofs": { states: [{ name: "Done", ...state }] },
});

describe("what to try", () => {
  it("is asked of a stage that changes files, in a factory with a mark a person gives", () => {
    const person = withStates({ personMarks: ["tried"] });
    expect(tryPrompt(person, stage)).toContain('`"try": "');
    expect(tryPrompt(person, { ...stage, readOnly: true })).toBe("");
    expect(tryPrompt(withStates({ marks: ["checked"] }), stage)).toBe("");
    expect(tryPrompt({}, stage)).toBe("");
  });

  it.each([
    ["Open the menu\n on a phone", "Open the menu on a phone"],
    ["a".repeat(200), `${"a".repeat(119)}…`],
    ["  ", undefined],
    [{ open: "the menu" }, undefined],
  ])("%j is read as %j", (given, line) => {
    const result = { status: "done", outputs: { a: 1 }, try: given };
    const text = `\`\`\`ofs-result\n${JSON.stringify(result)}\n\`\`\``;
    expect(parseStageReply(text)).toEqual({
      ok: true,
      value: {
        status: "done",
        outputs: { a: 1 },
        ...(line !== undefined && { try: line }),
      },
    });
  });
});
