/**
 * Runs each check and gives its findings in one form. Every check here is a tool that already
 * exists (the linter, the compiler, the unused-code check) or a count over the source text. A
 * check that produces no report at all is an error, never an empty result.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Finding } from "./pins.ts";
import { toolCommand, toolEnvironment } from "./tools.ts";

/** The checks, in the order they run. */
export const CHECKS = [
  "lint",
  "lint-types",
  "types",
  "unused",
  "escapes",
  "assertions",
] as const;
export type Check = (typeof CHECKS)[number];

const LINT_PATHS = ["src", "test", "scripts", "stress", "quality"];
const SOURCE_PATTERN = /\.(ts|mts|mjs|js)$/;
const SAFETY_RULE = "anti-slop(require-safety-comment-for-type-assertion)";
/** A comment that switches a check off for a line, a block or a file. */
const ESCAPE_PATTERN =
  /(?:oxlint|eslint|biome)-(?:disable|ignore)|@ts-(?:ignore|expect-error|nocheck)/g;
const SAFETY_PATTERN = /SAFETY:/g;

function run(name: string, toolArgs: readonly string[]): string {
  const { command, args } = toolCommand(name, toolArgs);
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env: toolEnvironment(),
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error !== undefined) throw result.error;
  return result.stdout;
}

function relative(file: string): string {
  const root = `${process.cwd().replaceAll("\\", "/")}/`;
  const path = file.replaceAll("\\", "/");
  return path.startsWith(root) ? path.slice(root.length) : path;
}

const LintReport = z.object({
  diagnostics: z.array(
    z.object({
      code: z.string().optional(),
      filename: z.string(),
      message: z.string(),
      severity: z.string(),
      labels: z
        .array(z.object({ span: z.object({ line: z.number() }) }))
        .optional(),
    }),
  ),
});

function lintFindings(check: Check, args: readonly string[]): Finding[] {
  const output = run("oxlint", [
    ...args,
    "--ignore-pattern",
    "quality/fixtures/**",
    "--format",
    "json",
    ...LINT_PATHS,
  ]);
  if (output.trim() === "") {
    throw new Error(`${check}: the linter gave no report`);
  }
  const report = LintReport.parse(JSON.parse(output));
  return report.diagnostics
    .filter((diagnostic) => diagnostic.severity === "error")
    .map((diagnostic) => ({
      check,
      file: relative(diagnostic.filename),
      rule: diagnostic.code ?? "(no rule)",
      detail: `line ${diagnostic.labels?.[0]?.span.line ?? "?"}: ${diagnostic.message}`,
    }));
}

function lint(): Finding[] {
  return lintFindings("lint", ["--config", ".oxlintrc.json"]);
}

function lintTypes(): Finding[] {
  return lintFindings("lint-types", [
    "--type-aware",
    "--config",
    ".oxlintrc.type-aware.json",
  ]);
}

const COMPILER_LINE = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/;

function types(): Finding[] {
  const output = run("tsc", [
    "--project",
    "tsconfig.strict.json",
    "--noEmit",
    "--pretty",
    "false",
  ]);
  const findings: Finding[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = COMPILER_LINE.exec(line);
    if (match === null) continue;
    const [, file = "", lineNumber = "?", rule = "", message = ""] = match;
    findings.push({
      check: "types",
      file: relative(file),
      rule,
      detail: `line ${lineNumber}: ${message}`,
    });
  }
  return findings;
}

const UnusedItem = z.object({ name: z.string() });
const UnusedReport = z.object({
  issues: z.array(
    z.object({
      file: z.string(),
      files: z.union([z.boolean(), z.array(UnusedItem)]).optional(),
      dependencies: z.array(UnusedItem).optional(),
      devDependencies: z.array(UnusedItem).optional(),
      exports: z.array(UnusedItem).optional(),
      types: z.array(UnusedItem).optional(),
      duplicates: z.array(z.array(UnusedItem)).optional(),
      unlisted: z.array(UnusedItem).optional(),
      unresolved: z.array(UnusedItem).optional(),
      binaries: z.array(UnusedItem).optional(),
      enumMembers: z.array(UnusedItem).optional(),
    }),
  ),
});

function unused(): Finding[] {
  const output = run("knip", ["--no-progress", "--reporter", "json"]);
  if (output.trim() === "") {
    throw new Error("unused: the unused-code check gave no report");
  }
  const report = UnusedReport.parse(JSON.parse(output));
  const findings: Finding[] = [];
  for (const issue of report.issues) {
    const file = relative(issue.file);
    const add = (rule: string, names: readonly string[]): void => {
      for (const name of names) {
        findings.push({ check: "unused", file, rule, detail: name });
      }
    };
    if (issue.files === true) add("file", [file]);
    add(
      "dependency",
      (issue.dependencies ?? []).map((item) => item.name),
    );
    add(
      "dev dependency",
      (issue.devDependencies ?? []).map((item) => item.name),
    );
    add(
      "export",
      (issue.exports ?? []).map((item) => item.name),
    );
    add(
      "exported type",
      (issue.types ?? []).map((item) => item.name),
    );
    add(
      "duplicate export",
      (issue.duplicates ?? []).map((group) =>
        group.map((item) => item.name).join(" and "),
      ),
    );
    add(
      "unlisted dependency",
      (issue.unlisted ?? []).map((item) => item.name),
    );
    add(
      "unresolved import",
      (issue.unresolved ?? []).map((item) => item.name),
    );
    add(
      "unlisted binary",
      (issue.binaries ?? []).map((item) => item.name),
    );
    add(
      "enum member",
      (issue.enumMembers ?? []).map((item) => item.name),
    );
  }
  return findings;
}

/** The source files the checks own: tracked files under the linted folders. */
function sourceFiles(): string[] {
  return run("git", ["ls-files", "--", ...LINT_PATHS])
    .split(/\r?\n/)
    .filter((file) => SOURCE_PATTERN.test(file))
    .filter((file) => !file.startsWith("quality/fixtures/"));
}

function countInFiles(check: Check, rule: string, pattern: RegExp): Finding[] {
  const findings: Finding[] = [];
  for (const file of sourceFiles()) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((text, index) => {
      for (const _ of text.matchAll(pattern)) {
        findings.push({ check, file, rule, detail: `line ${index + 1}` });
      }
    });
  }
  return findings;
}

/** Comments that switch a check off. Each one is counted where it stands. */
function escapes(): Finding[] {
  return countInFiles("escapes", "disable comment", ESCAPE_PATTERN);
}

/**
 * Every type assertion, justified or not: the assertions the linter reports as having no
 * `SAFETY:` comment, and each `SAFETY:` comment. Writing a comment therefore does not lower this
 * count; only removing the assertion does.
 */
function assertions(lintFound: readonly Finding[]): Finding[] {
  const unjustified = lintFound
    .filter((finding) => finding.rule === SAFETY_RULE)
    .map((finding) => ({
      check: "assertions",
      file: finding.file,
      rule: "type assertion",
      detail: finding.detail,
    }));
  const justified = countInFiles(
    "assertions",
    "type assertion",
    SAFETY_PATTERN,
  ).filter((finding) => !finding.file.startsWith("quality/"));
  return [...unjustified, ...justified];
}

/** Runs the named checks and gives every finding. */
export function collect(checks: ReadonlySet<Check>): Finding[] {
  const findings: Finding[] = [];
  const needsLint = checks.has("lint") || checks.has("assertions");
  const lintFound = needsLint ? lint() : [];
  if (checks.has("lint")) findings.push(...lintFound);
  if (checks.has("lint-types")) findings.push(...lintTypes());
  if (checks.has("types")) findings.push(...types());
  if (checks.has("unused")) findings.push(...unused());
  if (checks.has("escapes")) findings.push(...escapes());
  if (checks.has("assertions")) findings.push(...assertions(lintFound));
  return findings;
}
