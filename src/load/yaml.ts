import { parseAllDocuments, type YAMLError } from "yaml";
import type { Diagnostic, JsonObject } from "../model/types.js";
import { diag } from "./codes.js";
import { isObject } from "./json.js";

export interface ParseYamlOptions {
  file: string;
  /** Treat an empty document as `{}` (frontmatter) instead of an error (YAML files). */
  emptyIsObject: boolean;
  /** Added to reported line numbers (frontmatter starts after the opening fence). */
  lineOffset?: number;
}

function where(err: YAMLError, lineOffset: number): string {
  const pos = err.linePos?.[0];
  return pos ? ` (line ${pos.line + lineOffset}, column ${pos.col})` : "";
}

function firstLine(message: string): string {
  return (message.split("\n")[0] ?? message).replace(
    / at line \d+, column \d+:?$/,
    "",
  );
}

/** Checks that a parsed value is plain JSON; returns the pointer of the first offending value. */
function findNonJson(value: unknown, at: string): string | undefined {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return undefined;
  if (typeof value === "number") return Number.isFinite(value) ? undefined : at;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findNonJson(value[i], `${at}/${i}`);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    for (const [k, v] of Object.entries(value)) {
      const found = findNonJson(
        v,
        `${at}/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`,
      );
      if (found !== undefined) return found;
    }
    return undefined;
  }
  return at;
}

/**
 * Reports the errors and warnings of parsed YAML documents; returns whether any of them
 * had an error.
 */
function reportDocumentProblems(
  docs: readonly { errors: YAMLError[]; warnings: YAMLError[] }[],
  file: string,
  lineOffset: number,
  diagnostics: Diagnostic[],
): boolean {
  let failed = false;
  for (const doc of docs) {
    for (const err of doc.errors) {
      const code =
        err.code === "DUPLICATE_KEY" ? "yaml/duplicate-key" : "yaml/syntax";
      diagnostics.push(
        diag(code, firstLine(err.message) + where(err, lineOffset), { file }),
      );
      failed = true;
    }
    for (const warning of doc.warnings) {
      diagnostics.push(
        diag(
          "yaml/warning",
          firstLine(warning.message) + where(warning, lineOffset),
          { file },
        ),
      );
    }
  }
  return failed;
}

/** How many texts are remembered: a factory has some tens of files. */
const REMEMBERED = 256;

/**
 * The mappings of the texts parsed last, by text, for a factory is read again and again and mostly
 * as it was. Only a text without an error or a warning is here: those name the file.
 */
const parsed = new Map<string, JsonObject>();

function remember(text: string, value: JsonObject): void {
  const [oldest] = parsed.keys();
  if (parsed.size >= REMEMBERED && oldest !== undefined) parsed.delete(oldest);
  parsed.set(text, structuredClone(value));
}

/**
 * Parses YAML text that must hold exactly one mapping. Never throws for malformed input. The
 * mapping is the caller's own: to change it changes no other one of the same text.
 */
export function parseYamlMapping(
  text: string,
  options: ParseYamlOptions,
  diagnostics: Diagnostic[],
): JsonObject | undefined {
  const { file, emptyIsObject } = options;
  const lineOffset = options.lineOffset ?? 0;
  const known = parsed.get(text);
  if (known !== undefined) return structuredClone(known);
  const docs = parseAllDocuments(text, {
    uniqueKeys: true,
    prettyErrors: true,
    version: "1.2",
  });
  const list = Array.isArray(docs) ? docs : [];
  if (reportDocumentProblems(list, file, lineOffset, diagnostics))
    return undefined;
  if (list.length > 1) {
    diagnostics.push(
      diag(
        "yaml/multiple-documents",
        `holds ${list.length} YAML documents; expected one mapping`,
        { file },
      ),
    );
    return undefined;
  }
  const doc = list[0];
  if (doc === undefined || doc.contents === null) {
    if (emptyIsObject) return {};
    diagnostics.push(
      diag("yaml/not-mapping", "is empty; expected a mapping", { file }),
    );
    return undefined;
  }
  let value: unknown;
  try {
    value = doc.toJS({ maxAliasCount: 1000 });
  } catch (err) {
    diagnostics.push(
      diag(
        "yaml/syntax",
        err instanceof Error ? firstLine(err.message) : "cannot convert YAML",
        { file },
      ),
    );
    return undefined;
  }
  if (!isObject(value)) {
    diagnostics.push(
      diag(
        "yaml/not-mapping",
        `top level is ${Array.isArray(value) ? "a sequence" : "a scalar"}; expected a mapping`,
        { file },
      ),
    );
    return undefined;
  }
  const bad = findNonJson(value, "");
  if (bad !== undefined) {
    diagnostics.push(
      diag("yaml/unsupported-value", "value has no JSON equivalent", {
        file,
        pointer: bad,
      }),
    );
    return undefined;
  }
  if (doc.warnings.length === 0) remember(text, value);
  return value;
}
