// Lists the open issues of this repository that are ready for the factory, one JSON object per
// line, as a poll trigger's command does (docs/execution.md, "Poll triggers").
//
// An issue's text becomes the request of an agent on this machine, on a public repository
// where anyone can open an issue. So an issue is listed only when both hold:
// - it carries the label `factory`, which only someone with write access can set, and
// - it was written by an owner, a member or a collaborator of the repository, or by this
//   repository's own workflow (quality/time.ts asks for a fix of a slow test file). The forge
//   sets the author, and a run on a fork's pull request may not write issues.
// Its acceptance criteria are the numbered list under a heading "Acceptance criteria"; the
// request is the title and the text before that heading. An issue without the list is still
// listed: this factory refuses it, and the poll log then says why.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const REPOSITORY = "gigabrain-os/ofs-runtime";
const LABEL = "factory";
const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const WORKFLOW = "github-actions[bot]";
const CRITERIA_HEADING = /^#{1,6}\s*acceptance criteria\s*:?\s*$/i;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/** The text before the criteria heading, and the numbered items under it. */
export function splitBody(body) {
  const lines = String(body ?? "").replaceAll("\r\n", "\n").split("\n");
  const at = lines.findIndex((line) => CRITERIA_HEADING.test(line.trim()));
  if (at === -1) return { text: lines.join("\n").trim(), criteria: [] };
  const criteria = [];
  for (const line of lines.slice(at + 1)) {
    if (/^#{1,6}\s/.test(line)) break; // the next section
    const item = NUMBERED.exec(line);
    if (item) criteria.push(item[1].trim());
    else if (line.trim() !== "" && criteria.length > 0)
      criteria[criteria.length - 1] += ` ${line.trim()}`; // a wrapped line of the item above
  }
  return {
    text: lines.slice(0, at).join("\n").trim(),
    criteria: criteria.filter((item) => item !== ""),
  };
}

const trusted = (issue) =>
  TRUSTED.has(issue.author_association) ||
  (issue.user?.type === "Bot" && issue.user.login === WORKFLOW);

/** The items of a listing of issues as the forge's API returns them. */
export function itemsOf(issues) {
  const items = [];
  for (const issue of issues) {
    if (issue.pull_request) continue; // the API lists pull requests as issues
    if (!trusted(issue)) continue;
    const labels = (issue.labels ?? []).map((label) =>
      typeof label === "string" ? label : label.name,
    );
    if (!labels.includes(LABEL)) continue;
    const { text, criteria } = splitBody(issue.body);
    const item = {
      key: `issue-${issue.number}`,
      ticket: `I-${issue.number}`,
      request: `${issue.title}\n\n${text}\n\nFrom issue ${issue.number}: ${issue.html_url}`,
    };
    if (criteria.length > 0) item.criteria = criteria;
    items.push(item);
  }
  return items;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const out = execFileSync(
    "gh",
    [
      "api",
      "--method",
      "GET",
      `repos/${REPOSITORY}/issues`,
      "-f",
      "state=open",
      "-f",
      `labels=${LABEL}`,
      "-f",
      "per_page=50",
    ],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  for (const item of itemsOf(JSON.parse(out)))
    process.stdout.write(`${JSON.stringify(item)}\n`);
}
