/**
 * What the runtime tells the agent of a delivering stage: what each output is for, in the words
 * of the roadmap entry the owner set (decision 251). Added to the stage's own prompt, as the
 * proof section is, so a factory does not have to write it and every delivering stage says the
 * same thing.
 */
import {
  DELIVER_APPROACH_MAX,
  DELIVER_KEY_FUNCTIONS_MAX,
  DELIVER_SUMMARY_MAX,
  DELIVER_TITLE_MAX,
} from "./settings.js";

/**
 * The section a delivering stage's prompt ends with, after the stage's own instructions, or ""
 * for a stage that delivers nothing.
 */
export function deliverPrompt(delivers: boolean): string {
  return delivers ? `\n\n${deliverSection()}` : "";
}

/** What the description is made of and what each output is for. */
function deliverSection(): string {
  return [
    "## The pull request",
    "When your turn ends and the checks pass, the runtime commits your work, pushes the task's branch and opens the pull request, or updates the one that is open. You write four outputs and nothing else; the runtime writes the description from them and from its own record of this task.",
    "",
    `- **title**: one line, at most ${DELIVER_TITLE_MAX} characters.`,
    `- **summary**: what changed and why, at most ${DELIVER_SUMMARY_MAX} characters.`,
    `- **approach**: written for a developer who opens the pull request and has to understand it quickly: a few short points in the order the change is best read (where to start, what calls what), what was decided on the way and why, and what was left out on purpose. Plain sentences, no retelling of the diff file by file. At most ${DELIVER_APPROACH_MAX} characters, so an essay is refused and you are asked again.`,
    `- **keyFunctions**: the handful of functions, types or files that carry the change (at most ${DELIVER_KEY_FUNCTIONS_MAX}), each with its \`path\` in the repository, the \`name\` as it is written in that file, and one line on what it does and why it matters here (\`why\`). The runtime checks every entry against the commit it delivers — the path must be a file of that commit and the file must hold the name as a whole word — and writes each as a link to that line. An entry that does not check out fails this attempt and names itself, so you can correct it.`,
    "",
    "The test plan of the description is built by the runtime from its own log: the checks it ran on the delivered commit and the criteria of the approved proof plan. A box is ticked only for a result the runtime produced itself, so do not report test results in your outputs. Your text is escaped before it goes into the description: it cannot write a heading, a checkbox, a link (an address in it is text a reader copies), an HTML tag or a mention of a person.",
  ].join("\n");
}
