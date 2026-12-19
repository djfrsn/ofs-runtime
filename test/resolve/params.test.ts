import { describe, expect, it } from "vitest";
import type { Json } from "../../src/model/types.js";
import {
  checkParam,
  checkParams,
  ParamError,
  parsePrompt,
  PromptSyntaxError,
  renderPrompt,
} from "../../src/resolve/params.js";

const PROMPT = `Intro line.

<slot name="notes" description="Notes &quot;quoted&quot;.">
<default>
Default notes.
</default>
</slot>

- A list item:
  <choice name="mode" default="fast" description="Mode.">
  <when value="fast" description="Fast.">
  - go fast
  </when>
  <when value="careful" description="Careful.">
  - go carefully
  </when>
  <when value="silent" description="Nothing.">
  </when>
  </choice>
  <slot name="item_extra" description="Under the list item."/>

\`\`\`text
<slot name="not_a_param"/>
\`\`\`

<slot name="additional_instructions" description="Extra."/>
`;

describe("prompt parameters", () => {
  const parsed = parsePrompt(PROMPT);

  it("parses slots and choices, indented tags included, ignoring fenced code", () => {
    expect([...parsed.params.keys()]).toEqual([
      "notes",
      "mode",
      "item_extra",
      "additional_instructions",
    ]);
    expect(parsed.params.get("notes")).toEqual({
      kind: "slot",
      name: "notes",
      description: 'Notes "quoted".',
    });
    expect(parsed.params.get("mode")).toEqual({
      kind: "choice",
      name: "mode",
      description: "Mode.",
      values: ["fast", "careful", "silent"],
      default: "fast",
    });
  });

  it("renders defaults and removes every declaration tag", () => {
    expect(renderPrompt(parsed, new Map())).toBe(
      'Intro line.\n\nDefault notes.\n\n- A list item:\n  - go fast\n\n```text\n<slot name="not_a_param"/>\n```\n',
    );
  });

  it("renders values: a choice arm, text with the tag indentation, an empty arm, cleared text", () => {
    const values = checkParams(parsed, {
      mode: "careful",
      item_extra: { text: "line one\nline two" },
      notes: { text: "" },
      additional_instructions: "Be brief.",
    });
    expect(renderPrompt(parsed, values)).toBe(
      'Intro line.\n\n- A list item:\n  - go carefully\n  line one\n  line two\n\n```text\n<slot name="not_a_param"/>\n```\n\nBe brief.\n',
    );
    const silent = checkParams(parsed, { mode: "silent" });
    expect(renderPrompt(parsed, silent)).not.toContain("go fast");
  });

  it("rejects unknown parameters and unsupported values", () => {
    const codeOf = (name: string, value: Json): string => {
      try {
        checkParam(parsed, name, value);
        return "ok";
      } catch (err) {
        return err instanceof ParamError ? err.code : "other";
      }
    };
    expect(codeOf("colour", "blue")).toBe("extends/unknown-parameter");
    expect(codeOf("not_a_param", "x")).toBe("extends/unknown-parameter");
    expect(codeOf("mode", "reckless")).toBe("extends/unsupported-value");
    expect(codeOf("mode", { text: "fast" })).toBe("extends/unsupported-value");
    expect(codeOf("notes", 42)).toBe("extends/unsupported-value");
    expect(codeOf("notes", { text: "x", extra: 1 })).toBe(
      "extends/unsupported-value",
    );
    expect(codeOf("notes", "plain string supplies text")).toBe("ok");
  });

  it("reports malformed declarations", () => {
    const bad = [
      '<slot name="a">\n<default>\nx\n</slot>\n',
      '<slot name="a">\ntext outside default\n</slot>\n',
      '<choice name="c" default="z">\n<when value="a">\n</when>\n</choice>\n',
      '<choice name="c" default="a">\n</choice>\n',
      '<when value="a">\n</when>\n',
      "</slot>\n",
      '<slot description="no name"/>\n',
      '<slot name="a"/>\n<choice name="a" default="x">\n<when value="x">\n</when>\n</choice>\n',
    ];
    for (const text of bad)
      expect(() => parsePrompt(text), text).toThrow(PromptSyntaxError);
  });

  it("a prompt without declarations renders unchanged (plus one final newline)", () => {
    const p = parsePrompt(
      "Just text.\nWith <b>inline</b> tags and <slot> in prose.",
    );
    expect(p.params.size).toBe(0);
    expect(renderPrompt(p, new Map())).toBe(
      "Just text.\nWith <b>inline</b> tags and <slot> in prose.\n",
    );
  });
});
