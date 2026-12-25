/**
 * The checks of a pull request as rows: each once, in a state that never claims more than the
 * forge said, the ones that matter first; and what a read that failed leaves.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { failureOf } from "../../src/ui/server/pull-forge.js";
import {
  FIRST,
  forge,
  job,
  OPENED,
  pulled,
  refused,
  RUNNING,
  usePullHome,
} from "./pull-home.js";

const pullHome = usePullHome();
const FAILED = { conclusion: "FAILURE" };

async function rowsOf(said: Parameters<typeof forge>[0]) {
  const { reading } = await (await pullHome([forge(said)])).one();
  return reading?.checks.map(
    ({ name, state, required }) =>
      `${name} ${state}${required ? " required" : ""}`,
  );
}

/** What an outside service said of the commit, as the forge lists it. */
const status = (context: string, state: string, targetUrl: string) => ({
  kind: "StatusContext",
  context,
  state,
  description: "2 pages changed",
  targetUrl,
  createdAt: "2026-12-24T09:58:00Z",
  isRequired: false,
});

/** Why there is no answer from a `gh` that did not end by itself. */
const ended = (stderr: string) => failureOf({ code: null, stdout: "", stderr });

describe("the checks of a commit", () => {
  it("count a job that ran again once, by its newest attempt", async () => {
    const early = { startedAt: "2026-12-24T09:00:00Z" };
    const checks = [
      job("linux (1)"),
      job("linux (1)", { ...FAILED, ...early }),
      job("linux (2)", { ...FAILED, ...early }),
      job("linux (2)", { ...RUNNING, status: "QUEUED", startedAt: null }),
    ];
    expect(await rowsOf({ checks })).toEqual([
      "linux (2) queued",
      "linux (1) passed",
    ]);
  });

  it("keep two jobs of one name apart when they are of two workflows", async () => {
    const workflowRun = { event: "push", workflow: { name: "Nightly" } };
    const checkSuite = { app: { name: "GitHub Actions" }, workflowRun };
    const checks = [job("test"), job("test", { ...FAILED, checkSuite })];
    expect(await rowsOf({ checks })).toEqual(["test failed", "test passed"]);
  });

  it("stand with the required first and a failed one of them on top", async () => {
    const checks = [
      job("a-passed"),
      job("b-failed", FAILED),
      job("c-required"),
      job("d-required", RUNNING),
      job("e-required", FAILED),
      job("f-skipped", { conclusion: "SKIPPED" }),
    ];
    const required = ["c-required", "d-required", "e-required", "g-required"];
    expect(await rowsOf({ checks, required })).toEqual([
      "e-required failed required",
      "d-required running required",
      "g-required expected required",
      "c-required passed required",
      "b-failed failed",
      "a-passed passed",
      "f-skipped skipped",
    ]);
  });

  it.each([
    ["CANCELLED", "stopped"],
    ["STALE", "stopped"],
    ["SOMETHING_NEW", "stopped"],
    [null, "stopped"],
    ["TIMED_OUT", "failed"],
    ["ACTION_REQUIRED", "failed"],
    ["NEUTRAL", "skipped"],
  ])("call a check that ended as %s %s", async (conclusion, state) => {
    expect(await rowsOf({ checks: [job("a", { conclusion })] })).toEqual([
      `a ${state}`,
    ]);
  });

  it("name the step a job failed at", async () => {
    const steps = {
      nodes: [
        { name: "Install", status: "COMPLETED", conclusion: "SUCCESS" },
        { name: "Run tests", status: "COMPLETED", conclusion: "FAILURE" },
        { name: "Report", status: "COMPLETED", conclusion: "SKIPPED" },
      ],
    };
    const home = await pullHome([
      forge({ checks: [job("test", { ...FAILED, steps })] }),
    ]);
    expect((await home.one()).reading?.checks[0]?.detail).toBe("Run tests");
  });

  it("are said without their steps when the forge kept those back", async () => {
    const whole = forge({ checks: [job("test", FAILED)] });
    const errors = [
      {
        path: ["repository", "pullRequest", "commits", "nodes", 0].concat([
          "commit",
          "checkSuites",
        ]),
      },
    ];
    const answer = { ...JSON.parse(whole.stdout ?? ""), errors };
    const { commit } = answer.data.repository.pullRequest.commits.nodes[0];
    commit.checkSuites = null;
    const home = await pullHome([
      refused("gh: Something went wrong", 1, JSON.stringify(answer)),
    ]);
    expect((await home.one()).reading?.checks).toMatchObject([
      { name: "test", state: "failed", detail: "CI" },
    ]);
  });

  it("have the statuses of outside services among them, linked only to https", async () => {
    const checks = [
      status("preview", "SUCCESS", "https://preview.example.com/7"),
      status("scan", "PENDING", "http://scan.example.com/7"),
      status("script", "ERROR", "javascript:alert(1)"),
      status("signed", "FAILURE", "https://a:b@example.com/7"),
    ];
    const { reading } = await (await pullHome([forge({ checks })])).one();
    const common = { required: false, detail: "2 pages changed" };
    expect(reading?.checks).toEqual([
      { name: "script", state: "failed", ...common },
      { name: "signed", state: "failed", ...common },
      { name: "scan", state: "running", ...common },
      {
        name: "preview",
        state: "passed",
        ...common,
        url: "https://preview.example.com/7",
      },
    ]);
  });

  it("say how many were not read, and call none of them missing", async () => {
    const checks = [job("a")];
    const said = { checks, total: 121, rollup: "PENDING", required: ["b"] };
    const home = await pullHome([forge(said)]);
    const { pulls, againMs } = await home.ask();
    expect(pulls[0]?.reading).toMatchObject({ unread: 120 });
    expect(pulls[0]?.reading?.checks.map(({ name }) => name)).toEqual(["a"]);
    expect(againMs).toBe(12_000);
  });
});

describe("a read that failed", () => {
  it.each([
    ["error connecting to api.github.com", 1, "offline"],
    [
      "To get started with GitHub CLI, please run:  gh auth login",
      4,
      "signed-out",
    ],
    ["gh: Bad credentials (HTTP 401)", 1, "signed-out"],
    [
      "gh: API rate limit exceeded for user ID 1. (HTTP 403)",
      1,
      "rate-limited",
    ],
    ["gh: You have exceeded a secondary rate limit", 1, "rate-limited"],
    [
      "gh: Could not resolve to a Repository with the name 'a/b'.",
      1,
      "not-readable",
    ],
    ["gh: Resource not accessible by personal access token", 1, "not-readable"],
    ["something nobody foresaw", 1, "unexpected"],
  ])("with %j is one plain reason", (stderr, code, reason) => {
    expect(failureOf({ code, stdout: "", stderr })).toBe(reason);
  });

  it("because gh ran out of time, or could not be started, says which", () => {
    expect(ended("Command failed: gh api graphql")).toBe("timeout");
    expect(ended("spawn /opt/bin/gh EACCES")).toBe("no-gh");
  });

  it("leaves the last good reading with its own age", async () => {
    const home = await pullHome([forge({ checks: [job("test")] })]);
    await home.ask();
    home.gh.script([refused("error connecting to api.github.com")]);
    home.later(60_000);
    const { pulls, againMs } = await home.ask();
    expect(pulls[0]?.reading?.readAt).toBe("2026-12-24T10:01:00.000Z");
    expect(pulls[0]?.reading?.checks).toHaveLength(1);
    expect(pulls[0]?.failed).toEqual({
      reason: "offline",
      at: "2026-12-24T10:02:00.000Z",
    });
    expect(againMs).toBe(12_000);
  });

  it("is forgotten when the next one works", async () => {
    const home = await pullHome([refused("error connecting")]);
    expect(await home.one()).toHaveProperty("failed.reason", "offline");
    home.gh.script([forge()]);
    home.later(10_000);
    expect(await home.one()).not.toHaveProperty("failed");
  });

  it("because of too many requests is not made again for a minute", async () => {
    const home = await pullHome([refused("API rate limit exceeded")]);
    await home.ask();
    home.later(30_000);
    expect((await home.ask()).againMs).toBe(60_000);
    expect(home.gh.calls()).toHaveLength(1);
  });

  it("says that there is no gh on a machine without one", async () => {
    const home = await pullHome([], OPENED, { found: false });
    const one = await home.one();
    expect(one.failed?.reason).toBe("no-gh");
    expect(one).not.toHaveProperty("reading");
  });

  it("says nothing of the checks when the forge kept a part of them back", async () => {
    const whole = forge({ checks: [job("test")] });
    const errors = [{ path: ["repository", "pullRequest", "commits"] }];
    const stdout = JSON.stringify({
      ...JSON.parse(whole.stdout ?? ""),
      errors,
    });
    const said = "gh: Resource not accessible by integration";
    const home = await pullHome([refused(said, 1, stdout)]);
    const one = await home.one();
    expect(one).not.toHaveProperty("reading");
    expect(one.failed?.reason).toBe("not-readable");
  });

  it("is made of no address that is not a pull request's", async () => {
    const urls = [
      "http://github.com/example-org/storefront/pull/132",
      "https://github.com/example-org/storefront/pull/132/../../132",
      "https://github.com@forge.example.com/a/b/pull/132",
      "https://--hostname/a/b/pull/132",
    ];
    const home = await pullHome(
      [forge()],
      urls.map((url) => pulled(FIRST, url)),
    );
    const { pulls, againMs } = await home.ask();
    expect(pulls.map(({ failed }) => failed?.reason)).toEqual(
      urls.map(() => "no-address"),
    );
    expect(againMs).toBeUndefined();
    expect(home.gh.calls()).toEqual([]);
  });

  it("passes on nothing of what gh printed, and no folder or credential of this machine", async () => {
    const secret = "tok_of_this_machine_5b1d";
    const home = await pullHome([], OPENED, { env: { SOME_TOKEN: secret } });
    const own = join(home.dir, "home", "config.yaml");
    home.gh.script([refused(`token ${secret} in ${own}: Authorization: x`)]);
    const failed = await home.ask();
    expect(failed.raw).not.toContain(secret);
    expect(failed.raw).not.toContain(home.dir);
    expect(failed.raw).not.toContain("Authorization");
    const words = `See ${own}, ${secret} and /api/task/t-1.`;
    const checks = [job(`run ${own}`, { title: secret })];
    home.gh.script([forge({ title: words, body: words, checks })]);
    home.later(60_000);
    const read = await home.ask();
    expect(read.raw).not.toContain(secret);
    expect(read.raw).not.toContain(home.dir);
    // A route in the words of a pull request is no folder of this machine.
    expect(read.pulls[0]?.reading?.body).toContain("/api/task/t-1");
  });
});
