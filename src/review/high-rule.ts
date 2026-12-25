/**
 * Reads back which rule for high risk matched a change, from the reasons `computeRisk` (`risk.ts`)
 * wrote into `risk.computed`. It imports nothing: the numbers use it, whose types the page reads.
 */

/** A rule for high risk that matched a change. */
export interface HighRuleMatch {
  /** Its number in the factory's list, from 1. */
  rule: number;
  /** Its conditions, as the factory states them; of its paths the glob that matched. */
  met: string[];
}

/** One part of what `ruleMatch` wrote, as the condition it is about; none for a text it does not write. */
function conditionOf(seen: string): string[] {
  if (seen.startsWith("test files changed")) return ["test files changed"];
  if (seen === "no test file changed") return [seen];
  const least = / changed lines >= (\d+)$/.exec(seen)?.[1];
  if (least !== undefined) return [`${least} or more changed lines`];
  const glob = /^.+ matches (.+)$/.exec(seen)?.[1];
  return glob === undefined ? [] : [glob];
}

/** The rule for high risk that a reason says matched; undefined for any other reason. */
export function highRuleOf(reason: string): HighRuleMatch | undefined {
  const [, rule, seen] =
    /^rule (\d+) \(high\) matched: (.*)$/s.exec(reason) ?? [];
  return rule === undefined || seen === undefined
    ? undefined
    : { rule: Number(rule), met: seen.split("; ").flatMap(conditionOf) };
}
