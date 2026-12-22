/**
 * Rules over the source text that no linter rule states. Each one is a count that must be exact.
 *
 *   node quality/source-rules.ts [folder]   default: src
 *
 * 1. No comment switches a check off. A finding is fixed, not silenced.
 * 2. Nothing writes markup from a string. Every text this page shows comes from an event log and
 *    is untrusted: React writes it as text, and these sinks would write it as markup.
 * 3. A type assertion needs a `SAFETY:` comment (the linter checks that), and the number of those
 *    comments is stated here. Adding one means changing this number, where a reviewer sees it.
 * 4. No raw colour and no primitive outside the token files (`colour-rules.ts`).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  colourProblems,
  declaredNames,
  mustUseTokens,
} from "./colour-rules.ts";

const PRIMITIVES = join("src", "styles", "tokens", "primitives.css");

const EXPECTED_SAFETY_COMMENTS = 0;

interface TextRule {
  readonly name: string;
  readonly pattern: RegExp;
}

const FORBIDDEN: readonly TextRule[] = [
  {
    name: "a comment that switches a check off",
    pattern:
      /(?:oxlint|eslint|biome)-(?:disable|ignore)|@ts-(?:ignore|expect-error|nocheck)/,
  },
  {
    name: "markup written from a string",
    pattern:
      /dangerouslySetInnerHTML|\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|document\.write|createContextualFragment/,
  },
  { name: "code run from a string", pattern: /\beval\(|new Function\(/ },
];

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.(ts|tsx|css|html)$/.test(name))
    .map((name) => join(folder, name));
}

function main(folder: string): number {
  const problems: string[] = [];
  const primitives = declaredNames(readFileSync(PRIMITIVES, "utf8"));
  let safetyComments = 0;
  for (const file of sourceFiles(folder)) {
    const content = readFileSync(file, "utf8");
    if (mustUseTokens(file))
      problems.push(...colourProblems(file, content, primitives));
    content.split("\n").forEach((text, index) => {
      for (const rule of FORBIDDEN) {
        if (rule.pattern.test(text)) {
          problems.push(`${file}:${index + 1}: ${rule.name}`);
        }
      }
      if (text.includes("SAFETY:")) safetyComments += 1;
    });
  }
  if (safetyComments !== EXPECTED_SAFETY_COMMENTS) {
    problems.push(
      `${folder} holds ${safetyComments} SAFETY: comment(s); quality/source-rules.ts states ${EXPECTED_SAFETY_COMMENTS}`,
    );
  }
  for (const problem of problems) console.error(problem);
  return problems.length === 0 ? 0 : 1;
}

process.exitCode = main(process.argv[2] ?? "src");
