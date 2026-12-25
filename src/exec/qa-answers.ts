/**
 * What an agent that checks a merged change returns in its two steps (`qa-stage.ts`), and the first
 * answer as the check it records. A finding returns a change only when it shows its failure.
 */
import { z } from "zod";
import { FINDING_CATEGORIES, FINDING_SEVERITIES } from "../review/judge.js";
import type { PayloadMap } from "./events.js";
import type { QaFinding } from "./events/qa.js";
import { type QaAsk, qaAsk, QaError } from "./qa-ask.js";

/** Most of the reviewer's blocking findings that are looked at again. */
export const MAX_REVIEWED = 3;

const filled = z.string().trim().min(1);
/** A text whose absence is said in words of its own (`unshown`). */
const maybe = z.string().trim().default("");

const Found = z.strictObject({
  what: filled,
  severity: z.enum(FINDING_SEVERITIES),
  category: z.enum(FINDING_CATEGORIES),
  how: maybe,
  printed: maybe,
  before: z.enum(["passes", "fails", "not-run"]).optional(),
  file: filled.optional(),
  line: z.int().min(1).optional(),
});
type Found = z.infer<typeof Found>;

/** The answer of the first step, before the review is shown. */
export const First = z.strictObject({
  result: z.enum(["accepted", "returned", "not-checked"]),
  findings: z.array(Found).default([]),
  suspicions: z.array(filled).default([]),
  note: maybe,
});

/** The answer of the second step: it has no field for the result or a finding. */
export const Second = z.strictObject({
  marks: z
    .array(
      z.strictObject({
        finding: z.int(),
        review: z.enum(["blocked", "noted", "silent"]),
      }),
    )
    .default([]),
  reviewed: z
    .array(
      z.strictObject({
        finding: z.int(),
        verdict: z.enum(["real", "false-alarm", "unclear"]),
        shown: filled,
      }),
    )
    .max(MAX_REVIEWED)
    .default([]),
});
export type Second = z.infer<typeof Second>;

export const outputsProblem = (error: z.ZodError): string =>
  `the outputs are no answer to this step: ${z.prettifyError(error)}`;

/** What a finding that returns a change does not show, or undefined. */
function unshown({ what, how, printed, before }: Found): string | undefined {
  const missing: string[] = [];
  if (how === "")
    missing.push("`how` (the command, the test or the picture that shows it)");
  if (printed === "") missing.push("`printed` (what came out)");
  if (before === undefined)
    missing.push("`before` (what the same steps do on the commit before)");
  return missing.length === 0
    ? undefined
    : `the finding ${JSON.stringify(what)} does not show its failure: it lacks ${missing.join(", ")}. Give what is missing, or move the finding to \`suspicions\`, which are recorded and return nothing`;
}

/** What the same steps did on the commit before the change, as the record says it. */
const THEN = {
  passes: "pass.",
  fails: "fail too: it was there before this change.",
  "not-run": "were not run.",
};

function findingOf(found: Found, commit: string): QaFinding {
  const { what, severity, category, how, printed, file, line } = found;
  const { before = "not-run" } = found;
  const finding: QaFinding = {
    what,
    severity,
    category,
    shown: `${how}\n${printed}\nThe same steps on the commit before (${commit.slice(0, 12)}) ${THEN[before]}`,
  };
  if (file !== undefined) finding.file = file;
  if (line !== undefined) finding.line = line;
  if (before === "passes") {
    finding.cause = "reproduced";
    finding.before = commit;
  }
  return finding;
}

/** The first answer as the check it records, or a `QaError` that says what is wrong with it. */
export function firstAsk(
  { result, findings, suspicions, note }: z.infer<typeof First>,
  { commit, before }: Pick<PayloadMap["qa.asked"], "commit" | "before">,
): QaAsk {
  const [problem] = findings.flatMap((one) => unshown(one) ?? []);
  if (problem !== undefined) throw new QaError(problem);
  if (result === "not-checked" && note === "")
    throw new QaError(
      "`note` is empty: say why the change could not be checked",
    );
  const texts = note === "" ? [] : [note];
  if (suspicions.length > 0)
    texts.push(
      `Suspected, not shown:\n${suspicions.map((one) => `- ${one}`).join("\n")}`,
    );
  const ask: QaAsk = {
    result,
    commit,
    findings: findings.map((one) => findingOf(one, before)),
  };
  if (texts.length > 0) ask.note = texts.join("\n\n");
  return qaAsk(ask, { fix: false, checks: [] });
}
