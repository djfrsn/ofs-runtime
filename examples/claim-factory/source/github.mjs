// The issues of one GitHub repository as a work source (docs/execution.md, "Work sources and the
// claim"): which issues are items, and how one is claimed for a runtime.
//
// The claim is a comment on the issue that carries a marker with the claimant. GitHub's API
// cannot refuse a second claim: a comment, an assignee and a label are each added whoever came
// first. So the claim is decided after it is written: every claimant reads the comments again,
// and the claim with the lowest comment id holds the issue ("Issue comments are ordered by
// ascending ID"). A claimant that finds an earlier claim removes its own. The assignee is set for
// people to see and decides nothing.
//
// What this cannot guarantee: two claimants both hold the issue if one's second read does not
// show the other's earlier comment yet. Then the branch decides: both tasks are on
// ofs/<ticket>, and the forge refuses the second one's push.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** Whose issues are listed and whose claims count: people with access to the repository. */
const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const MARKER = /<!-- ofs-claim (\{[^\n]*\}) -->/;
const CRITERIA_HEADING = /^#{1,6}\s*acceptance criteria\s*:?\s*$/i;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/** `repository` (owner/name) and `label` of `config.json` beside this file. */
export function config() {
  return JSON.parse(
    readFileSync(new URL("config.json", import.meta.url), "utf8"),
  );
}

/** One call of `gh api`; its standard output. */
export function gh(args) {
  return execFileSync("gh", ["api", ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

/** The numbered list under a heading "Acceptance criteria", and the text before it. */
function splitBody(body) {
  const lines = String(body ?? "")
    .replaceAll("\r\n", "\n")
    .split("\n");
  const at = lines.findIndex((line) => CRITERIA_HEADING.test(line.trim()));
  if (at === -1) return { text: lines.join("\n").trim(), criteria: [] };
  const criteria = [];
  for (const line of lines.slice(at + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    const item = NUMBERED.exec(line);
    if (item) criteria.push(item[1].trim());
    else if (line.trim() !== "" && criteria.length > 0)
      criteria[criteria.length - 1] += ` ${line.trim()}`;
  }
  return { text: lines.slice(0, at).join("\n").trim(), criteria };
}

/**
 * The items of a listing of issues: an issue is one only when it carries the label and was
 * written by someone with access, because its text becomes the request of an agent. The ticket
 * `I-<number>` is the task's ticket, and with a claim its branch is `ofs/I-<number>`.
 */
export function itemsOf(issues, label) {
  const items = [];
  for (const issue of issues) {
    if (issue.pull_request) continue;
    if (!TRUSTED.has(issue.author_association)) continue;
    const labels = (issue.labels ?? []).map((l) =>
      typeof l === "string" ? l : l.name,
    );
    if (!labels.includes(label)) continue;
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

/** The number of the issue a ticket `I-<number>` names, or undefined. */
export function issueOf(ticket) {
  const found = /^I-(\d+)$/.exec(ticket ?? "");
  return found ? Number(found[1]) : undefined;
}

/** The comment a claim is: a line for people, and the marker the claim is read from. */
export function claimBody(claimant, branch) {
  return `Claimed by the runtime of ${claimant}. The work will be on the branch \`${branch}\`.\n\n<!-- ofs-claim ${JSON.stringify({ claimant })} -->`;
}

/** Every comment that carries the marker, in the order of the comments' ids. */
function markersIn(comments) {
  const markers = [];
  for (const comment of comments) {
    const found = MARKER.exec(comment.body ?? "");
    if (!found) continue;
    let marker;
    try {
      marker = JSON.parse(found[1]);
    } catch {
      continue;
    }
    if (typeof marker?.claimant !== "string" || marker.claimant === "")
      continue;
    markers.push({
      id: comment.id,
      claimant: marker.claimant,
      login: comment.login,
      since: comment.created_at,
      trusted: TRUSTED.has(comment.author_association),
    });
  }
  return markers.sort((a, b) => a.id - b.id);
}

/**
 * The claims among an issue's comments, the one that holds the issue first: a comment with the
 * marker, written by someone with access (anybody may comment on a public repository), in the
 * order of the comments' ids.
 */
export function claimsIn(comments) {
  return markersIn(comments)
    .filter((marker) => marker.trusted)
    .map(({ trusted, ...claim }) => claim);
}

/**
 * Claims the issue for `claimant` and says who holds it. `api` is the four calls the claim makes
 * (`githubApi` below; a test gives its own). Asked again by the claimant that holds the issue, it
 * writes nothing and answers `claimed` again.
 */
export async function claim(api, { number, claimant, branch }) {
  let comments = await api.comments(number);
  if (claimsIn(comments).length === 0) {
    await api.comment(number, claimBody(claimant, branch));
    comments = await api.comments(number);
  }
  // A claim of this runtime that does not count, because its account has no access to the
  // repository, is taken back and said: left there, every poll would write one more.
  const uncounted = markersIn(comments).filter(
    (marker) => marker.claimant === claimant && !marker.trusted,
  );
  for (const marker of uncounted) await api.remove(marker.id);
  if (uncounted.length > 0)
    throw new Error(
      `the account ${uncounted[0].login} is not an owner, member or collaborator of the repository, so its claim on issue ${number} does not count; the comment was removed`,
    );
  const [first, ...later] = claimsIn(comments);
  if (first === undefined)
    throw new Error(
      `the claim on issue ${number} was written and is not among its comments yet; it is asked for again at the next poll`,
    );
  // A claim of this runtime that came after another's is taken back.
  for (const other of later)
    if (other.claimant === claimant) await api.remove(other.id);
  if (first.claimant !== claimant)
    return {
      claimed: false,
      by: `${first.login} (${first.claimant})`,
      since: first.since,
    };
  // For people to see on the issue; a sign-in that cannot be assigned is left out by GitHub.
  await api.assign(number).catch(() => undefined);
  return { claimed: true };
}

/** The claim's calls against a repository, through `gh` and its sign-in on this machine. */
export function githubApi(repository) {
  const issues = `repos/${repository}/issues`;
  return {
    async comments(number) {
      // One line per page: the fields the claim reads, as a JSON list.
      const out = gh([
        "--method",
        "GET",
        `${issues}/${number}/comments`,
        "-f",
        "per_page=100",
        "--paginate",
        "--jq",
        "[.[] | {id, body, created_at, author_association, login: .user.login}] | tojson",
      ]);
      return out
        .split("\n")
        .filter((line) => line.trim() !== "")
        .flatMap((line) => JSON.parse(line));
    },
    async comment(number, body) {
      gh(["--method", "POST", `${issues}/${number}/comments`, "-f", `body=${body}`]);
    },
    async remove(id) {
      gh(["--method", "DELETE", `${issues}/comments/${id}`]);
    },
    async assign(number) {
      const login = gh(["user", "--jq", ".login"]).trim();
      gh([
        "--method",
        "POST",
        `${issues}/${number}/assignees`,
        "-f",
        `assignees[]=${login}`,
      ]);
    },
  };
}
