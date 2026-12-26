/**
 * The risk of a change as its mark says it: the level, who reviews a change of it, and what gave
 * this change that level, in sentences made from the reasons the runtime wrote down
 * (`src/review/risk.ts`). A reason this page does not know is said as it was written.
 */
import type { RiskLevel, ShownRisk } from "../../kit/risk-mark.tsx";
import { stageName } from "../../kit/stage-words.ts";
import type { ReviewData } from "./depth-reads.ts";

const USUAL = "it has the factory's usual level.";

/** What a rule saw in the change, as what the change does; as it was written where that is unknown. */
function sawWords(saw: string): string {
  const path = /^(.+) matches \S+$/.exec(saw)?.[1];
  if (path !== undefined) return `changes ${path}`;
  const [, lines, least] = /^(\d+) changed lines >= (\d+)$/.exec(saw) ?? [];
  if (lines !== undefined) return `changes ${lines} lines (${least} or more)`;
  if (saw.startsWith("test files changed")) return "changes tests";
  return saw === "no test file changed" ? "changes no test" : saw;
}

/** One reason as a sentence; nothing for one that did not give the change its level. */
function sentenceOf(reason: string, level: RiskLevel): string | undefined {
  const [, tier, saw] = /^rule \d+ \((\w+)\) matched: (.+)$/.exec(reason) ?? [];
  if (saw !== undefined)
    return tier === level
      ? `It ${saw.split("; ").map(sawWords).join(" and ")}, which this factory lists as ${level} risk.`
      : undefined;
  const usual = /^no rule matched: the factory default is (\w+)$/.exec(reason);
  if (usual !== null)
    return usual[1] === level
      ? `No rule names these files, so ${USUAL}`
      : undefined;
  // Said of a change that a rule matched too: that rule, or a raise, is the reason.
  if (reason.startsWith("the factory default is ")) return undefined;
  const declared = /^declared tier (\w+) raises the tier from (\w+)$/.exec(
    reason,
  );
  if (declared !== null)
    return declared[1] === level
      ? `Whoever started the task put it at ${level}, up from ${declared[2]}.`
      : undefined;
  const [, raised, stage, from] =
    /^model tier (\w+) from stage (\S+) raises the tier from (\w+)$/.exec(
      reason,
    ) ?? [];
  if (stage !== undefined)
    return raised === level
      ? `The agent at ${stageName(stage)} put it at ${level}, up from ${from}.`
      : undefined;
  if (/ does not raise the tier |: ignored/.test(reason)) return undefined;
  if (reason.startsWith("no git diff is available"))
    return "The task has no git worktree, so no rule could look at its files.";
  return reason;
}

/** Several reasons as one sentence: the mark says who reviews the change in another. */
const oneSentence = (reasons: readonly string[]) => {
  const parts = reasons.map((reason, at) => {
    const part = reason.replace(/\.$/, "");
    return at === 0 ? part : part.charAt(0).toLowerCase() + part.slice(1);
  });
  return `${parts.join("; ")}.`;
};

/** What gave the change its level: a rule, a person or an agent, or else that nothing did. */
function whyOf({ tierReasons }: ReviewData, level: RiskLevel): string {
  const said = tierReasons
    .map((reason) => sentenceOf(reason, level))
    .filter((words) => words !== undefined);
  const [only] = said;
  if (only !== undefined) return said.length === 1 ? only : oneSentence(said);
  return tierReasons.includes(`the factory default is ${level}`)
    ? `No rule puts it higher, so ${USUAL}`
    : "The task's log does not say what gave it this level.";
}

const MEANS = {
  low: "No reviewer: the checks alone decide.",
  medium: "One reviewer, on its usual model.",
  high: "One reviewer, on a stronger model.",
} satisfies Record<RiskLevel, string>;

const isLevel = (tier: string | undefined): tier is RiskLevel =>
  tier !== undefined && Object.hasOwn(MEANS, tier);

/** Nothing for a review whose level was not written down, or is one this page does not know. */
export function riskOf(review: ReviewData): ShownRisk | undefined {
  const { tier, reviewer } = review;
  if (!isLevel(tier)) return undefined;
  const means =
    tier === "high" && reviewer?.escalated === false
      ? "One reviewer, with no stronger model to run on."
      : MEANS[tier];
  return { level: tier, means, why: whyOf(review, tier) };
}
