/**
 * The pull request of a task as the forge has it (`GET /api/task/<id>/pull-requests`): what is
 * read, which commit it is of, when it is read again, that no answer waits for the forge, and how
 * often the forge is asked.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { http } from "./helpers.js";
import {
  ASKING_MS,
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

describe("what is read of a pull request", BESIDE, () => {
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

describe("what a pull request changes", BESIDE, () => {
  it("says what it changes: how many files, their lines, and each file the answer holds", async () => {
    const home = await pullHome([
      forge({
        files: [
          ["src/search/index.ts", 41, 6],
          ["test/search.test.ts", 28, 0, "ADDED"],
          ["src/old.ts", 0, 3, "DELETED"],
          ["src/moved.ts", 0, 0, "RENAMED"],
          ["src/run.sh", 0, 0, "CHANGED"],
          ["src/new.ts", 1, 0, "A_NEW_WORD"],
        ],
        fileCount: 130,
      }),
    ]);
    expect((await home.one()).reading?.changes).toEqual({
      files: 130,
      added: 70,
      removed: 9,
      // A forge that does not say what became of a file, or says it in a word nobody knows, says nothing.
      list: [
        { path: "src/search/index.ts", added: 41, removed: 6 },
        { path: "test/search.test.ts", added: 28, removed: 0, change: "added" },
        { path: "src/old.ts", added: 0, removed: 3, change: "removed" },
        { path: "src/moved.ts", added: 0, removed: 0, change: "renamed" },
        { path: "src/run.sh", added: 0, removed: 0, change: "changed" },
        { path: "src/new.ts", added: 1, removed: 0 },
      ],
    });
    const [{ args = [] } = {}] = home.gh.calls();
    expect(args.find((arg) => arg.startsWith("query="))).toContain(
      "additions deletions changedFiles files(first: 100) { nodes { path additions deletions changeType } }",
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

describe("the commit the checks are of", BESIDE, () => {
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
    expect(againMs).toBe(12_000);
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

/** A job of the run that the push to the target started. */
const OF_PUSH = {
  checkSuite: { workflowRun: { event: "push", workflow: { name: "CI" } } },
};

describe("a change that the runtime landed itself", BESIDE, () => {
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

  it("is not somebody else's commit where the landing moved the branch to it", async () => {
    const home = await pullHome(
      [forge({ state: "MERGED", commit: SECOND, checks: [job("test")] })],
      [...OPENED, landed(SECOND)],
    );
    const { reading } = await home.one();
    expect(reading).toMatchObject({ standing: "current", state: "merged" });
    expect(reading).not.toHaveProperty("pushed");
  });

  it("leaves the pull request's own checks out on a landed commit that has others", async () => {
    const checks = [
      job("test", { conclusion: "FAILURE" }),
      job("linux", { conclusion: "CANCELLED" }),
      job("test", OF_PUSH),
    ];
    const said = { state: "MERGED", commit: SECOND, checks } as const;
    const home = await pullHome([forge(said)], [...OPENED, landed(SECOND)]);
    expect(rows((await home.one()).reading)).toEqual(["test passed"]);

    // The commits below the last of a batch have no run of a push.
    const below = await pullHome(
      [forge({ ...said, checks: [job("test")] })],
      [...OPENED, landed(SECOND)],
    );
    expect(rows((await below.one()).reading)).toEqual(["test passed"]);

    // Before it landed they are the change's own.
    const open = await pullHome([forge({ checks: checks.slice(0, 2) })]);
    expect(rows((await open.one()).reading)).toEqual([
      "test failed",
      "linux stopped",
    ]);
  });

  it("is read again while a check that is left out has not ended", async () => {
    const checks = [job("test", RUNNING), job("test", OF_PUSH)];
    const said = { state: "MERGED", commit: SECOND, checks } as const;
    const home = await pullHome([forge(said)], [...OPENED, landed(SECOND)]);
    const { pulls, againMs } = await home.ask();
    expect(rows(pulls[0]?.reading)).toEqual(["test passed"]);
    expect(againMs).toBe(12_000);
  });

  it("is not said of what was pushed after it", async () => {
    const home = await pullHome(
      [forge({ commit: SECOND })],
      [...OPENED, landed(FIRST), pushed(SECOND), pulled(SECOND)],
    );
    expect(await home.one()).not.toHaveProperty("landed");
  });
});

describe("when it is read again", BESIDE, () => {
  const wait = async (said: Parameters<typeof forge>[0], later = 0) => {
    const home = await pullHome([forge(said)]);
    home.later(later);
    return (await home.ask()).againMs;
  };

  it("is soon while a check is under way", async () => {
    expect(await wait({ checks: [job("a"), job("b", RUNNING)] })).toBe(12_000);
  });

  it("is seldom once every check of an open one has ended", async () => {
    expect(await wait({ checks: [job("a")] })).toBe(60_000);
  });

  it("is soon while a required check has not reported", async () => {
    expect(await wait({ checks: [job("a")], required: ["b"] })).toBe(12_000);
  });

  it("is soon just after a push that has no check yet", async () => {
    expect(await wait({})).toBe(12_000);
  });

  it("is seldom when no check came for a long time", async () => {
    expect(await wait({}, 20 * MINUTE)).toBe(60_000);
  });

  it("is never for a merged one whose checks have ended", async () => {
    expect(await wait({ state: "MERGED", checks: [job("a")] })).toBeUndefined();
  });

  it("is soon for a merged one with a check still under way", async () => {
    const checks = [job("a", RUNNING)];
    expect(await wait({ state: "MERGED", checks })).toBe(12_000);
  });
});

describe("an answer that does not wait for the forge", BESIDE, () => {
  it("has what the task's log knows before the forge was ever heard", async () => {
    const home = await pullHome([forge()], [...OPENED, landed(SECOND)]);
    const { pulls, againMs } = await home.look();
    expect(pulls).toEqual([
      { url: PULL_URL, number: 132, landed: { commit: SECOND } },
    ]);
    expect(againMs).toBe(ASKING_MS);
    expect((await home.one()).reading?.state).toBe("open");
  });

  it("has the last reading with its age, and the new one once it came", async () => {
    const home = await pullHome([forge({ checks: [job("a", RUNNING)] })]);
    await home.ask();
    home.gh.script([forge({ checks: [job("a")] })]);
    home.later(5 * MINUTE);
    const { now, pulls, againMs } = await home.look();
    expect(now).toBe("2026-12-24T10:06:00.000Z");
    expect(pulls[0]?.reading?.readAt).toBe("2026-12-24T10:01:00.000Z");
    expect(rows(pulls[0]?.reading)).toEqual(["a running"]);
    expect(againMs).toBe(ASKING_MS);
    const { reading } = await home.one();
    expect(reading?.readAt).toBe("2026-12-24T10:06:00.000Z");
    expect(rows(reading)).toEqual(["a passed"]);
    // However many asked while it was read.
    expect(home.gh.calls()).toHaveLength(2);
  });
});

describe("a pull request that is over", BESIDE, () => {
  it.each(["MERGED", "CLOSED"] as const)(
    "is asked for once when it is %s and its checks have ended",
    async (state) => {
      const home = await pullHome([forge({ state, checks: [job("a")] })]);
      const first = await home.ask();
      home.later(30 * 24 * 60 * MINUTE);
      const again = await home.look();
      expect(again.pulls).toEqual(first.pulls);
      expect(again.pulls[0]?.reading?.readAt).toBe("2026-12-24T10:01:00.000Z");
      expect(again).not.toHaveProperty("againMs");
      expect(home.gh.calls()).toHaveLength(1);
    },
  );

  it("is asked for again while one of its checks is under way", async () => {
    const checks = [job("a"), job("b", RUNNING)];
    const home = await pullHome([forge({ state: "MERGED", checks })]);
    await home.ask();
    home.later(MINUTE);
    await home.ask();
    expect(home.gh.calls()).toHaveLength(2);
  });

  it("is asked for again when the task pushed after it was read", async () => {
    const home = await pullHome([forge({ state: "CLOSED" })]);
    await home.ask();
    home.later(MINUTE);
    await home.write([pushed(SECOND), pulled(SECOND)]);
    home.gh.script([forge({ commit: SECOND })]);
    expect((await home.one()).reading).toMatchObject({
      commit: SECOND,
      state: "open",
    });
  });
});

describe(
  "how often a page that is left open has the forge asked",
  BESIDE,
  () => {
    /** The calls of its first minute; the forge answers in no time, which is when it is asked most. */
    const inMinute = async (said: Parameters<typeof forge>[0]) => {
      const home = await pullHome([forge(said)]);
      for (let left = MINUTE; left > 0; ) {
        const { againMs = MINUTE } = await home.ask();
        home.later(againMs);
        left -= againMs;
      }
      return home.gh.calls().length;
    };

    it("is five times a minute at most while a check is under way", async () => {
      expect(await inMinute({ checks: [job("a", RUNNING)] })).toBe(5);
    });

    it.each([
      ["answered", forge({ checks: [job("a")] }), 60_000],
      ["failed", refused("error connecting to api.github.com"), 12_000],
    ])(
      "waits its time after a read that %s later than an answer is kept",
      async (_, reply, wait) => {
        const home = await pullHome([]);
        const until = join(home.dir, "answer-now");
        home.gh.script([{ ...reply, until }]);
        expect((await home.look()).againMs).toBe(ASKING_MS);
        home.later(15_000);
        writeFileSync(until, "");
        expect((await home.ask()).againMs).toBe(wait);
        home.later(8_000);
        expect((await home.look()).againMs).toBe(wait);
        expect(home.gh.calls()).toHaveLength(1);
      },
    );

    it("is once a minute when every check of an open one has ended", async () => {
      expect(await inMinute({ checks: [job("a")] })).toBe(1);
    });
  },
);

describe("one call of the forge", BESIDE, () => {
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
    // Nobody waits for a read, so one begun by it would be the first of two.
    home.later(MINUTE);
    await home.ask();
    expect(home.gh.calls()).toHaveLength(1);
  });

  it("is of the pull request of the log, whatever the request names", async () => {
    const home = await pullHome([forge()]);
    const path = `/api/task/${home.task}/pull-requests?url=${encodeURIComponent("https://github.com/other/private/pull/1")}`;
    expect((await http(home.port, path)).status).toBe(200);
    await home.ask();
    expect(home.gh.calls()[0]?.args).toContain("owner=example-org");
  });
});
