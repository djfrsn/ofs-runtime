/**
 * The rules of a review (docs/review.md, "What the rules decide"): what sends a task back, and
 * what the reviewer is told about judging. They are a Markdown file, one form for a factory's own
 * (`x-ofs.review.rules`) and for the default the runtime ships (`defaults/review-rules.md`).
 * Everything else a review is held to is the runtime's (`judge.ts`).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { diag, hasErrors } from "../load/codes.js";
import { parseMarkdownWithFrontmatter } from "../load/frontmatter.js";
import { normaliseNewlines, readText, walkPath } from "../load/fs.js";
import { isObject, isString, pointer } from "../load/json.js";
import type { Diagnostic, Json, Stage } from "../model/types.js";
import { insideRoot } from "../resolve/prompt-file.js";
import { NOTE, type ReviewRules, type SendsBack } from "./judge.js";
import { reviewSettings, type ReviewSettings } from "./settings.js";

const LIST = "sendsBack";
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** What is wrong with one entry of the list, or undefined. */
function entryProblem(
  entry: Json,
  earlier: ReadonlySet<string>,
): string | undefined {
  const { name, means, ...rest } = isObject(entry) ? entry : {};
  if (!isString(name) || !isString(means) || means.trim() === "")
    return "needs a `name` and `means`, a text that says what it means";
  const [extra] = Object.keys(rest);
  if (extra !== undefined)
    return `has the key \`${extra}\`; an entry holds \`name\` and \`means\` only`;
  if (!NAME.test(name))
    return `has the name ${JSON.stringify(name)}; a name is letters, digits, \`-\` and \`_\``;
  if (name === NOTE)
    return `has the name \`${NOTE}\`, which is what a note is marked with: choose another name`;
  if (earlier.has(name))
    return `has the name \`${name}\`, which is listed before: keep one of the two`;
  return undefined;
}

/**
 * Reads the text of a rules file. What is wrong with it is added to `diagnostics`, and then there
 * are no rules. `file` is the name the problems are reported under.
 */
export function parseReviewRules(
  text: string,
  file: string,
  diagnostics: Diagnostic[],
): ReviewRules | undefined {
  const found: Diagnostic[] = [];
  const document = parseMarkdownWithFrontmatter(text, file, found);
  const problem = (message: string, at: string) =>
    found.push(
      diag("x-ofs/invalid-review-rules", message, { file, pointer: at }),
    );
  const sendsBack: SendsBack[] = [];
  if (document !== undefined) {
    const { [LIST]: listed, ...rest } = document.data;
    for (const key of Object.keys(rest))
      problem(
        `\`${key}\` is no key of a review's rules: the front matter holds \`${LIST}\` only`,
        pointer("", key),
      );
    if (Array.isArray(listed)) {
      const names = new Set<string>();
      listed.forEach((entry, i) => {
        const wrong = entryProblem(entry, names);
        if (wrong !== undefined)
          problem(
            `entry ${i + 1} of \`${LIST}\` ${wrong}`,
            pointer("", LIST, i),
          );
        else if (isObject(entry)) {
          const name = String(entry["name"]);
          names.add(name);
          sendsBack.push({ name, means: String(entry["means"]).trim() });
        }
      });
    } else
      problem(
        `the front matter needs the list \`${LIST}\` of what sends a task back, each with \`name\` and \`means\`; \`${LIST}: []\` is a review that only takes notes`,
        pointer("", LIST),
      );
  }
  diagnostics.push(...found);
  if (document === undefined || hasErrors(found)) return undefined;
  return {
    digest: createHash("sha256").update(text).digest("hex"),
    sendsBack,
    judging: document.body.trim(),
  };
}

/** The path a stage's `x-ofs.review` names its rules by; undefined for the default ones. */
export function reviewRulesPath(
  stageExt: Json | undefined,
): string | undefined {
  const x = isObject(stageExt) ? stageExt["x-ofs"] : undefined;
  const review = isObject(x) ? x["review"] : undefined;
  const path = isObject(review) ? review["rules"] : undefined;
  return isString(path) ? path : undefined;
}

/**
 * The text of the rules file a review stage names, once it reads as one; else undefined, with the
 * reasons in `diagnostics`. `at` is where the stage names it.
 */
export function loadReviewRules(
  root: string,
  path: string,
  at: { file: string; pointer: string },
  diagnostics: Diagnostic[],
): string | undefined {
  const refuse = (message: string): undefined => {
    diagnostics.push(diag("x-ofs/invalid-review-rules", message, at));
    return undefined;
  };
  const name = insideRoot(path);
  if (name === undefined)
    return refuse(
      `the rules file ${JSON.stringify(path)} must be a relative path inside the factory's folder`,
    );
  if (walkPath(root, name).kind === "missing")
    return refuse(
      `the rules file ${JSON.stringify(name)} does not exist: correct the path, or write the default rules there with \`ofs resolve <dir> --review-rules ${name}\``,
    );
  const text = readText(root, name, diagnostics);
  if (text === undefined) return undefined;
  return parseReviewRules(text, name, diagnostics) && text;
}

/** The default rules, as the file the runtime ships; works from `src/review` and `dist/review`. */
export function defaultRulesText(): string {
  return normaliseNewlines(
    readFileSync(
      new URL("../../defaults/review-rules.md", import.meta.url),
      "utf8",
    ),
  );
}

/** The rules in a text that was checked when the factory was read. */
function checkedRules(text: string, file: string): ReviewRules {
  const diagnostics: Diagnostic[] = [];
  const rules = parseReviewRules(text, file, diagnostics);
  if (rules === undefined)
    throw new Error(`${file}: ${diagnostics.map((d) => d.message).join("; ")}`);
  return rules;
}

let shipped: ReviewRules | undefined;

/** The rules of a review stage that names none. */
export function defaultReviewRules(): ReviewRules {
  shipped ??= checkedRules(defaultRulesText(), "defaults/review-rules.md");
  return shipped;
}

/** The settings of a review stage with the rules its reviews are judged by. */
export interface RuledReviewSettings extends ReviewSettings {
  rules: ReviewRules;
}

/**
 * What a stage's `x-ofs.review` says, with the rules in the text the stage was resolved with, else
 * the default ones; undefined when the stage is not a review stage.
 */
export function stageReview(
  stage: Stage,
  value: Json | undefined,
  where: string,
): RuledReviewSettings | undefined {
  const settings = reviewSettings(value, where);
  if (settings === undefined) return undefined;
  const text = stage.kind === "leaf" ? stage.reviewRules : undefined;
  const rules =
    text === undefined
      ? defaultReviewRules()
      : checkedRules(text, "the review's rules");
  return { ...settings, rules };
}

/** The rules in a file of this machine, for `ofs bench reviewers --rules`; throws what is wrong. */
export const rulesOfFile = (
  path: string | undefined,
): ReviewRules | undefined =>
  path === undefined
    ? undefined
    : checkedRules(normaliseNewlines(readFileSync(path, "utf8")), path);
