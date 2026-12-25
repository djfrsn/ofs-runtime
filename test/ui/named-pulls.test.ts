/**
 * The pull request beside a task in the lists (`/api/tasks`, `/api/overview`, `/api/inbox`): what
 * the log says of it and what was read of it before, and that no list ever asks the forge.
 */
import { expect, it } from "vitest";
import type { NoticedAct } from "../../src/exec/event-payloads.js";
import type { NewEvent } from "../../src/exec/events.js";
import type { NamedPullView } from "../../src/ui/server/api/named-pulls-types.js";
import { http } from "./helpers.js";
import {
  FIRST,
  forge,
  job,
  landed,
  OPENED,
  type PullHome,
  PULL_URL,
  pulled,
  pushed,
  RUNNING,
  SECOND,
  usePullHome,
} from "./pull-home.js";

const pullHome = usePullHome();
const MINUTE = 60_000;

/** The one task of `/api/tasks`, by its pull request. */
async function named(home: PullHome): Promise<NamedPullView | undefined> {
  const reply = await http(home.port, "/api/tasks");
  expect(reply.status, reply.body).toBe(200);
  const answer: { tasks: { pull?: NamedPullView }[] } = JSON.parse(reply.body);
  expect(answer.tasks).toHaveLength(1);
  return answer.tasks[0]?.pull;
}

/** A merge from outside the factory: told by somebody, or with what the runtime noticed. */
const merged = (noticed?: NoticedAct): NewEvent => ({
  type: "task.intervened",
  payload: {
    kind: "merge",
    text: "merged",
    by: "runtime",
    channel: "runtime",
    ...(noticed && { noticed }),
  },
});

const FROM_THE_LOG = {
  url: PULL_URL,
  number: 132,
  state: "open",
  head: "ofs/search",
  base: "main",
};

it("is what the log says, and the forge is asked by no list", async () => {
  const home = await pullHome([forge({ checks: [job("build")] })]);
  const pull = await named(home);
  expect(pull).toMatchObject(FROM_THE_LOG);
  expect(pull).not.toHaveProperty("title");
  expect(pull).not.toHaveProperty("changes");
  expect(pull).not.toHaveProperty("checks");
  for (const path of ["/api/overview", "/api/inbox", "/api/tasks"])
    expect((await http(home.port, path)).status).toBe(200);
  expect(home.gh.calls()).toEqual([]);
});

it("has the title, the size and the checks once the task's own page has read them, for no call more", async () => {
  const home = await pullHome([
    forge({ checks: [job("build")], files: [["src/a.ts", 12, 3]] }),
  ]);
  await home.ask();
  expect(await named(home)).toMatchObject({
    ...FROM_THE_LOG,
    title: "Build the search index at night",
    changes: { files: 1, added: 12, removed: 3 },
    checks: [{ name: "build", state: "passed" }],
  });
  expect(home.gh.calls()).toHaveLength(1);
});

it("does not go on saying that a check runs a minute after it was read, and keeps one that failed", async () => {
  const home = await pullHome([
    forge({
      checks: [
        job("test", RUNNING),
        job("lint", { conclusion: "FAILURE" }),
        job("build"),
      ],
    }),
  ]);
  await home.ask();
  const first = await named(home);
  expect(first?.checks).toHaveLength(3);
  expect(first).not.toHaveProperty("unread");
  home.later(MINUTE + 1);
  const later = await named(home);
  expect(later?.checks).toMatchObject([
    { name: "lint", state: "failed" },
    { name: "build", state: "passed" },
  ]);
  expect(later?.unread).toBe(1);
  expect(later?.title).toBe("Build the search index at night");
  expect(home.gh.calls()).toHaveLength(1);
});

it("has no check and no size of a commit that is not the last one pushed", async () => {
  const home = await pullHome([
    forge({ checks: [job("build")], files: [["src/a.ts", 12, 3]] }),
  ]);
  await home.ask();
  home.later(MINUTE);
  await home.write([pushed(SECOND), pulled(SECOND)]);
  const pull = await named(home);
  expect(pull).toMatchObject(FROM_THE_LOG);
  expect(pull).not.toHaveProperty("checks");
  expect(pull).not.toHaveProperty("changes");
});

it.each([
  ["draft", { isDraft: true }],
  ["merged", { state: "MERGED" }],
  ["closed", { state: "CLOSED" }],
] as const)("is %s where the forge said so", async (state, said) => {
  const home = await pullHome([forge(said)]);
  await home.ask();
  expect((await named(home))?.state).toBe(state);
});

it("is merged where the task's own log says that it landed", async () => {
  const home = await pullHome([forge()], [...OPENED, landed(FIRST)]);
  expect((await named(home))?.state).toBe("merged");
});

it("is merged where the runtime found it merged, until the task pushes again; a merge that was only told is not one yet", async () => {
  const home = await pullHome([forge()]);
  await home.write([merged()]);
  expect((await named(home))?.state).toBe("open");
  await home.write([merged({ in: "landing", commit: SECOND })]);
  expect((await named(home))?.state).toBe("merged");
  await home.write([pushed(SECOND), pulled(SECOND)]);
  expect((await named(home))?.state).toBe("open");
});

it("is not there for a task that opened none", async () => {
  const home = await pullHome([forge()], [pushed(FIRST)]);
  expect(await named(home)).toBeUndefined();
});
