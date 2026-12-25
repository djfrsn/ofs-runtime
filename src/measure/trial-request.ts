import type { ToolCallRecord } from "../model/types.js";
import type { BenchTask, StartingRef } from "./suite.js";

/** What the agent of a benchmark trial is told, and whether it looked its task up on the web. */

/**
 * The request of a trial: the task's prompt, that tests the agent cannot see will check the work,
 * and the names they use. The same words for every configuration; the exam itself is never in it.
 */
export function trialRequest(
  task: Pick<BenchTask, "prompt" | "checks" | "names">,
): string {
  if (task.checks.length === 0 && task.names.length === 0) return task.prompt;
  const lines = [
    task.prompt.trimEnd(),
    "",
    "## How the work is checked",
    "",
    "Tests that you cannot see will check your work after you have ended.",
  ];
  if (task.names.length > 0)
    lines.push(
      "They use these names, exactly as written:",
      "",
      ...task.names.map((name) => `- ${name}`),
    );
  return lines.join("\n");
}

/** The most pages a trial's record names. */
const MAX_PAGES = 20;

const literal = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * How a tool call names a page of the repository: an address on its forge, or a command of the
 * forge's own program. A host counts when it holds the first word of the forge's name, so
 * `api.github.com` and `raw.githubusercontent.com` are `github.com`'s.
 */
function pagesOf({ codeForge, owner, name }: StartingRef): RegExp {
  const host = `[^\\s/"']*${literal(codeForge.split(".")[0] ?? "")}[^\\s/"']*`;
  const repo = `${literal(owner)}/${literal(name)}(?:\\.git)?(?![\\w-]|\\.\\w)`;
  const address = `(?:https?|ssh|git)://${host}/(?:[^\\s"'?#]*/)?${repo}[^\\s"'<>)\`]*`;
  const remote = `[\\w.-]+@${host}:${repo}`;
  const program = `\\b(?:gh|glab)\\s[^;&|\\n]*?\\b${repo}[^\\s"';&|]*`;
  return new RegExp(`${address}|${remote}|${program}`, "gi");
}

/**
 * The pages of the task's own repositories that the agent opened on the web, as its tool calls
 * name them: the finished change may be there. A call that was refused opened nothing.
 */
export function ownPages(
  calls: readonly ToolCallRecord[],
  refs: readonly StartingRef[],
): string[] {
  const found = new Set<string>();
  for (const call of calls) {
    if (call.permission === "denied") continue;
    const text = `${call.title}\n${call.command ?? ""}`;
    for (const ref of refs)
      for (const [page] of text.matchAll(pagesOf(ref))) found.add(page);
  }
  return [...found].slice(0, MAX_PAGES);
}
