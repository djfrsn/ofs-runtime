/**
 * The commits of a task as its own log has them (`GET /api/task/<id>/commits`): each with its
 * stage, its visit and its files, oldest first, and nothing the log does not hold.
 */
import { describe, expect, it } from "vitest";
import { derivedName } from "../../src/exec/derived-name.js";
import type { NewEvent } from "../../src/exec/events.js";
import type { TaskCommitsResponse } from "../../src/ui/server/api-types.js";
import { http } from "./helpers.js";
import { FIRST, OUTSIDE, pushed, SECOND, usePullHome } from "./pull-home.js";

const pullHome = usePullHome();

const committed = (
  commit: string,
  paths: string[],
  other: {
    pathCount?: number;
    repository?: string;
    added?: number;
    removed?: number;
    subject?: string;
  } = {},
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

/** What the stage said of its visit. */
const accepted = (summary: string): NewEvent => ({
  type: "output.accepted",
  payload: { visit: 1, attempt: 1, outputs: { summary } },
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
        size: null,
      },
      {
        repository: "example-org/storefront",
        commit: SECOND,
        stage: "deliver",
        visit: 1,
        at: "2026-12-24T10:00:00.000Z",
        paths: ["docs/search.md"],
        pathCount: 63,
        size: null,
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

  it("have the size the log holds, and a title each: what the stage said of that visit, else the subject", async () => {
    const started: NewEvent = {
      type: "stage.started",
      payload: {
        visit: 1,
        kind: "leaf",
        mode: "inline",
        headCommit: null,
        baseCommit: null,
      },
    };
    const subject = "ofs: deliver (task t-1)";
    const long = `Search ${"every night ".repeat(20)}`;
    const home = await pullHome(
      [],
      [
        started,
        accepted("The index is built at night. It took two tables.\n\nMore."),
        committed(FIRST, ["a.ts"], { added: 12, removed: 0, subject }),
        started,
        // Committed when the agent asked something: the stage has said nothing of it yet.
        committed(SECOND, ["b.ts"], { added: 3, removed: 4, subject }),
        accepted(long),
        committed(OUTSIDE, ["c.ts"], { added: 0, removed: 9, subject }),
      ],
    );
    const { commits } = await commitsOf(home.port, home.task);
    expect(commits.map(({ size }) => size)).toEqual([
      { added: 12, removed: 0 },
      { added: 3, removed: 4 },
      { added: 0, removed: 9 },
    ]);
    expect(commits.map(({ title }) => title)).toEqual([
      "The index is built at night",
      subject,
      derivedName(long),
    ]);
    expect(commits[2]?.title?.length).toBeLessThan(long.length);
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
