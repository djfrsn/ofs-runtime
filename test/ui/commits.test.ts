/**
 * The commits of a task as its own log has them (`GET /api/task/<id>/commits`): each with its
 * stage, its visit and its files, oldest first, and nothing the log does not hold.
 */
import { describe, expect, it } from "vitest";
import type { NewEvent } from "../../src/exec/events.js";
import type { TaskCommitsResponse } from "../../src/ui/server/api-types.js";
import { http } from "./helpers.js";
import { FIRST, OUTSIDE, pushed, SECOND, usePullHome } from "./pull-home.js";

const pullHome = usePullHome();

const committed = (
  commit: string,
  paths: string[],
  other: { pathCount?: number; repository?: string } = {},
): NewEvent => ({
  type: "workspace.committed",
  payload: {
    visit: 1,
    repository: "example-org/storefront",
    dir: "storefront",
    commit,
    paths,
    pathCount: paths.length,
    ...other,
  },
});

/** A push of the task's branch, to github.com unless `other` says else. */
const pushedTo = (
  commit: string,
  other: { host?: string; repository?: string },
): NewEvent => ({
  type: "deliver.pushed",
  payload: {
    visit: 1,
    attempt: 1,
    repository: "example-org/storefront",
    remote: "origin",
    host: "github.com",
    branch: "ofs/search",
    commit,
    ...other,
  },
});

async function commitsOf(port: number, task: string) {
  const reply = await http(port, `/api/task/${task}/commits`);
  expect(reply.status, reply.body).toBe(200);
  const answer: TaskCommitsResponse = JSON.parse(reply.body);
  return { ...answer, raw: reply.body };
}

describe("the commits of a task", () => {
  it("are those of its log, oldest first, each with its stage, its visit and its files", async () => {
    const home = await pullHome(
      [],
      [
        committed(FIRST, ["src/search/index.ts", "test/search.test.ts"]),
        committed(SECOND, ["docs/search.md"], { pathCount: 63 }),
      ],
    );
    const answer = await commitsOf(home.port, home.task);
    expect(answer.commits).toEqual([
      {
        repository: "example-org/storefront",
        commit: FIRST,
        stage: "deliver",
        visit: 1,
        at: "2026-12-24T10:00:00.000Z",
        paths: ["src/search/index.ts", "test/search.test.ts"],
        pathCount: 2,
      },
      {
        repository: "example-org/storefront",
        commit: SECOND,
        stage: "deliver",
        visit: 1,
        at: "2026-12-24T10:00:00.000Z",
        paths: ["docs/search.md"],
        pathCount: 63,
      },
    ]);
    // The folder of the worktree is of this machine, and the forge is not asked.
    expect(answer.raw).not.toContain('"dir"');
    expect(home.gh.calls()).toEqual([]);
  });

  it("have an address on the forge once the log holds a push after them, and none before", async () => {
    const home = await pullHome(
      [],
      [committed(FIRST, ["a.ts"]), pushed(FIRST), committed(SECOND, ["b.ts"])],
    );
    const { commits } = await commitsOf(home.port, home.task);
    expect(commits.map((one) => one.url)).toEqual([
      `https://github.com/example-org/storefront/commit/${FIRST}`,
      undefined,
    ]);
    await home.write([pushed(OUTSIDE)]);
    const after = await commitsOf(home.port, home.task);
    expect(after.commits[1]?.url).toBe(
      `https://github.com/example-org/storefront/commit/${SECOND}`,
    );
  });

  it.each([
    ["a push to another host", { host: "git.example.com" }, undefined],
    [
      "a push of another repository",
      { repository: "example-org/other" },
      undefined,
    ],
    ["a name no forge writes so", { repository: "../etc" }, "../etc"],
  ])("have none after %s", async (_, other, repository) => {
    const home = await pullHome(
      [],
      [
        committed(
          FIRST,
          ["a.ts"],
          repository === undefined ? {} : { repository },
        ),
        pushedTo(FIRST, other),
      ],
    );
    const { commits } = await commitsOf(home.port, home.task);
    expect(commits).toHaveLength(1);
    expect(commits[0]).not.toHaveProperty("url");
  });

  it("are none for a task that has committed nothing", async () => {
    const home = await pullHome([], []);
    expect((await commitsOf(home.port, home.task)).commits).toEqual([]);
  });

  it("are not said of a task that is not there", async () => {
    const home = await pullHome([], []);
    const reply = await http(home.port, "/api/task/t-none00/commits");
    expect(reply.status).toBe(404);
  });
});
