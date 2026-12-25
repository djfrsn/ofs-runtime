// The issues of one GitHub repository as a work source (docs/execution.md, "Work sources and the
// claim"): which issues are items, and how one is claimed for a runtime.
//
// The claim is a comment on the issue that carries a marker with the claimant, and it is a
// lease: it stands for a time after the comment was last edited, and its runtime edits it at
// every poll while its task has not ended. GitHub's API cannot refuse a second claim: a comment,
// an assignee and a label are each added whoever came first. So a claim is decided after it is
// written: every claimant reads the comments again, and the standing claim with the lowest
// comment id holds the issue ("Issue comments are ordered by ascending ID"). A claimant that
// finds another's claim before its own removes its own. The assignee is set for people to see
// and decides nothing.
//
// Whether a lease has run out is decided from GitHub's own times of the comments (`created_at`,
// `updated_at`), never from a machine's clock; `claimsIn` says how.
//
// What this cannot guarantee: two claimants both hold the issue if one's second read does not
// show the other's earlier comment yet, or if a renewal and a take-over are written in the same
// second. Then the branch decides: both tasks are on ofs/<ticket>, and the forge refuses the
// second one's push.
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
      title: issue.title,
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

const DAY_SECONDS = 86_400;
const time = (iso) => Date.parse(iso);
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");

/**
 * The comment a claim is: a line for people, and the marker the claim is read from. The marker
 * holds the claimant, how long the claim stands after the comment was last edited (`lease`,
 * seconds), how often it was renewed (`n`, so that a renewal changes the comment), the claim it
 * took the issue over from (`after`) and whether the work is finished (`done`).
 */
export function claimBody(line, marker) {
  return `${line}\n\n<!-- ofs-claim ${JSON.stringify(marker)} -->`;
}

/** The line of a claim that stands. */
function standingLine(claimant, branch, lease) {
  return `Claimed by the runtime of ${claimant}. The work will be on the branch \`${branch}\`. The claim stands for ${lease} seconds after this comment was last edited; the runtime renews it while its task has not ended.`;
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
      // The tracker's own times: when the claim was written, and when it was last renewed.
      updated: comment.updated_at ?? comment.created_at,
      lease: Number.isFinite(marker.lease) ? marker.lease : DAY_SECONDS,
      n: Number.isFinite(marker.n) ? marker.n : 0,
      after: marker.after,
      done: marker.done === true,
      trusted: TRUSTED.has(comment.author_association),
    });
  }
  return markers.sort((a, b) => a.id - b.id);
}

/**
 * The claims among an issue's comments that stand, the one that holds the issue first: a comment
 * with the marker, written by someone with access (anybody may comment on a public repository),
 * in the order of the comments' ids, without the claims that were taken over.
 *
 * A claim S that names another, X, in `after` took X over if X's lease had run out when S was
 * written. Only the tracker's times decide that: S holds the time X was last edited as S's
 * author read it (`seen`). If X still shows that time, X had run out when `seen` plus X's lease
 * is before S's creation. If X was edited since, the edit decides: one before S was written
 * renewed X in time and S does not count; one after it came too late and X is gone.
 */
export function claimsIn(comments) {
  const markers = markersIn(comments).filter((marker) => marker.trusted);
  const byId = new Map(markers.map((marker) => [marker.id, marker]));
  const gone = new Set();
  for (const s of markers) {
    const x = s.after ? byId.get(s.after.id) : undefined;
    if (x === undefined) continue;
    const tookOver =
      !x.done &&
      (x.updated === s.after.seen
        ? time(x.updated) + x.lease * 1000 < time(s.since)
        : time(x.updated) >= time(s.since));
    gone.add(tookOver ? x.id : s.id);
  }
  return markers
    .filter((marker) => !gone.has(marker.id))
    .map(({ trusted, ...claim }) => claim);
}

/**
 * Takes back the comments of this claimant that do not count because its account has no access
 * to the repository, and says so: left there, every poll would write one more.
 */
async function refuseUncounted(api, comments, claimant, number) {
  const uncounted = markersIn(comments).filter(
    (marker) => marker.claimant === claimant && !marker.trusted,
  );
  for (const marker of uncounted) await api.remove(marker.id);
  if (uncounted.length > 0)
    throw new Error(
      `the account ${uncounted[0].login} is not an owner, member or collaborator of the repository, so its claim on issue ${number} does not count; the comment was removed`,
    );
}

/** Removes the claims of this claimant that are not `keep`: taken over, or written second. */
async function removeOwn(api, comments, claimant, keep) {
  for (const marker of markersIn(comments))
    if (marker.claimant === claimant && marker.id !== keep?.id)
      await api.remove(marker.id);
}

/**
 * Claims the issue for `claimant`, or renews its claim, and says who holds the issue. `api` is
 * the calls the claim makes (`githubApi` below; a test gives its own).
 *
 * - Nobody holds the issue: it writes a claim, reads again, and the lowest id holds.
 * - The claimant holds it: it edits its own comment, which is what renews the lease. No comment
 *   is added.
 * - Another holds it and that claim's lease has run out by this machine's clock (`now`): it
 *   writes a claim `after` that one and reads again. This machine's clock only decides whether
 *   to try; whether the take-over counts is decided from the tracker's times (`claimsIn`).
 * - Another holds it otherwise: it writes nothing.
 */
export async function claim(
  api,
  { number, claimant, branch, leaseSeconds = DAY_SECONDS, now = Date.now() },
) {
  let comments = await api.comments(number);
  const [held] = claimsIn(comments);
  const line = standingLine(claimant, branch, leaseSeconds);
  const marker = { claimant, lease: leaseSeconds, n: 0 };
  let wrote = false;
  if (held === undefined) {
    await api.comment(number, claimBody(line, marker));
    wrote = true;
  } else if (held.claimant === claimant) {
    if (!held.done)
      await api.edit(
        held.id,
        claimBody(line, { ...marker, n: held.n + 1, after: held.after }),
      );
  } else if (!held.done && time(held.updated) + held.lease * 1000 < now) {
    const after = {
      id: held.id,
      seen: held.updated,
      by: `${held.login} (${held.claimant})`,
      expired: iso(time(held.updated) + held.lease * 1000),
    };
    await api.comment(number, claimBody(line, { ...marker, after }));
    wrote = true;
  }
  comments = await api.comments(number);
  await refuseUncounted(api, comments, claimant, number);
  const [first] = claimsIn(comments);
  if (first === undefined)
    throw new Error(
      `the claim on issue ${number} was written and is not among its comments yet; it is asked for again at the next poll`,
    );
  if (first.claimant !== claimant) {
    await removeOwn(api, comments, claimant, undefined);
    return {
      claimed: false,
      by: `${first.login} (${first.claimant})`,
      since: first.since,
    };
  }
  await removeOwn(api, comments, claimant, first);
  // For people to see on the issue; a sign-in that cannot be assigned is left out by GitHub.
  if (wrote) await api.assign(number).catch(() => undefined);
  return first.after === undefined
    ? { claimed: true }
    : {
        claimed: true,
        after: { by: first.after.by, expired: first.after.expired },
      };
}

/**
 * Writes the end of the claimant's task back to the issue, by editing or removing its own claim
 * and adding nothing:
 *
 * - `cancelled`: the claim is removed, and the issue is anybody's again at once.
 * - `completed`, `resolved`: the claim is marked done, with the pull request. A done claim never
 *   runs out, so finished work is not started again while the issue is still open.
 * - `failed`: the claim says so and stands for one more lease from now, for a retry on the
 *   machine that holds it. It is not renewed after that unless the task is retried.
 *
 * A claimant that no longer holds the issue only takes its own comments away.
 */
export async function end(api, ask) {
  const { number, claimant, branch, status, reason, pullRequest } = ask;
  const comments = await api.comments(number);
  const [held] = claimsIn(comments);
  if (held?.claimant !== claimant || status === "cancelled") {
    await removeOwn(api, comments, claimant, undefined);
    return;
  }
  if (status === "failed") {
    const line = `The task of the runtime of ${claimant} failed${reason ? `: ${reason.split("\n")[0]}` : ""}. Its work is on the branch \`${branch}\`. The claim stands for ${held.lease} seconds after this comment was last edited, for a retry.`;
    await api.edit(
      held.id,
      claimBody(line, { claimant, lease: held.lease, n: held.n + 1, after: held.after }),
    );
    return;
  }
  const where = pullRequest ? `: ${pullRequest}` : `, on the branch \`${branch}\``;
  await api.edit(
    held.id,
    claimBody(`Finished by the runtime of ${claimant}${where}.`, {
      claimant,
      done: true,
      // Kept: the claim this one took over must stay taken over.
      after: held.after,
    }),
  );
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
        "[.[] | {id, body, created_at, updated_at, author_association, login: .user.login}] | tojson",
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
    async edit(id, body) {
      gh(["--method", "PATCH", `${issues}/comments/${id}`, "-f", `body=${body}`]);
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
