/**
 * GitHub for the tests of the pull request outcomes example: the five answers the plugin reads, in
 * the form GitHub gives them and with made-up names, held in memory. Nothing here opens a
 * connection; `serve` puts it on a loopback port for a plugin that runs in a process of its own.
 */
import { createServer } from "node:http";

export const TOKEN = "made-up-token-0001";
export const AUTHOR = "factory-hand";

interface Review {
  readonly by: string;
  readonly state: string;
  readonly at: string;
}

interface Pull {
  readonly number: number;
  readonly created: string;
  readonly branch: string;
  updated: string;
  closed?: string;
  merged?: { at: string; sha: string };
  reviews: Review[];
}

interface Commit {
  readonly sha: string;
  readonly at: string;
  readonly message: string;
}

/** A commit id of 40 characters that is easy to tell in a failure. */
export const sha = (n: number) => n.toString(16).padStart(40, "c");

const user = (login: string) => ({ login, type: "User" });

const pullAnswer = (pull: Pull) => ({
  number: pull.number,
  state: pull.closed === undefined ? "open" : "closed",
  user: user(AUTHOR),
  created_at: pull.created,
  updated_at: pull.updated,
  closed_at: pull.closed ?? null,
  merged_at: pull.merged?.at ?? null,
  merge_commit_sha: pull.merged?.sha ?? sha(0xdead),
  base: { ref: pull.branch, sha: sha(0) },
});

const commitAnswer = ({ sha: id, at, message }: Commit) => ({
  sha: id,
  commit: {
    message,
    author: { name: "Made Up", date: at },
    committer: { name: "Made Up", date: at },
  },
});

const answer = (status: number, body: unknown, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const NOT_FOUND = () => answer(404, { message: "Not Found" });

/** The items of the page the query names, as GitHub cuts a list. */
function paged<T>(items: readonly T[], query: URLSearchParams): T[] {
  const size = Number(query.get("per_page"));
  const from = (Number(query.get("page")) - 1) * size;
  return items.slice(from, from + size);
}

export class MadeUpGitHub {
  readonly pulls = new Map<string, Pull>();
  /** By `owner/name@branch`, the oldest first. */
  readonly branches = new Map<string, Commit[]>();
  /** The path and the query of each request, in order. */
  readonly asked: string[] = [];
  /** Answers a request in place of what is written above; undefined lets it pass. */
  instead: (path: string) => Response | Error | undefined = () => undefined;

  pull(name: string, about: Partial<Pull> & { created: string }): Pull {
    const { created } = about;
    const made: Pull = {
      number: Number(name.split("#")[1]),
      branch: "main",
      updated: about.merged?.at ?? about.closed ?? created,
      reviews: [],
      ...(about.merged !== undefined && { closed: about.merged.at }),
      ...about,
    };
    this.pulls.set(name, made);
    return made;
  }

  commit(at: string, id: string, message: string, branch = "acme/shop@main") {
    const commits = this.branches.get(branch) ?? [];
    commits.push({ sha: id, at, message });
    this.branches.set(branch, commits);
  }

  /** What `fetch` is to the plugin. */
  readonly fetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const path = url.pathname.replace(/^\/api\/v3/, "");
    this.asked.push(`${path}${url.search}`);
    const other = this.instead(`${path}${url.search}`);
    if (other instanceof Error) throw other;
    if (other !== undefined) return other;
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${TOKEN}`)
      return answer(401, { message: "Bad credentials" });
    if ((init?.method ?? "GET") !== "GET") return answer(405, {});
    return this.read(path, url.searchParams);
  };

  private read(path: string, query: URLSearchParams): Response {
    const [, repo = "", rest = ""] =
      /^\/repos\/([^/]+\/[^/]+)\/(.+)$/.exec(path) ?? [];
    if (rest === "pulls") {
      const all = [...this.pulls]
        .filter(([name]) => name.startsWith(`${repo}#`))
        .map(([, pull]) => pull)
        .toSorted((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
      return answer(200, paged(all, query).map(pullAnswer));
    }
    if (rest === "commits") return this.history(repo, query);
    const [, since = "", branch = ""] =
      /^compare\/(\w+)\.\.\.(.+)$/.exec(rest) ?? [];
    if (branch !== "") return this.compare(repo, [since, branch], query);
    const [, number = "", reviews] =
      /^pulls\/(\d+)(\/reviews)?$/.exec(rest) ?? [];
    const pull = this.pulls.get(`${repo}#${number}`);
    if (pull === undefined) return NOT_FOUND();
    return reviews === undefined
      ? answer(200, pullAnswer(pull))
      : answer(
          200,
          paged(pull.reviews, query).map(({ by, state, at }) => ({
            user: user(by),
            state,
            submitted_at: at,
          })),
        );
  }

  private history(repo: string, query: URLSearchParams): Response {
    const commits = this.branches.get(`${repo}@${query.get("sha")}`);
    if (commits === undefined) return NOT_FOUND();
    const from = Date.parse(query.get("since") ?? "");
    const to = Date.parse(query.get("until") ?? "9999-01-01");
    const inside = commits
      .filter(({ at }) => Date.parse(at) >= from && Date.parse(at) <= to)
      .toReversed();
    return answer(200, paged(inside, query).map(commitAnswer));
  }

  private compare(
    repo: string,
    [since, branch]: [string, string],
    query: URLSearchParams,
  ): Response {
    const commits = this.branches.get(`${repo}@${branch}`) ?? [];
    const at = commits.findIndex(({ sha: id }) => id === since);
    if (at === -1) return NOT_FOUND();
    const gained = paged(commits.slice(at + 1), query);
    return answer(200, { commits: gained.map(commitAnswer) });
  }

  /** The same answers on a loopback port, for the setting `address`. */
  async serve(): Promise<{ address: string; close(): Promise<void> }> {
    const server = createServer((request, response) => {
      const headers = { authorization: request.headers.authorization ?? "" };
      const url = new URL(request.url ?? "/", "http://made-up.invalid");
      void this.fetch(url, { headers }).then(async (given) => {
        response.writeHead(given.status, {
          "content-type": "application/json",
        });
        response.end(await given.text());
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    // Listening on 127.0.0.1, the address is a TCP one, never the path of a pipe.
    if (!(address instanceof Object)) throw new Error("not listening");
    return {
      address: `http://127.0.0.1:${address.port}`,
      close: () =>
        new Promise((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    };
  }
}
