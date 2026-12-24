/**
 * The pull request of a task as the forge has it (`GET /api/task/<id>/pull-requests`): what is
 * read, which commit it is of, when it is read again, and that it is asked for once.
 */
import { describe, expect, it } from "vitest";
import { http } from "./helpers.js";
import {
  FIRST,
  forge,
  job,
  landed,
  OPENED,
  OUTSIDE,
  pulled,
  PULL_URL,
  pushed,
  refused,
  RUNNING,
  SECOND,
  usePullHome,
} from "./pull-home.js";

const pullHome = usePullHome();
const MINUTE = 60_000;

/** The names of the checks in their order, each with its state. */
const rows = (reading?: { checks: { name: string; state: string }[] }) =>
  reading?.checks.map(({ name, state }) => `${name} ${state}`);

describe("what is read of a pull request", () => {
  it("is its title, its words, its state, its commit and each check, in one call", async () => {
    const home = await pullHome([
      forge({
        checks: [
          job("build"),
          job("test", {
            ...RUNNING,
            isRequired: true,
            steps: {
              nodes: [
                { name: "Install", status: "COMPLETED", conclusion: "SUCCESS" },
                { name: "Run tests", status: "IN_PROGRESS", conclusion: null },
              ],
            },
          }),
        ],
      }),
    ]);
    const answer = await home.ask();
    expect(answer.pulls).toEqual([
      {
        url: PULL_URL,
        number: 132,
        reading: {
          readAt: "2026-12-24T10:01:00.000Z",
          title: "Build the search index at night",
          body: "The index is swapped when it is whole.",
          state: "open",
          commit: FIRST,
          standing: "current",
          unread: 0,
          checks: [
            {
              name: "test",
              state: "running",
              required: true,
              detail: "Run tests",
              by: "GitHub Actions",
              startedAt: "2026-12-24T09:58:00Z",
              url: "https://github.com/example-org/storefront/actions/runs/1/job/4",
            },
            {
              name: "build",
              state: "passed",
              required: false,
              detail: "CI",
              by: "GitHub Actions",
              startedAt: "2026-12-24T09:58:00Z",
              endedAt: "2026-12-24T09:59:02Z",
              url: "https://github.com/example-org/storefront/actions/runs/1/job/5",
            },
          ],
        },
      },
    ]);
    const calls = home.gh.calls();
    expect(calls).toHaveLength(1);
    const { args = [] } = calls[0] ?? {};
    expect(args.slice(0, 4)).toEqual([
      "api",
      "graphql",
      "--hostname",
      "github.com",
    ]);
    expect(args.find((arg) => arg.startsWith("query="))).toMatch(
      /^query=query\(/,
    );
    expect(args.slice(-5)).toEqual([
      "owner=example-org",
      "-f",
      "name=storefront",
      "-F",
      "number=132",
    ]);
  });

  it.each([
    ["draft", { isDraft: true }],
    ["merged", { state: "MERGED" }],
    ["closed", { state: "CLOSED", isDraft: true }],
  ] as const)("calls one that is %s that", async (state, said) => {
    const home = await pullHome([forge(said)]);
    expect((await home.one()).reading?.state).toBe(state);
  });

  it("has no pull request to say anything of before the task delivered", async () => {
    const home = await pullHome([forge()], [pushed(FIRST)]);
    const { pulls, againMs } = await home.ask();
    expect(pulls).toEqual([]);
    expect(againMs).toBeUndefined();
    expect(home.gh.calls()).toEqual([]);
  });

  it("is of each of two pull requests, the one delivered to last at the end", async () => {
    const other = PULL_URL.replace("132", "140");
    const home = await pullHome(
      [forge()],
      [...OPENED, pushed(SECOND), pulled(SECOND, other), pulled(SECOND)],
    );
    const { pulls } = await home.ask();
    expect(pulls.map(({ number }) => number)).toEqual([140, 132]);
    expect(home.gh.calls()).toHaveLength(2);
  });
});

describe("what a pull request changes", () => {
  it("says what it changes: how many files, their lines, and each file the answer holds", async () => {
    const home = await pullHome([
      forge({
        files: [
          ["src/search/index.ts", 41, 6],
          ["test/search.test.ts", 28, 0],
        ],
        fileCount: 130,
      }),
    ]);
    expect((await home.one()).reading?.changes).toEqual({
      files: 130,
      added: 69,
      removed: 6,
      list: [
        { path: "src/search/index.ts", added: 41, removed: 6 },
        { path: "test/search.test.ts", added: 28, removed: 0 },
      ],
    });
    const [{ args = [] } = {}] = home.gh.calls();
    expect(args.find((arg) => arg.startsWith("query="))).toContain(
      "additions deletions changedFiles files(first: 100) { nodes { path additions deletions } }",
    );
    expect(home.gh.calls()).toHaveLength(1);
  });

  it("says the checks and nothing of the change when the forge kept the change back", async () => {
    const whole = forge({
      checks: [job("test")],
      files: [["src/search/index.ts", 41, 6]],
    });
    const errors = [{ path: ["repository", "pullRequest", "files"] }];
    const stdout = JSON.stringify({
      ...JSON.parse(whole.stdout ?? ""),
      errors,
    });
    // As `gh` ends when the forge answers with an error beside its data.
    const home = await pullHome([
      refused("gh: Something went wrong", 1, stdout),
    ]);
    const { reading } = await home.one();
    expect(rows(reading)).toEqual(["test passed"]);
    expect(reading).not.toHaveProperty("changes");
  });

  it("says nothing of the change where the forge's answer leaves it out", async () => {
    const home = await pullHome([forge()]);
    expect((await home.one()).reading).not.toHaveProperty("changes");
  });
});

describe("the commit the checks are of", () => {
  it("is named as an older one, without its checks, when the task pushed again", async () => {
    const home = await pullHome(
      [forge({ checks: [job("test")] })],
      [...OPENED, pushed(SECOND), pulled(SECOND)],
    );
    const { pulls, againMs } = await home.ask();
    expect(pulls[0]?.reading).toMatchObject({
      commit: FIRST,
      standing: "behind",
      pushed: SECOND,
      checks: [],
    });
    expect(againMs).toBe(10_000);
  });

  it("is named as another's when the task never pushed it", async () => {
    const home = await pullHome([
      forge({ commit: OUTSIDE, checks: [job("test")] }),
    ]);
    const { reading } = await home.one();
    expect(reading).toMatchObject({ standing: "other", pushed: FIRST });
    expect(rows(reading)).toEqual(["test passed"]);
  });

  it("is an older one too when the forge itself knows a newer head", async () => {
    const home = await pullHome([
      forge({ head: OUTSIDE, checks: [job("test")] }),
    ]);
    expect((await home.one()).reading).toMatchObject({
      commit: FIRST,
      standing: "behind",
      pushed: OUTSIDE,
      checks: [],
    });
  });
});

describe("a change that the runtime landed itself", () => {
  it("is said to have landed though the forge closed its pull request", async () => {
    const home = await pullHome(
      [forge({ state: "CLOSED", checks: [job("test")] })],
      [...OPENED, landed(SECOND)],
    );
    const { pulls, againMs } = await home.ask();
    expect(pulls[0]?.landed).toEqual({ commit: SECOND });
    expect(pulls[0]?.reading?.state).toBe("closed");
    expect(againMs).toBeUndefined();
  });

  it("is not said of what was pushed after it", async () => {
    const home = await pullHome(
      [forge({ commit: SECOND })],
      [...OPENED, landed(FIRST), pushed(SECOND), pulled(SECOND)],
    );
    expect(await home.one()).not.toHaveProperty("landed");
  });
});

describe("when it is read again", () => {
  const wait = async (said: Parameters<typeof forge>[0], later = 0) => {
    const home = await pullHome([forge(said)]);
    home.later(later);
    return (await home.ask()).againMs;
  };

  it("is soon while a check is under way", async () => {
    expect(await wait({ checks: [job("a"), job("b", RUNNING)] })).toBe(10_000);
  });

  it("is seldom once every check of an open one has ended", async () => {
    expect(await wait({ checks: [job("a")] })).toBe(60_000);
  });

  it("is soon while a required check has not reported", async () => {
    expect(await wait({ checks: [job("a")], required: ["b"] })).toBe(10_000);
  });

  it("is soon just after a push that has no check yet", async () => {
    expect(await wait({})).toBe(10_000);
  });

  it("is seldom when no check came for a long time", async () => {
    expect(await wait({}, 20 * MINUTE)).toBe(60_000);
  });

  it("is never for a merged one whose checks have ended", async () => {
    expect(await wait({ state: "MERGED", checks: [job("a")] })).toBeUndefined();
  });

  it("is soon for a merged one with a check still under way", async () => {
    const checks = [job("a", RUNNING)];
    expect(await wait({ state: "MERGED", checks })).toBe(10_000);
  });
});

describe("one call of the forge", () => {
  it("serves the tabs that ask together, and those that ask a moment later", async () => {
    const home = await pullHome([forge({ checks: [job("a", RUNNING)] })]);
    await Promise.all([home.ask(), home.ask(), home.ask()]);
    home.later(5_000);
    await home.ask();
    expect(home.gh.calls()).toHaveLength(1);
    home.later(5_000);
    expect((await home.one()).reading?.readAt).toBe("2026-12-24T10:01:10.000Z");
    expect(home.gh.calls()).toHaveLength(2);
  });

  it("does not serve what was read before the task pushed again", async () => {
    const home = await pullHome([forge({ checks: [job("a")] })]);
    await home.ask();
    home.later(1_000);
    await home.write([pushed(SECOND), pulled(SECOND)]);
    home.gh.script([forge({ commit: SECOND, checks: [job("a", RUNNING)] })]);
    const { reading } = await home.one();
    expect(reading).toMatchObject({ commit: SECOND, standing: "current" });
  });

  it("is not made for a page of another site", async () => {
    const home = await pullHome([forge()]);
    const path = `/api/task/${home.task}/pull-requests`;
    const headers = { "Sec-Fetch-Site": "cross-site" };
    const reply = await http(home.port, path, { headers });
    expect(reply.status).toBe(403);
    expect(home.gh.calls()).toEqual([]);
  });

  it("is of the pull request of the log, whatever the request names", async () => {
    const home = await pullHome([forge()]);
    const path = `/api/task/${home.task}/pull-requests?url=${encodeURIComponent("https://github.com/other/private/pull/1")}`;
    expect((await http(home.port, path)).status).toBe(200);
    expect(home.gh.calls()[0]?.args).toContain("owner=example-org");
  });
});
