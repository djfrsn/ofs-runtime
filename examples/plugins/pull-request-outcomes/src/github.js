// Reading GitHub: five GET requests, and what an answer that is not the one asked for means. This is
// all that would be written anew for another forge (README.md, "Another forge").

/** One thing could not be read: the message says why, in words a person reads. */
export class NotRead extends Error {}
/** The address gave no answer at all, so nothing else will be asked in this run. */
export class NoAnswer extends Error {}
/** The credential is not accepted: only a person can go on from here. */
export class Refused extends Error {}
/** GitHub asked to wait, until a time in milliseconds. */
export class Wait extends Error {
  constructor(until) {
    super("GitHub asked to wait before the rest of it was read");
    this.until = until;
  }
}
/** The run has taken the time it has. */
export class TimeIsUp extends Error {}

const ANSWER_MS = 10_000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A pull request in a list is some 20 KB, a commit some 5 KB. */
const PULLS = 30;
const COMMITS = 100;

const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

/** The host of the pull requests and the address of its API, from the setting `address`. */
export function serverOf(address) {
  const given = address.trim();
  const whole = given.includes("://") ? given : `https://${given}`;
  const url = URL.canParse(whole) ? new URL(whole) : undefined;
  const safe =
    url?.protocol === "https:" ||
    (url?.protocol === "http:" && LOCAL.includes(url.hostname));
  // The token goes there, so not over a connection that others can read.
  if (!safe) return undefined;
  return url.host === "github.com"
    ? { host: url.host, api: "https://api.github.com" }
    : { host: url.host, api: `${url.origin}/api/v3` };
}

/** When to ask again, if the answer says so; at the latest in a day, whatever it says. */
function waitOf({ status, headers }, text, now) {
  const after = headers.get("retry-after");
  const limited =
    status === 429 || (status === 403 && /rate limit/i.test(text));
  let until;
  if (after !== null)
    until = /^\d+$/.test(after) ? now + Number(after) * 1000 : Date.parse(after);
  else if (limited && headers.get("x-ratelimit-remaining") === "0")
    until = Number(headers.get("x-ratelimit-reset")) * 1000;
  else if (!limited) return undefined;
  // A limit that gives no time that can be read: GitHub's documents ask for a minute.
  if (!Number.isFinite(until)) until = now + MINUTE_MS;
  return Math.min(until, now + DAY_MS);
}

/** Why an answer is not the one asked for; `what` names the thing that was asked for. */
function problemOf(response, text, what, { host, now }) {
  const { status } = response;
  if (status === 401)
    return new Refused(`${host} refused the credential "token" (401)`);
  const until = waitOf(response, text, now);
  if (until !== undefined) return new Wait(until);
  if (status === 403)
    return new NotRead(`${host} does not let the credential read ${what} (403)`);
  if (status === 404 || status === 410)
    return new NotRead(
      `${host} does not have ${what}, or does not show it to the credential (${status})`,
    );
  return new NotRead(`${host} answered ${status} for ${what}`);
}

export class GitHub {
  /** `stopAt` is when no further request may begin. */
  constructor({ server, token, world, stopAt }) {
    this.server = server;
    this.token = token;
    this.world = world;
    this.stopAt = stopAt;
  }

  /** `holds` says whether the answer has what is read of it: a proxy may answer for the address. */
  async get(path, params, what, holds) {
    const { server, token, world } = this;
    if (world.now() >= this.stopAt) throw new TimeIsUp();
    const url = new URL(server.api + path);
    for (const [name, value] of Object.entries(params))
      if (value !== undefined) url.searchParams.set(name, String(value));
    let response;
    let text;
    try {
      response = await world.fetch(url, {
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${token}`,
          "user-agent": "ofs-pull-request-outcomes",
          "x-github-api-version": "2022-11-28",
        },
        signal: AbortSignal.timeout(ANSWER_MS),
      });
      text = await response.text();
    } catch (error) {
      // Its message is not repeated: it may hold what was sent.
      const code = error.cause?.code ?? error.name;
      throw new NoAnswer(`${server.host} did not answer (${code})`);
    }
    if (!response.ok)
      throw problemOf(response, text, what, {
        host: server.host,
        now: world.now(),
      });
    const body = jsonOf(text);
    if (!holds(body))
      throw new NotRead(
        `${server.host} answered with something else than ${what}`,
      );
    return body;
  }

  /** The pull requests of a repository, the one changed last first. */
  changed(repo, page) {
    return this.get(
      `/repos/${repo}/pulls`,
      {
        state: "all",
        sort: "updated",
        direction: "desc",
        per_page: PULLS,
        page,
      },
      `the pull requests of ${repo}`,
      Array.isArray,
    ).then((pulls) => ({ pulls, last: pulls.length < PULLS }));
  }

  pull(repo, number) {
    return this.get(
      `/repos/${repo}/pulls/${number}`,
      {},
      `pull request ${repo}#${number}`,
      (body) =>
        body?.state !== undefined &&
        body.base?.ref !== undefined &&
        (!body.merged_at || Boolean(body.merge_commit_sha)),
    );
  }

  /** The first review that is a verdict, by somebody who is not the author; undefined for none. */
  async firstReview(repo, number, author) {
    for (let page = 1; ; page += 1) {
      const reviews = await this.get(
        `/repos/${repo}/pulls/${number}/reviews`,
        { per_page: COMMITS, page },
        `the reviews of ${repo}#${number}`,
        Array.isArray,
      );
      const first = reviews.find(
        ({ state, user, submitted_at: at }) =>
          VERDICTS.includes(state) &&
          at !== undefined &&
          loginOf(user) !== loginOf(author),
      );
      if (first !== undefined)
        return { at: Date.parse(first.submitted_at), by: loginOf(first.user) };
      if (reviews.length < COMMITS) return undefined;
    }
  }

  /**
   * The commits of a branch made in a time, the newest first. The times are in milliseconds, and
   * `until` may be left out.
   */
  async history(repo, branch, { since, until }, page) {
    const commits = await this.get(
      `/repos/${repo}/commits`,
      {
        sha: branch,
        since: second(since),
        until: until && second(until),
        per_page: COMMITS,
        page,
      },
      `the commits of ${branch} in ${repo}`,
      Array.isArray,
    );
    return { commits: commits.map(commitOf), last: commits.length < COMMITS };
  }

  /** The commits a branch has gained since one of them, the oldest first, whatever their dates. */
  async gained(repo, sha, branch, page) {
    // The slashes of a branch's name are part of the path.
    const head = branch.split("/").map(encodeURIComponent).join("/");
    const { commits } = await this.get(
      `/repos/${repo}/compare/${sha}...${head}`,
      { per_page: COMMITS, page },
      `what ${branch} of ${repo} gained since ${sha.slice(0, 7)}`,
      (body) => Array.isArray(body?.commits),
    );
    return { commits: commits.map(commitOf), last: commits.length < COMMITS };
  }
}

/** A time as GitHub writes one, in whole seconds. */
const second = (time) => `${new Date(time).toISOString().slice(0, 19)}Z`;

/** A review that only comments has the state COMMENTED, and one that is not sent PENDING. */
const VERDICTS = ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"];

/** GitHub gives no user for an account that was deleted, and shows it as `ghost`. */
const loginOf = (user) => user?.login ?? "ghost";

function jsonOf(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const commitOf = ({ sha, commit: { message, committer, author } }) => ({
  sha,
  message,
  at: Date.parse((committer ?? author).date),
});

/** The number a commit's title ends with, `(#123)`; undefined for none. */
export function numberOf({ message }) {
  const [title = ""] = message.split("\n", 1);
  const [, number] = /\(#(\d+)\)$/.exec(title.trimEnd()) ?? [];
  return number === undefined ? undefined : Number(number);
}

/** The commits a commit says it reverts, as git writes it. */
export const revertsOf = ({ message }) =>
  [...message.matchAll(/This reverts commit\s+([0-9a-f]{7,40})\b/g)].map(
    ([, sha]) => sha,
  );
