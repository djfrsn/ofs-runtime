/**
 * What somebody asks to be recorded of a check after the merge, from the command line, a file or
 * the control room: the event's own fields, held here to one set of rules, so that every way in
 * takes and refuses the same (docs/cli.md, `ofs qa`).
 */
import { z } from "zod";
import { FINDING_CATEGORIES, FINDING_SEVERITIES } from "../review/judge.js";
import type { PayloadMap } from "./events.js";
import { NOT_ONE_LINE } from "./gate-note-types.js";
import type { QaCheck } from "./qa.js";

/** What cannot be recorded, in a sentence that says what is allowed. */
export class QaError extends Error {}

/** What the one who records a check says of it. The rest of the event is the runtime's. */
export type QaAsk = Pick<
  PayloadMap["qa.recorded"],
  "result" | "commit" | "note" | "findings" | "run" | "replaces"
>;

const RESULTS = ["accepted", "returned", "not-checked"] as const;
const REVIEWS = ["blocked", "noted", "silent"] as const;
const CAUSES = ["first-red", "reproduced", "said"] as const;
/** The longest `run`: it is a word that groups records, not a text. */
const RUN_MAX = 100;

const oneOf = <const T extends readonly [string, ...string[]]>(
  name: string,
  allowed: T,
) =>
  z.enum(allowed, {
    error: ({ input }) =>
      `${JSON.stringify(input)} is no ${name}: it is one of ${allowed.join(", ")}`,
  });

const words = (name: string) =>
  z
    .string({ error: `${name} must be given, as a text` })
    .refine((text) => text.trim() !== "", `${name} must not be blank`);

const commit = (name: string) =>
  z
    .string()
    .regex(
      /^[0-9a-fA-F]{4,64}$/,
      `${name} must be a commit id, full or abbreviated`,
    );

const Finding = z.strictObject({
  severity: oneOf("severity", FINDING_SEVERITIES).optional(),
  category: oneOf("category", FINDING_CATEGORIES).optional(),
  what: words("what is wrong (`what`)"),
  shown: words("`shown`").optional(),
  file: words("`file`").optional(),
  line: z
    .int("`line` must be a line number, from 1")
    .min(1, "`line` must be a line number, from 1")
    .optional(),
  review: oneOf("word on the review", REVIEWS).optional(),
  cause: oneOf("cause", CAUSES).optional(),
  before: commit("the commit before").optional(),
});

const REPLACES = "`replaces` must be the number of a check, from 1";

const Fields = z.strictObject({
  result: oneOf("result", RESULTS).optional(),
  commit: commit("the commit").optional(),
  note: words("the note").optional(),
  findings: z.array(Finding).optional(),
  run: words("`run`")
    .refine(
      (run) => run.length <= RUN_MAX && !NOT_ONE_LINE.test(run),
      `\`run\` must be one line of at most ${RUN_MAX} characters`,
    )
    .optional(),
  replaces: z.int(REPLACES).min(1, REPLACES).optional(),
});

/** What is wrong with one finding beyond its fields; `sorted`: it must say how bad and what kind. */
function findingProblem(
  finding: z.infer<typeof Finding>,
  sorted: boolean,
): string | undefined {
  const { severity, category, cause, before } = finding;
  if (sorted && severity === undefined)
    return `a finding needs a severity: one of ${FINDING_SEVERITIES.join(", ")}`;
  if (sorted && category === undefined)
    return `a finding needs a category: one of ${FINDING_CATEGORIES.join(", ")}`;
  const shown = cause === "first-red" || cause === "reproduced";
  if (shown && before === undefined)
    return `the cause ${cause} needs the commit before the task's, where it is still right (\`before\`)`;
  if (!shown && before !== undefined)
    return "a commit before goes with the cause first-red or reproduced alone";
  if (finding.line !== undefined && finding.file === undefined)
    return "a line needs its file";
  return undefined;
}

/** What is wrong with a check whose fields are each right, or undefined. */
function askProblem(
  result: QaAsk["result"],
  findings: readonly z.infer<typeof Finding>[],
  fix: boolean,
): string | undefined {
  if (result !== "returned") {
    if (fix)
      return `only a returned check starts a fix, and this one is ${result}`;
    return findings.length > 0
      ? `a check that is ${result} has no finding: record it as returned, or leave the finding out`
      : undefined;
  }
  if (findings.length === 0)
    return "a returned check needs at least one finding: say what is wrong";
  return findings
    .map((finding) => findingProblem(finding, !fix))
    .find((problem) => problem !== undefined);
}

/** The fields somebody gave, each held to its own rule. */
function fieldsIn(given: unknown): z.infer<typeof Fields> {
  const parsed = Fields.safeParse(given);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  const at = issue?.path.join(".") ?? "";
  throw new QaError(
    `the check cannot be recorded: ${at === "" ? "" : `${at}: `}${issue?.message ?? "it is no check"}`,
  );
}

/**
 * The check to record, or a `QaError`. With `fix` a task is started for what was found; a person
 * then only describes the problem, so its severity and category may be missing. A check that is
 * replaced with nothing but `fix` is recorded again as it stands in `checks`: that is how a task
 * is started for a check recorded before.
 */
export function qaAsk(
  given: unknown,
  { fix, checks }: { fix: boolean; checks: readonly QaCheck[] },
): QaAsk {
  const { result, findings = [], ...rest } = fieldsIn(given);
  const { replaces } = rest;
  if (result === undefined) {
    const others = findings.length + Object.keys(rest).length;
    if (!fix || replaces === undefined || others > 1)
      throw new QaError(
        `the check cannot be recorded: say how it ended, one of ${RESULTS.join(", ")}`,
      );
    const { result: ended, ...before } = standing(checks, replaces);
    const again: QaAsk = { result: ended, findings: before.findings, replaces };
    for (const key of ["commit", "note", "run"] as const)
      if (before[key] !== undefined) again[key] = before[key];
    const refused = askProblem(ended, again.findings, fix);
    if (refused !== undefined) throw new QaError(refused);
    return again;
  }
  const problem = askProblem(result, findings, fix);
  if (problem !== undefined)
    throw new QaError(`the check cannot be recorded: ${problem}`);
  return { ...rest, result, findings };
}

/** The check numbered `cycle` as it stands, or a `QaError` that names the ones there are. */
export function standing(checks: readonly QaCheck[], cycle: number): QaCheck {
  const found = checks.find((check) => check.cycle === cycle);
  if (found !== undefined) return found;
  const cycles = checks.map((check) => check.cycle).join(", ");
  throw new QaError(
    `the task has no check ${cycle} to replace: ${cycles === "" ? "none is recorded" : `its checks are ${cycles}`}`,
  );
}
