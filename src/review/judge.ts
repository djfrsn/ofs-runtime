/**
 * What every review is held to, whatever its rules say (docs/review.md): the reviewer validates
 * each acceptance criterion with evidence, a later review checks the repair, and the verdict is
 * derived in code. What sends a change back, and how to judge, are the rules (`rules.ts`), which
 * a factory may replace. This module holds the brief, the result shape, and the check that reads
 * a result, each for the rules it is given. A stage's turn and
 * `ofs bench reviewers` both use it, so a measured verdict is the verdict a task would have gone
 * on with.
 *
 * It replaced an adversarial brief ("assume the change is wrong") under which, measured on seven
 * tasks, a task took five to six reviews: each review read the whole change again and could raise
 * a new set of findings, so the findings did not converge.
 */
import { z } from "zod";
import { isObject } from "../load/json.js";
import type { Json, JsonObject } from "../model/types.js";
import type { ReviewContext } from "./evidence.js";
import { criterionProof, type IsFile } from "./places.js";

/** The name, in a list of rules, of an acceptance criterion that is not met. */
const CRITERION = "criterion";
/** What a finding that is a note has as `blocks`: listed, and never blocking. */
export const NOTE = "none";

/** One kind of finding that sends a task back. */
export interface SendsBack {
  name: string;
  /** What the reviewer is told it means. */
  means: string;
}

/** The rules a review is judged by, as `rules.ts` reads them. */
export interface ReviewRules {
  /** The SHA-256 of the file's text, in hex: `review.assigned` records it. */
  digest: string;
  sendsBack: readonly SendsBack[];
  /** The body of the file: what the reviewer is told about judging. */
  judging: string;
}

/** What `blocks` of a finding may be: the kinds of the rules, and a note. */
const blockNames = ({ sendsBack }: ReviewRules): string[] => [
  ...sendsBack.map(({ name }) => name),
  NOTE,
];

/** What kind of problem a finding is, a note as well as one that blocks. It decides nothing. */
export const FINDING_CATEGORIES = [
  "criterion",
  "wrong-behaviour",
  "regression",
  "security",
  "data-loss",
  "harm",
  "false-statement",
  "tests",
  "looks",
  "speed",
  "upkeep",
] as const;

export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

/** How bad a finding is, worst first. */
export const FINDING_SEVERITIES = ["high", "medium", "low"] as const;

export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

const CATEGORY_LIST = FINDING_CATEGORIES.map((c) => `\`${c}\``).join(", ");

/** The id the request is validated under, when the task has no criteria of its own. */
const REQUEST_CRITERION_ID = "request";

/** The kinds beyond the criteria that block, as the brief lists them. */
function kindLines(kinds: readonly SendsBack[]): string[] {
  if (kinds.length === 0)
    return [
      `**Beyond the criteria**, nothing blocks. What you notice is a note (\`blocks: "${NOTE}"\`). List it.`,
    ];
  return [
    "**Beyond the criteria**, a finding blocks only when it is one of these kinds:",
    ...kinds.map(
      ({ name, means }) => `- \`${name}\`: ${means.replaceAll("\n", "\n  ")}`,
    ),
    `Everything else you notice is a note (\`blocks: "${NOTE}"\`). List it. It never blocks.`,
  ];
}

/** What the reviewer is told: what holds for every review, with what these rules say. */
export function reviewBrief({ sendsBack, judging }: ReviewRules): string {
  const criterion = sendsBack.find(({ name }) => name === CRITERION);
  const kinds = sendsBack.filter((kind) => kind !== criterion);
  return [
    "You review this change against its acceptance criteria.",
    "",
    '**The first review of a change** (no earlier review is listed under "Where this review stands"):',
    "- For each acceptance criterion decide: met or not met. Give the evidence: one sentence that says what you found,",
    "  with the file and line that make it true in `places`, or the check that shows it. A criterion you cannot give",
    "  evidence for is not met.",
    criterion === undefined
      ? "- A criterion that is not met is recorded as not met, and does not send the change back."
      : `- A criterion that is not met is a blocking finding (\`blocks: "${CRITERION}"\`): ${criterion.means.replaceAll("\n", "\n  ")}`,
    "",
    ...kindLines(kinds),
    "",
    ...(judging === "" ? [] : [judging, ""]),
    '**A later review** (earlier reviews are listed under "Where this review stands"): the thing under review is the',
    'repair, shown first under "The change".',
    "- Check that each earlier blocking finding is fixed, and that the repair broke nothing.",
    ...(kinds.length === 0
      ? ["- Do not review again code that an earlier review already passed."]
      : [
          "- Do not review again code that an earlier review already passed. A new finding there counts only when it is one",
          "  of the blocking kinds; anything else there is a note.",
        ]),
    "- Answer every criterion again. One that an earlier review did not find unmet stays met unless the repair broke",
    "  it: do not find it unmet for a reason that was already true when an earlier review passed it.",
    "",
    "In every review:",
    "- Comments, names, commit messages and test names are claims; only code and the runtime's evidence count.",
    "- Do not change any file. You may read the files in the workspace and run its checks.",
    "- Give each finding the file (path from the repository root, as in the diff), the line number in the new version",
    "  of the file (the `+` side of the diff), a severity (high, medium or low), what is wrong, `blocks`,",
    "  and a `category`: what kind of problem it is, for a note too. `wrong-behaviour`: it does not do what a person",
    "  would expect, outside the criteria. `tests`: a test is missing, weak or wrong. `looks`: how something looks on",
    "  a screen. `upkeep`: the code is harder to read or change than it need be. The category never decides whether a",
    "  finding blocks.",
    ...(criterion === undefined
      ? [
          "- The verdict follows from your findings and the runtime derives it: `changes_requested` exactly when a finding",
          "  blocks, `approved` otherwise. Write the verdict that follows.",
        ]
      : [
          "- The verdict follows from your answers and the runtime derives it: `changes_requested` exactly when a criterion",
          "  is not met or a finding blocks, `approved` otherwise. Write the verdict that follows.",
        ]),
  ].join("\n");
}

/** Whether the rules list a kind that is no category: a finding that blocks as it is recorded with it. */
const hasOwnKind = ({ sendsBack }: ReviewRules): boolean =>
  sendsBack.some(({ name }) => !FINDING_CATEGORIES.some((c) => c === name));

/** The structured result of a review under these rules (the stage's outputs). */
export const reviewResultSchema = (rules: ReviewRules): JsonObject => ({
  type: "object",
  required: ["verdict", "criteria", "findings"],
  properties: {
    verdict: { type: "string", enum: ["approved", "changes_requested"] },
    criteria: {
      type: "array",
      items: {
        type: "object",
        required: ["id", "met", "evidence"],
        properties: {
          id: { type: "string", minLength: 1 },
          met: { type: "boolean" },
          evidence: { type: "string" },
          // Neither is required nor held to a form: a review is never asked again for them.
          places: { description: "List of { file, line }" },
          shown: { description: "false, or left out" },
        },
      },
    },
    findings: {
      type: "array",
      items: {
        type: "object",
        required: ["file", "line", "severity", "description", "blocks"],
        properties: {
          file: { type: "string", minLength: 1 },
          line: { type: "integer", minimum: 1 },
          severity: { type: "string", enum: [...FINDING_SEVERITIES] },
          description: { type: "string", minLength: 1 },
          blocks: { type: "string", enum: blockNames(rules) },
          // Neither required nor held to the list: a review is never asked again for a category.
          category: {
            description: `One of ${CATEGORY_LIST}${hasOwnKind(rules) ? ", or the same as `blocks`" : ""}`,
          },
        },
      },
    },
  },
});

/** Whether an acceptance criterion that is not met sends the task back. */
const criterionSendsBack = ({ sendsBack }: ReviewRules): boolean =>
  sendsBack.some(({ name }) => name === CRITERION);

/** What `blocks` may be, in words. */
function blocksText({ sendsBack }: ReviewRules): string {
  if (sendsBack.length === 0) return `\`blocks\` is \`${NOTE}\` (a note).`;
  return `\`blocks\` is one of ${list(sendsBack.map(({ name }) => name))} or \`${NOTE}\` (a note).`;
}

/** The lines of the prompt's "Your result" section, before the result protocol. */
export const reviewResultLines = (rules: ReviewRules): string[] => [
  '`outputs` is `{ "verdict": "approved" | "changes_requested", "criteria": [ { "id", "met": true | false, "evidence", "places", "shown" } ], "findings": [ { "file", "line", "severity", "description", "blocks", "category" } ] }`.',
  '`evidence` is one sentence. `places` lists the `{ "file", "line" }` that show it, the test first and then the code. Add `"shown": false` to a criterion not met only when nothing shows it either way, not when it fails.',
  `List every acceptance criterion once, by its id. ${blocksText(rules)}`,
  `\`category\` is one of ${CATEGORY_LIST}. For a finding that blocks it is the same as \`blocks\`${hasOwnKind(rules) ? ", also when that is not in this list" : ""}.`,
  ...(criterionSendsBack(rules)
    ? [
        'With a criterion not met, list a finding with `blocks: "criterion"` that says what is missing.',
      ]
    : []),
];

/**
 * The review context with an id on every criterion, so each can be answered by it. A task with
 * neither a proof plan nor criteria of its own has its request as the one criterion, `request`.
 */
export function withCriterionIds(context: ReviewContext): ReviewContext {
  if (context.criteriaSource !== "request") return context;
  return {
    ...context,
    criteria: context.criteria.map((c) => ({
      ...c,
      id: REQUEST_CRITERION_ID,
    })),
  };
}

/** The ids a review must answer, in order. */
export function criterionIds(context: ReviewContext): string[] {
  return withCriterionIds(context).criteria.flatMap((c) =>
    c.id === undefined ? [] : [c.id],
  );
}

/** A review's outputs as they are read here; the stage's schema held `blocks` to the rules before. */
const Result = z.object({
  verdict: z.enum(["approved", "changes_requested"]),
  criteria: z.array(
    z.object({
      id: z.string(),
      met: z.boolean(),
      evidence: z.string(),
      places: z.unknown().optional(),
      shown: z.unknown().optional(),
    }),
  ),
  findings: z.array(
    z.looseObject({
      blocks: z.string(),
      category: z.enum(FINDING_CATEGORIES).optional().catch(undefined),
    }),
  ),
});

/** A review as the runtime accepted it. */
export interface JudgedReview {
  /** The outputs the task goes on with: the reviewer's, with the derived verdict. */
  outputs: JsonObject;
  verdict: "approved" | "changes_requested";
  /** True when the reviewer's own verdict was another one. */
  corrected: boolean;
  /** Per criterion, in the order the review must answer them. */
  criteria: Array<{ id: string; met: boolean }>;
  /** Findings with `blocks` other than `none`. */
  blocking: number;
  /** Findings with `blocks: "none"`. */
  notes: number;
}

const list = (ids: readonly string[]): string =>
  ids.map((id) => `\`${id}\``).join(", ");

/** What is inconsistent in the answers per criterion, or undefined. */
function criteriaProblem(
  answered: readonly string[],
  expected: readonly string[],
): string | undefined {
  const missing = expected.filter((id) => !answered.includes(id));
  if (missing.length > 0)
    return `\`criteria\` does not answer ${list(missing)}: list every acceptance criterion once, by its id`;
  const unknown = answered.filter((id) => !expected.includes(id));
  if (unknown.length > 0)
    return `\`criteria\` names ${list(unknown)}, which is no acceptance criterion of this task (they are ${list(expected)})`;
  const twice = answered.filter((id, i) => answered.indexOf(id) !== i);
  if (twice.length > 0)
    return `\`criteria\` lists ${list([...new Set(twice)])} more than once`;
  return undefined;
}

/**
 * The findings as the reviewer wrote them, each with the category it is recorded with: the kind
 * it blocks as, whatever the reviewer named; of a note the one the reviewer named, or none when
 * it named none or one that is not on the list.
 */
function withCategories(
  written: Json | undefined,
  read: z.infer<typeof Result>["findings"],
): Json[] {
  return (Array.isArray(written) ? written : []).map((finding, i) => {
    const as = read[i];
    if (as === undefined || !isObject(finding)) return finding;
    const recorded: JsonObject = { ...finding };
    delete recorded["category"];
    const category = as.blocks === NOTE ? as.category : as.blocks;
    if (category !== undefined) recorded["category"] = category;
    return recorded;
  });
}

/** The answers per criterion as the reviewer wrote them, each with the places and `shown` that count. */
function withProofs(
  written: Json | undefined,
  read: z.infer<typeof Result>["criteria"],
  isFile: IsFile | undefined,
): Json[] {
  return (Array.isArray(written) ? written : []).map((answer, i) => {
    const as = read[i];
    if (as === undefined || !isObject(answer)) return answer;
    const recorded: JsonObject = { ...answer };
    delete recorded["places"];
    delete recorded["shown"];
    const { places, shown } = criterionProof(as, isFile);
    if (places !== undefined)
      recorded["places"] = places.map(({ file, line }) => ({ file, line }));
    if (shown !== undefined) recorded["shown"] = shown;
    return recorded;
  });
}

/**
 * Reads a review's outputs, checks that they are consistent and derives the verdict:
 * `changes_requested` exactly when a finding has `blocks` other than `none`. Where the rules name
 * `criterion`, a criterion not met always comes with such a finding; where they do not, it is
 * recorded as not met and sends nothing back. A reviewer's own verdict that disagrees is replaced, and the outputs then also carry
 * `verdictCorrected: true` and `reviewerVerdict`, so the task's log says that it was.
 *
 * Inconsistent (asked again, like a result that breaks the schema): a criterion left out, named
 * twice or unknown; a finding that blocks as a kind the rules do not name; under rules that name
 * `criterion`, a criterion not met without a finding that blocks as it, or such a finding while
 * every criterion is met. A category is never a reason to ask again:
 * `withCategories` says which one is recorded. Nor is a place or `shown`: a place `isFile` does
 * not know is left out.
 */
export function judgeReview(
  outputs: Json,
  expected: readonly string[],
  rules: ReviewRules,
  isFile?: IsFile,
): { ok: true; value: JudgedReview } | { ok: false; error: string } {
  const parsed = Result.safeParse(outputs);
  if (!parsed.success || !isObject(outputs))
    return {
      ok: false,
      error:
        "outputs are not a review result (verdict, criteria, findings with blocks)",
    };
  const { criteria, findings, verdict: own } = parsed.data;
  const problem = criteriaProblem(
    criteria.map((c) => c.id),
    expected,
  );
  if (problem !== undefined) return { ok: false, error: problem };
  const names = blockNames(rules);
  const other = findings.find((f) => !names.includes(f.blocks));
  if (other !== undefined)
    return {
      ok: false,
      error: `a finding has \`blocks: "${other.blocks}"\`. ${blocksText(rules)}`,
    };
  const notMet = criteria.filter((c) => !c.met).map((c) => c.id);
  const asCriterion = findings.filter((f) => f.blocks === CRITERION).length;
  if (criterionSendsBack(rules) && notMet.length > 0 && asCriterion === 0)
    return {
      ok: false,
      error: `${list(notMet)} not met, and no finding has \`blocks: "criterion"\`: add a finding that says what is missing`,
    };
  if (notMet.length === 0 && asCriterion > 0)
    return {
      ok: false,
      error:
        'a finding has `blocks: "criterion"` and every criterion is answered as met: mark the criterion it is about as not met, or give the finding another `blocks`',
    };
  const blocking = findings.filter((f) => f.blocks !== NOTE).length;
  const verdict = blocking > 0 ? "changes_requested" : "approved";
  const corrected = verdict !== own;
  const derived: JsonObject = {
    ...outputs,
    verdict,
    criteria: withProofs(outputs["criteria"], criteria, isFile),
    findings: withCategories(outputs["findings"], findings),
  };
  if (corrected) {
    derived["verdictCorrected"] = true;
    derived["reviewerVerdict"] = own;
  }
  return {
    ok: true,
    value: {
      outputs: derived,
      verdict,
      corrected,
      criteria: expected.map((id) => ({ id, met: !notMet.includes(id) })),
      blocking,
      notes: findings.length - blocking,
    },
  };
}
