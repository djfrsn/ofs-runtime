/**
 * An agent that ends its turn when a request is refused (docs/harness.md, "Antigravity"). A
 * refusal of the policy is no end: nobody is there to tell the agent how to go on, and the turn has
 * no result yet. So the runtime asks it to go on, in the same conversation and as part of the same
 * turn: the turn's limits, its cancel, its text and its tool calls are those of the whole, and the
 * tokens of each answer are added up.
 */
import type {
  ContentBlock,
  PromptResponse,
  Usage,
} from "@agentclientprotocol/sdk";

/** A request the policy refused, and its reason. */
export interface Refusal {
  what: string;
  reason: string;
}

/** What the agent is sent after refusals that ended its turn. */
export function goOnPrompt(refusals: readonly Refusal[]): string {
  const lines = refusals.map(({ what, reason }) => `- ${what}: ${reason}`);
  return `The runtime refused this, by its rules and not by a person's answer:\n${lines.join("\n")}\n\nYour turn is not over. Do not try to do the same in another way. Go on with the rest of the task, and end your turn as you were asked to.`;
}

const sum = (a: number | null | undefined, b: number | null | undefined) =>
  a === null || a === undefined ? b : a + (b ?? 0);

/** The tokens of two answers of one turn. */
function addUsage(before: Usage, more: Usage): Usage {
  return {
    totalTokens: before.totalTokens + more.totalTokens,
    inputTokens: before.inputTokens + more.inputTokens,
    outputTokens: before.outputTokens + more.outputTokens,
    thoughtTokens: sum(before.thoughtTokens, more.thoughtTokens) ?? null,
    cachedReadTokens:
      sum(before.cachedReadTokens, more.cachedReadTokens) ?? null,
    cachedWriteTokens:
      sum(before.cachedWriteTokens, more.cachedWriteTokens) ?? null,
  };
}

/**
 * Sends the prompt, and after each answer what `next` gives, until it gives nothing. The last
 * answer is the turn's, with the usage of all of them.
 */
export async function promptOn(
  send: (prompt: ContentBlock[]) => Promise<PromptResponse>,
  first: ContentBlock[],
  next: (answer: PromptResponse) => string | undefined,
): Promise<PromptResponse> {
  let answer = await send(first);
  let used = answer.usage ?? undefined;
  for (let text = next(answer); text !== undefined; text = next(answer)) {
    answer = await send([{ type: "text", text }]);
    const more = answer.usage ?? undefined;
    if (more !== undefined)
      used = used === undefined ? more : addUsage(used, more);
  }
  return used === undefined ? answer : { ...answer, usage: used };
}
