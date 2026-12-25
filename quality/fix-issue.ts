/**
 * An issue that asks for a fix of something a run of CI found: it has the label this repository's
 * factory polls, its text is a request with acceptance criteria, and it is opened once, however
 * often the same thing is found while the issue is open.
 */
import { execFileSync } from "node:child_process";
import { z } from "zod";

/** The label the factory polls (factory/poll/issues.mjs). */
export const FIX_LABEL = "factory";

export interface FixIssue {
  /** The same for every run that finds the same thing, so that it is asked for once. */
  title: string;
  body: string;
}

/** Whether an open issue already asks for this. */
export function alreadyAsked(
  issue: FixIssue,
  open: readonly { title: string }[],
): boolean {
  return open.some(({ title }) => title === issue.title);
}

/** Text for a log line or a Markdown code span: no control character, no backtick. */
export function plain(name: string): string {
  return [...name]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
      return control || character === "`" ? " " : character;
    })
    .join("");
}

const openIssueSchema = z.object({
  title: z.string(),
  body: z.string(),
  url: z.string(),
});

/** An open issue on the forge that asks for a fix. */
export type OpenIssue = z.infer<typeof openIssueSchema>;

const closedIssueSchema = z.object({
  title: z.string(),
  body: z.string(),
  closed_at: z.string(),
});

/** An issue that asked for a fix and was closed. */
export type ClosedIssue = z.infer<typeof closedIssueSchema>;

const commentSchema = z.object({ login: z.string(), body: z.string() });
/** Who the forge says wrote what this repository's workflows write (factory/poll/issues.mjs). */
export const WORKFLOW = "github-actions[bot]";

/** How long the forge may take for one answer: a job that asks has a ceiling of minutes. */
const ANSWER_LIMIT = 15_000;

export function gh(...args: string[]): string {
  return execFileSync("gh", args, { encoding: "utf8", timeout: ANSWER_LIMIT });
}

/** The address of this run, for the text of an issue. */
export function thisRun(): string {
  return process.env["RUN_URL"] ?? "a run of CI";
}

export function openIssues(): OpenIssue[] {
  const query = `issue list --state open --label ${FIX_LABEL} --limit 200 --json title,body,url`;
  return z.array(openIssueSchema).parse(JSON.parse(gh(...query.split(" "))));
}

/** The issues with the label that were closed since `since`, a time as the forge writes it. */
export function closedIssues(since: string): ClosedIssue[] {
  // The forge holds `since` against an issue's last change, so some closed earlier come too.
  const path = `repos/{owner}/{repo}/issues?state=closed&labels=${FIX_LABEL}&since=${since}&per_page=100`;
  const lines =
    '.[] | select(.pull_request == null) | {title, body: (.body // ""), closed_at}';
  return gh("api", "--paginate", path, "--jq", lines)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => closedIssueSchema.parse(JSON.parse(line)));
}

/** Opens the issue unless an open one has its title, and gives the issues open after that. */
export function askForFix(
  issue: FixIssue,
  open: readonly OpenIssue[],
): readonly OpenIssue[] {
  if (alreadyAsked(issue, open)) {
    console.log(`Already asked: ${issue.title}`);
    return open;
  }
  const args = ["--title", issue.title, "--body", issue.body];
  const url = gh("issue", "create", "--label", FIX_LABEL, ...args).trim();
  console.log(url);
  return [...open, { ...issue, url }];
}

/** Opens each issue that no open one asks for already. */
export function askForFixes(issues: readonly FixIssue[]): void {
  if (issues.length === 0) return;
  let open: readonly OpenIssue[] = openIssues();
  for (const issue of issues) open = askForFix(issue, open);
}

/** What CI itself wrote under an issue. Anyone may comment there, so no other's words count. */
export function ownComments({ url }: OpenIssue): string[] {
  // The path of an issue's address, /<owner>/<repository>/issues/<number>, is its path in the API.
  const path = `repos${new URL(url).pathname}/comments`;
  const lines = ".[] | {login: .user.login, body: .body}";
  return gh("api", "--paginate", path, "--jq", lines)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => commentSchema.parse(JSON.parse(line)))
    .filter(({ login }) => login === WORKFLOW)
    .map(({ body }) => body);
}

export function comment({ url }: OpenIssue, body: string): void {
  console.log(gh("issue", "comment", url, "--body", body).trim());
}
