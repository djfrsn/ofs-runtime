/**
 * What an agent that checks a merged change is told in its two steps (`qa-stage.ts`), and the
 * request of its task. Only the prompt of the second step holds anything of the review.
 */
import { FINDING_CATEGORIES, FINDING_SEVERITIES } from "../review/judge.js";
import {
  type EarlierReview,
  earlierReviews,
  reviewStagesOf,
} from "../review/rounds.js";
import type { PayloadMap } from "./events.js";
import { MAX_REVIEWED } from "./qa-answers.js";
import type { QaAsk } from "./qa-ask.js";
import type { Store } from "./store.js";

type Asked = Pick<PayloadMap["qa.asked"], "task" | "commit" | "before">;
type Finding = EarlierReview["findings"][number];

/** The request of a QA task: what was asked of the checked one, its criteria and both commits. */
export function checkRequest(
  { task, commit, before }: Asked,
  request: string,
  criteria: readonly { id?: string; text: string }[],
): string {
  const lines = criteria.map(({ id, text }) =>
    id === undefined ? `- ${text}` : `- \`${id}\` ${text}`,
  );
  return [
    `Check the change of task ${task} after it was merged.`,
    `The commit with the change: ${commit}\nThe commit before it: ${before}`,
    `What was asked for:\n\n${request.trim()}`,
    ...(lines.length === 0
      ? []
      : [`Its acceptance criteria:\n\n${lines.join("\n")}`]),
  ].join("\n\n");
}

/** What the first step is told after the stage's own prompt. */
export const checkBrief = ({ task, commit, before }: Asked): string => `

## Check the merged change
You did not write this change. Try to break it: use it as its user would, with what the request and the criteria name and with what they forgot. Your workspace starts at commit \`${commit}\`, which holds the change; the commit before it is \`${before}\`.

- Do not look for the review, the implementer's account, the answers of a person or the text of the pull request: not in the log of task ${task}, not on the forge, not in the message of the commit. What counts is what you see yourself; the review is shown to you afterwards.
- Change no file of the repository. What you try out goes into your scratch folder, and so does a copy of the code before the change (\`git archive\` writes one).
- A finding needs a failure you have seen: how to make it happen, and what came out. Run the same steps on the commit before. What fails there too was there before this change, and returns it only when the request asked to mend it.
- What you suspect and cannot show is a suspicion. It is recorded and returns nothing.

Return these outputs:
- \`"result"\`: \`"returned"\` with at least one finding, \`"accepted"\` when you tried and nothing failed, or \`"not-checked"\` when it could not be tried, with the reason as the note.
- \`"findings"\`: for \`returned\` only, each with
  - \`"what"\`: what is wrong, in a sentence or two;
  - \`"severity"\`: one of ${FINDING_SEVERITIES.join(", ")}; \`"category"\`: one of ${FINDING_CATEGORIES.join(", ")};
  - \`"how"\`: the command, the test or the picture that shows it, so that another person sees the same;
  - \`"printed"\`: what it printed, or what the picture shows;
  - \`"before"\`: what the same steps do on the commit before: \`"passes"\`, \`"fails"\` or \`"not-run"\`;
  - \`"file"\` and \`"line"\`, when you know them.
- \`"suspicions"\`: a list of texts.
- \`"note"\`: what you tried, in a few sentences.`;

const blocks = (one: Finding): boolean =>
  one.blocks !== undefined && one.blocks !== "none";

/** What the reviews of a task found, as they said it; undefined for a task nobody reviewed. */
export function reviewOf(
  store: Store,
  task: string,
): { blocking: Finding[]; others: Finding[] } | undefined {
  const events = store.events(task);
  const reviews = reviewStagesOf(events).flatMap((stage) =>
    earlierReviews(events, stage, Number.POSITIVE_INFINITY),
  );
  if (reviews.length === 0) return undefined;
  const findings = reviews.flatMap((review) => review.findings);
  return {
    blocking: findings.filter(blocks),
    others: findings.filter((one) => !blocks(one)),
  };
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim();

const lineOf = ({ file, line, severity, description }: Finding): string =>
  `\`${file}:${line}\` (${severity}): ${flat(description)}`;

const numbered = (lines: readonly string[]): string =>
  lines.length === 0
    ? "None."
    : lines.map((line, i) => `${i + 1}. ${line}`).join("\n");

/**
 * The second step's prompt, for what was recorded in the first; undefined when there is nothing to
 * compare: the task had no review, or neither side has a finding to look at.
 */
export function comparePrompt(
  store: Store,
  { task, commit }: Asked,
  { result, findings }: Pick<QaAsk, "result" | "findings">,
): string | undefined {
  const review = reviewOf(store, task);
  if (review === undefined) return undefined;
  const { blocking, others } = review;
  if (findings.length === 0 && blocking.length === 0) return undefined;
  return `# Your check beside the review
Your result (${result}) and your findings are recorded for task ${task} and stay as they are. Now you see what the reviewer had said before the change was merged as \`${commit}\`.

## Your findings
${numbered(findings.map(({ what }) => flat(what)))}

## What the reviewer blocked on
Each sent the change back, so it may be mended in what was merged.
${numbered(blocking.map(lineOf))}

## What the reviewer noted and let pass
${numbered(others.map(lineOf))}

## What to do
- Mark each of your findings, by its number: \`"blocked"\` when the reviewer blocked on the same problem, \`"noted"\` when it is among the notes, \`"silent"\` when the review does not mention it.
- Take up to ${MAX_REVIEWED} of the findings the reviewer blocked on, those you doubt most, and find out whether each was a problem at all in the code it was said of: \`"real"\`, \`"false-alarm"\` or \`"unclear"\`, with what shows it. Change no file of the repository.

End your reply with exactly one fenced block in this form. It has no place for a result or a finding; leave a list empty when there is nothing for it.
\`\`\`ofs-result
{"status":"done","outputs":{"marks":[{"finding":1,"review":"silent"}],"reviewed":[{"finding":1,"verdict":"real","shown":"what shows it"}]}}
\`\`\``;
}
