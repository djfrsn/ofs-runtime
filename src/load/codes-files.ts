/**
 * Diagnostic codes of the factory layout, file parsing and JSON Schema validation.
 * Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const FILE_CODES = {
  // --- layout and files (§2, §3) -------------------------------------------
  "layout/missing-factory": {
    section: "§2",
    by: "parser",
    severity: "error",
    summary: "No regular `factory.yaml` at the factory root.",
  },
  "layout/missing-resource-file": {
    section: "§2",
    by: "parser",
    severity: "warning",
    summary:
      "A resource directory (`workers/<name>/`, `automations/<name>/`, `scorers/<slug>/`, `benchmarks/<slug>/`) lacks its definition file; it is ignored.",
  },
  "layout/unexpected-entry": {
    section: "§2",
    by: "parser",
    severity: "warning",
    summary:
      "An entry in a resource folder does not match the layout (for example `runners/x.yml`); it is ignored.",
  },
  "file/symlink": {
    section: "§2",
    by: "parser",
    severity: "error",
    summary:
      "A symlink where a factory file or directory is expected. Symlinks are never followed (a warning inside `skills/` trees).",
  },
  "file/not-a-file": {
    section: "§2",
    by: "parser",
    severity: "error",
    summary: "A factory file path exists but is not a regular file.",
  },
  "file/read-error": {
    section: "§2",
    by: "parser",
    severity: "error",
    summary: "A factory file or directory could not be read.",
  },
  "file/encoding": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "A factory file is not valid UTF-8.",
  },
  "yaml/syntax": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "YAML syntax error.",
  },
  "yaml/warning": {
    section: "§3",
    by: "parser",
    severity: "warning",
    summary: "The YAML parser reported a warning (for example an unknown tag).",
  },
  "yaml/duplicate-key": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "Duplicate mapping key.",
  },
  "yaml/multiple-documents": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "A YAML file or frontmatter holds more than one document.",
  },
  "yaml/not-mapping": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary:
      "The document is not a single mapping (empty YAML files included).",
  },
  "yaml/unsupported-value": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary:
      "A value that has no JSON equivalent (binary, non-finite number, ...).",
  },
  "frontmatter/missing-open": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "A Markdown resource file does not begin with a `---` fence.",
  },
  "frontmatter/missing-close": {
    section: "§3",
    by: "parser",
    severity: "error",
    summary: "A Markdown resource file has no closing `---` fence.",
  },

  // --- JSON Schema (vendored OFS schemas and schemas/x-ofs.schema.json) -----
  "schema/required": {
    section: "§1, §5",
    by: "schema",
    severity: "error",
    summary: "A required property is missing.",
  },
  "schema/unknown-property": {
    section: "§1",
    by: "schema",
    severity: "error",
    summary:
      "A property that the schema does not define (and that is not `x-` prefixed).",
  },
  "schema/forbidden-property": {
    section: "§4, §5",
    by: "schema",
    severity: "error",
    summary:
      "A property that is not allowed in this combination (for example `worker` next to `extends`).",
  },
  "schema/type": {
    section: "§1, §5",
    by: "schema",
    severity: "error",
    summary: "Wrong JSON type.",
  },
  "schema/const": {
    section: "§1",
    by: "schema",
    severity: "error",
    summary:
      'Value must equal a constant (for example `schemaVersion: "0.2.0"`).',
  },
  "schema/enum": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "Value is not one of the allowed values.",
  },
  "schema/pattern": {
    section: "§4.1, §5",
    by: "schema",
    severity: "error",
    summary:
      "String does not match the required pattern (blank strings, shared references, cron, commit SHAs, ...).",
  },
  "schema/min-length": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "String is empty.",
  },
  "schema/min-items": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "List is too short (for example an automation without triggers).",
  },
  "schema/unique-items": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "List holds duplicate items.",
  },
  "schema/min-properties": {
    section: "§5.3",
    by: "schema",
    severity: "error",
    summary: "Map is empty (for example `stages: {}`).",
  },
  "schema/minimum": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "Number below the allowed minimum.",
  },
  "schema/maximum": {
    section: "§5",
    by: "schema",
    severity: "error",
    summary: "Number above the allowed maximum.",
  },
  "schema/one-of": {
    section: "§4, §5",
    by: "schema",
    severity: "error",
    summary:
      "Value matches none, or more than one, of the allowed forms (for example a scorer with two targets).",
  },
  "schema/any-of": {
    section: "§4",
    by: "schema",
    severity: "error",
    summary:
      "Value matches none of the allowed forms (for example an empty `harness` override).",
  },
  "schema/not": {
    section: "§4, §5",
    by: "schema",
    severity: "error",
    summary:
      "A forbidden combination (for example `model` and `harness` together).",
  },
  "schema/dependent-required": {
    section: "§5.2",
    by: "schema",
    severity: "error",
    summary: "A property requires another one (`params` requires `extends`).",
  },
  "schema/property-name": {
    section: "§5.3",
    by: "schema",
    severity: "error",
    summary:
      "Invalid map key (for example a stage named `end` or containing `/`).",
  },
} as const satisfies Record<string, CodeInfo>;
