import type { Diagnostic, JsonObject } from "../model/types.js";
import { diag } from "./codes.js";
import { parseYamlMapping } from "./yaml.js";

const FENCE = /^---[ \t]*$/;

export interface MarkdownDocument {
  data: JsonObject;
  body: string;
}

/**
 * Splits a Markdown resource file (§3) into its frontmatter mapping and raw body.
 * `text` must already have LF line endings.
 */
export function parseMarkdownWithFrontmatter(
  text: string,
  file: string,
  diagnostics: Diagnostic[],
): MarkdownDocument | undefined {
  const lines = text.split("\n");
  if (!FENCE.test(lines[0] ?? "")) {
    diagnostics.push(
      diag(
        "frontmatter/missing-open",
        "must begin with a `---` frontmatter fence",
        { file },
      ),
    );
    return undefined;
  }
  const close = lines.findIndex((line, i) => i > 0 && FENCE.test(line));
  if (close === -1) {
    diagnostics.push(
      diag(
        "frontmatter/missing-close",
        "has no closing `---` frontmatter fence",
        { file },
      ),
    );
    return undefined;
  }
  const yamlText = lines.slice(1, close).join("\n");
  const body = lines.slice(close + 1).join("\n");
  const data = parseYamlMapping(
    yamlText,
    { file, emptyIsObject: true, lineOffset: 1 },
    diagnostics,
  );
  if (data === undefined) return undefined;
  return { data, body };
}
