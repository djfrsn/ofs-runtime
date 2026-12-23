/**
 * `examples/claim-factory`: the issues of a GitHub repository as a work source with a claim. The
 * claim is a comment decided after it is written (the earliest holds the issue), so what these
 * tests hold is the decision: two claimants, every order of their calls, one holder. GitHub is a
 * list in memory here and a scripted `gh` for the one test of the command; nothing reaches the
 * network.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  claim,
  type ClaimAnswer,
  type ClaimApi,
  claimBody,
  claimsIn,
  type Comment,
  issueOf,
  itemsOf,
} from "../../examples/claim-factory/source/github.mjs";
import { fakeGh } from "../helpers/fake-gh.js";
import { cli, useTemp } from "./helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/claim-factory", import.meta.url),
);

/** One issue's comments and assignees, as every claimant reads and writes them. */
class Issue {
  comments: Comment[] = [];
  assigned: string[] = [];
  private nextId = 1;

  add(login: string, body: string, association = "MEMBER"): void {
    this.comments.push({
      id: this.nextId,
      body,
      created_at: `2026-03-04T10:00:0${this.nextId}Z`,
      author_association: association,
      login,
    });
    this.nextId += 1;
  }
}

/**
 * Lets the calls of several claimants through in a given order: `order` names whose call is next.
 * A claimant that has ended is passed over, and past the end of the order every call goes at once.
 */
class Turns {
  private at = 0;
  private readonly ended = new Set<string>();
  private waiting: Array<() => void> = [];
  private readonly order: readonly string[];

  constructor(order: readonly string[]) {
    this.order = order;
  }

  async take(who: string): Promise<void> {
    for (;;) {
      while (this.ended.has(this.order[this.at] ?? "")) this.at += 1;
      const next = this.order[this.at];
      if (next === undefined || next === who) break;
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.at += 1;
    this.wake();
  }

  end(who: string): void {
    this.ended.add(who);
    this.wake();
  }

  private wake(): void {
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) resolve();
  }
}

/** The calls of one claimant against the issue; `stale` hides others' comments from its reads. */
function apiOf(
  issue: Issue,
  login: string,
  turns: Turns,
  stale = false,
  association = "MEMBER",
): ClaimApi {
  return {
    comments: async () => {
      await turns.take(login);
      return issue.comments
        .filter((c) => !stale || c.login === login)
        .map((c) => ({ ...c }));
    },
    comment: async (_number, body) => {
      await turns.take(login);
      issue.add(login, body, association);
    },
    remove: async (id) => {
      await turns.take(login);
      issue.comments = issue.comments.filter((c) => c.id !== id);
    },
    assign: async () => {
      await turns.take(login);
      issue.assigned.push(login);
    },
  };
}

/** Every order of three calls of `a` and three of `b`. */
function orders(a = 3, b = 3): string[][] {
  if (a === 0 && b === 0) return [[]];
  return [
    ...(a > 0 ? orders(a - 1, b).map((rest) => ["alex", ...rest]) : []),
    ...(b > 0 ? orders(a, b - 1).map((rest) => ["sam", ...rest]) : []),
  ];
}

/** Both claim issue 7 at once, their calls in `order`. */
async function race(
  order: readonly string[],
  options: { staleFor?: string } = {},
): Promise<{ issue: Issue; answers: Record<string, ClaimAnswer> }> {
  const issue = new Issue();
  const turns = new Turns(order);
  const answers: Record<string, ClaimAnswer> = {};
  await Promise.all(
    ["alex", "sam"].map(async (login) => {
      try {
        answers[login] = await claim(
          apiOf(issue, login, turns, options.staleFor === login),
          { number: 7, claimant: `${login}/r-${login}`, branch: "ofs/I-7" },
        );
      } finally {
        turns.end(login);
      }
    }),
  );
  return { issue, answers };
}

describe("examples/claim-factory", () => {
  it("validates", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("lists a labelled issue of someone with access, with the ticket its branch comes from", () => {
    const issue = {
      number: 7,
      title: "Refresh the list",
      html_url: "https://example.test/issues/7",
      author_association: "MEMBER",
      labels: [{ name: "factory" }],
      body: "The list is stale.\n\n## Acceptance criteria\n\n1. Given a poll, then the list shows it.",
    };
    expect(itemsOf([issue], "factory")).toEqual([
      {
        key: "issue-7",
        ticket: "I-7",
        request:
          "Refresh the list\n\nThe list is stale.\n\nFrom issue 7: https://example.test/issues/7",
        criteria: ["Given a poll, then the list shows it."],
      },
    ]);
    expect(
      itemsOf([{ ...issue, author_association: "NONE" }], "factory"),
    ).toEqual([]);
    expect(itemsOf([issue], "other")).toEqual([]);
    expect(issueOf("I-7")).toBe(7);
    expect(issueOf("I-7-t-k3m9qa")).toBeUndefined();
  });
});

describe("the claim on an issue", () => {
  it("gives the issue to exactly one of two claimants, in every order of their calls", async () => {
    const all = orders();
    expect(all).toHaveLength(20);
    for (const order of all) {
      const { issue, answers } = await race(order);
      const said = order.join(" ");
      const winners = Object.entries(answers).filter(([, a]) => a.claimed);
      expect(winners, said).toHaveLength(1);
      const [winner] = winners[0] ?? [];
      const loser = winner === "alex" ? "sam" : "alex";
      // The loser is told who holds the issue, and took its own claim back.
      expect(answers[loser], said).toEqual({
        claimed: false,
        by: `${winner} (${winner}/r-${winner})`,
        since: "2026-03-04T10:00:01Z",
      });
      expect(
        claimsIn(issue.comments).map((c) => c.login),
        said,
      ).toEqual([winner]);
      expect(issue.assigned, said).toEqual([winner]);
    }
  });

  it("answers the holder again without writing, so a claim asked for twice is one claim", async () => {
    const issue = new Issue();
    const turns = new Turns([]);
    const ask = { number: 7, claimant: "alex/r-alex", branch: "ofs/I-7" };
    expect(await claim(apiOf(issue, "alex", turns), ask)).toEqual({
      claimed: true,
    });
    expect(await claim(apiOf(issue, "alex", turns), ask)).toEqual({
      claimed: true,
    });
    expect(issue.comments).toHaveLength(1);
    // Another runtime of the same account is another claimant.
    expect(
      await claim(apiOf(issue, "alex", turns), {
        ...ask,
        claimant: "alex/r-other",
      }),
    ).toMatchObject({ claimed: false, by: "alex (alex/r-alex)" });
  });

  it("does not count a marker written by someone without access to the repository", async () => {
    const issue = new Issue();
    issue.add("stranger", claimBody("stranger/r-x", "ofs/I-7"), "NONE");
    expect(
      await claim(apiOf(issue, "alex", new Turns([])), {
        number: 7,
        claimant: "alex/r-alex",
        branch: "ofs/I-7",
      }),
    ).toEqual({ claimed: true });
  });

  it("leaves no comment behind when the claimant's own account has no access", async () => {
    const issue = new Issue();
    const ask = { number: 7, claimant: "guest/r-guest", branch: "ofs/I-7" };
    // Asked at every poll: each time the claim is refused with the reason, and nothing stays.
    for (let poll = 1; poll <= 3; poll += 1) {
      await expect(
        claim(apiOf(issue, "guest", new Turns([]), false, "NONE"), ask),
      ).rejects.toThrow(
        "the account guest is not an owner, member or collaborator",
      );
      expect(issue.comments).toEqual([]);
    }
  });

  it("cannot decide when a claimant's second read does not show the other's earlier claim", async () => {
    // What the comment cannot guarantee: sam's reads lag behind alex's write, and both hold the
    // issue. The tasks' common branch is the guard that is left (docs/execution.md).
    const { answers } = await race(
      ["alex", "alex", "alex", "sam", "sam", "sam"],
      { staleFor: "sam" },
    );
    expect(answers).toEqual({
      alex: { claimed: true },
      sam: { claimed: true },
    });
  });

  it("makes its calls through gh api and prints one JSON object", () => {
    const own = {
      id: 5,
      body: claimBody("alex/r-k3m9qa", "ofs/I-7"),
      created_at: "2026-03-04T10:00:01Z",
      author_association: "MEMBER",
      login: "octo",
    };
    const gh = fakeGh(temp("gh"), [
      { match: ["api"], stdout: "", once: true },
      { match: ["api"], stdout: "{}\n", once: true },
      { match: ["api"], stdout: `${JSON.stringify([own])}\n`, once: true },
      { match: ["api"], stdout: "octo\n", once: true },
      { match: ["api"], stdout: "{}\n" },
    ]);
    const out = execFileSync(process.execPath, ["source/claim.mjs"], {
      cwd: EXAMPLE,
      encoding: "utf8",
      env: {
        ...process.env,
        ...gh.env,
        OFS_CLAIMANT: "alex/r-k3m9qa",
        OFS_ITEM_KEY: "issue-7",
        OFS_ITEM_TICKET: "I-7",
        OFS_ITEM_BRANCH: "ofs/I-7",
      },
    });
    expect(JSON.parse(out)).toEqual({ claimed: true });
    const calls = gh.calls().map((c) => c.args);
    expect(calls.map((args) => args.slice(0, 4).join(" "))).toEqual([
      "api --method GET repos/example/demo-app/issues/7/comments",
      "api --method POST repos/example/demo-app/issues/7/comments",
      "api --method GET repos/example/demo-app/issues/7/comments",
      "api user --jq .login",
      "api --method POST repos/example/demo-app/issues/7/assignees",
    ]);
    expect(calls[1]?.at(-1)).toBe(`body=${own.body}`);
    expect(calls[4]?.at(-1)).toBe("assignees[]=octo");
  });
});
