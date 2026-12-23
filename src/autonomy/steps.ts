/**
 * Steps 1 and 2 of a policy, and whether the judge can be asked at all: what is decided without a
 * model. A gate that opens and `ofs autonomy replay` run the same function.
 */
import type { OfsEvent } from "../exec/events.js";
import { describeError } from "../harness/errors.js";
import { diffStats, type TaskDiff } from "../review/diff.js";
import { requiredFacts } from "./facts.js";
import { firstNever } from "./never.js";
import { MAX_ASSESSED_DIFF_BYTES, type Policy } from "./policy.js";
import type { AssessedDiff, AutonomyDecision, AutonomyFact } from "./types.js";

/** What the judge is left to decide: the facts all hold, no rule matched, and the diff fits. */
export interface Undecided {
  facts: AutonomyFact[];
  decided?: undefined;
  diff: TaskDiff;
  size: AssessedDiff;
}

interface Decided {
  facts: AutonomyFact[];
  /** Always a person: neither step can say anything else. */
  decided: AutonomyDecision;
  size?: AssessedDiff;
}

function assessedDiff(diff: TaskDiff): AssessedDiff {
  const { files } = diffStats(diff);
  return {
    repos: diff.repos.map(({ repository, base, head }) => ({
      repository,
      base,
      head,
    })),
    files: files.length,
    lines: files.reduce((n, f) => n + f.added + f.removed, 0),
    bytes: diff.repos.reduce((n, r) => n + Buffer.byteLength(r.text), 0),
  };
}

/** The diff, or why there is none: a diff that cannot be read is a person's, not a failed task. */
async function readDiff(read: () => Promise<TaskDiff>): Promise<TaskDiff> {
  try {
    return await read();
  } catch (error) {
    return { available: false, reason: describeError(error), repos: [] };
  }
}

/**
 * Asks the steps in their order; the first that says "a person" decides. `diff` is read only when
 * every required fact holds.
 */
export async function stepsBeforeJudge(
  policy: Policy,
  events: readonly OfsEvent[],
  diff: () => Promise<TaskDiff>,
): Promise<Undecided | Decided> {
  const facts = requiredFacts(policy.require, events);
  const missing = facts.find((fact) => !fact.holds);
  if (missing !== undefined)
    return {
      facts,
      decided: {
        step: "require",
        rule: missing.name,
        reason: missing.detail,
      },
    };
  const change = await readDiff(diff);
  if (!change.available)
    return {
      facts,
      decided: {
        // Without a diff the rules over it cannot be answered, so step 2 already stops here.
        step: policy.never.length > 0 ? "never" : "judge",
        rule: "no-diff",
        reason: `no diff is available: ${change.reason ?? "unknown reason"}`,
      },
    };
  const size = assessedDiff(change);
  const never = firstNever(policy.never, diffStats(change), policy.testFiles);
  if (never !== undefined)
    return { facts, decided: { step: "never", ...never }, size };
  if (size.bytes === 0)
    return {
      facts,
      decided: {
        step: "judge",
        rule: "no-diff",
        reason: "the task changed no committed file",
      },
      size,
    };
  if (size.bytes > MAX_ASSESSED_DIFF_BYTES)
    return {
      facts,
      decided: {
        step: "judge",
        rule: "diff-size",
        reason: `the diff has ${size.bytes} bytes, more than the ${MAX_ASSESSED_DIFF_BYTES} a judge is shown`,
      },
      size,
    };
  return { facts, diff: change, size };
}
