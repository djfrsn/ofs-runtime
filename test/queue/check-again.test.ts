// @module-tag data
/**
 * When a queued task is to be checked again, and what clears it (docs/queue.md, "Check again"): a
 * queue in a store of its own beside a real repository, whose branch gets commits as landings do.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { dropTask, setTask } from "../../src/queue/edits.js";
import { whyNotStart } from "../../src/queue/load.js";
import { fieldsOf, queueOf, type SomeContent } from "../../src/queue/model.js";
import { MovedReader, pathsIn } from "../../src/queue/moved.js";
import {
  checkAgain,
  lookedAt,
  sinceSection,
  timesOf,
} from "../../src/queue/rests.js";
import * as git from "../../src/registry/git.js";
import { readLanded } from "../../src/ui/server/plans/landed.js";
import { copyRepo } from "../helpers/repo-template.js";
import { gitIn, useTemp } from "../runtime/helpers.js";
import { DETAILS, openQueue, taskIn } from "./helpers.js";

const temp = useTemp();
const FILES = {
  "src/cart.ts": "one\n",
  "src/pay/card.ts": "one\n",
  "src/old.ts": "one\n",
  "docs/über.md": "one\n",
};
const MINUTE = 60_000;

/** A queue and the repository its tasks land in. `read`: git is asked, as before each reading. */
async function shop() {
  const q = openQueue(temp("check-again"));
  const repo = copyRepo(temp("check-again-repo"), FILES);
  const reader = new MovedReader();
  const main = "refs/remotes/origin/main";
  gitIn(repo, "update-ref", main, "HEAD");
  /** `branch`: one that a write is about to name, as a command gives it. */
  const read = async (branch?: string) => {
    const tip = gitIn(repo, "rev-parse", main);
    const landed = await readLanded(repo, tip);
    for (const key of landed.tickets.keys()) q.landed.add(key);
    const at = { folder: repo, tip, landed };
    Object.assign(q.facts, await reader.read(at, q.store));
    if (branch !== undefined)
      q.facts.targets = await reader.targets(at, q.store, branch);
  };
  /** Commits the files, `null` for one that is taken away, a minute later; gives the commit. */
  const makes = (
    message: string,
    files: Record<string, string | null> = {},
  ) => {
    q.later(MINUTE);
    const at = new Date(q.store.now()).toISOString();
    for (const [name, text] of Object.entries(files)) {
      const path = join(repo, name);
      mkdirSync(dirname(path), { recursive: true });
      if (text === null) rmSync(path);
      else writeFileSync(path, text);
    }
    vi.stubEnv("GIT_COMMITTER_DATE", at);
    gitIn(repo, "add", "-A");
    gitIn(repo, "commit", "-q", "--allow-empty", "-m", message);
    vi.unstubAllEnvs();
    q.later(MINUTE);
    return gitIn(repo, "rev-parse", "--short=9", "HEAD");
  };
  const lands = async (
    message: string,
    files?: Record<string, string | null>,
    branch = "main",
  ) => {
    const made = makes(message, files);
    gitIn(repo, "update-ref", `refs/remotes/origin/${branch}`, "HEAD");
    await read();
    return made;
  };
  await read();
  return {
    ...q,
    repo,
    reader,
    read,
    makes,
    lands,
    /** Adds a task whose request is this text, and reads git as the next reading does. */
    asks: async (key: string, request: string, more: SomeContent = {}) => {
      q.add(key, {}, { ...DETAILS, request, ...more });
      await read();
    },
    set: (key: string, given: SomeContent, session?: string) =>
      q.act(
        "set",
        (queue, writer) => setTask(queue, writer, key, given),
        session,
      ),
    looked: async (key: string, session?: string) => {
      const written = q.act("set", (queue) => lookedAt(queue, key), session);
      await read();
      return written;
    },
    why: (key: string) => taskIn(q, key).checkAgain,
  };
}
const ticket = (key: string) => `Do it\n\nTicket: ${key}`;

describe("pathsIn", () => {
  it("finds what may be a path in a text, and no plain word", () => {
    expect(
      pathsIn(
        "Change `src/cart.ts:12`, [the page](docs/a.md#top) and ./src/pay/. See app/[id]/page.tsx or README.md. Test the queue; ../up and /etc/x are not ours.",
      ),
    ).toEqual(
      expect.arrayContaining([
        "src/cart.ts",
        "docs/a.md",
        "src/pay",
        "app/[id]/page.tsx",
        "README.md",
      ]),
    );
    expect(pathsIn("Test the queue; ../up and /etc/x are not ours.")).toEqual(
      [],
    );
  });
});

describe("AC1: a file its request names", () => {
  it("is a reason once a commit that landed later changed it, with the newest and how many before it", async () => {
    const q = await shop();
    await q.lands("Before it was written", { "src/cart.ts": "two\n" });
    await q.asks("X-a", "Change src/cart.ts");
    await q.asks("X-b", "Change src/other.ts and the cart");
    expect(q.why("X-a")).toBeUndefined();
    await q.lands("Something else", { "src/pay/card.ts": "two\n" });
    expect(q.why("X-a")).toBeUndefined();
    await q.lands("Count the lines", { "src/cart.ts": "three\n" });
    const last = await q.lands("Sum the lines", { "src/cart.ts": "four\n" });
    expect(q.why("X-a")).toEqual([
      `src/cart.ts changed in ${last} (Sum the lines), and in 1 commit before it`,
    ]);
    expect(q.why("X-b")).toBeUndefined();
    expect(taskIn(q, "X-a").canStart).toBe(true);
  });

  it("counts a folder, a name that is not plain, and a file that was moved away, and none that was not there", async () => {
    const q = await shop();
    await q.asks(
      "X-a",
      "See src/pay/, docs/über.md, src/old.ts and src/new.ts",
    );
    const made = await q.lands("Tidy", {
      "src/pay/bank.ts": "one\n",
      "docs/über.md": "two\n",
      "src/old.ts": null,
      "src/new.ts": "one\n",
    });
    expect(q.why("X-a")?.toSorted()).toEqual([
      `docs/über.md changed in ${made} (Tidy)`,
      `src/old.ts changed in ${made} (Tidy)`,
      `src/pay changed in ${made} (Tidy)`,
    ]);
  });

  it("is looked for on the branch the task lands on", async () => {
    const q = await shop();
    gitIn(q.repo, "update-ref", "refs/remotes/origin/next", "HEAD");
    await q.asks("X-main", "Change src/cart.ts");
    await q.read("next");
    q.add(
      "X-next",
      {},
      { ...DETAILS, request: "Change src/cart.ts", branch: "next" },
    );
    await q.read();
    const made = await q.lands("On next", { "src/cart.ts": "two\n" }, "next");
    expect(q.why("X-main")).toBeUndefined();
    expect(q.why("X-next")).toEqual([
      `src/cart.ts changed in ${made} (On next)`,
    ]);
  });

  it("is found from a commit that a merge brought, and git that cannot say it is said", async () => {
    const q = await shop();
    gitIn(q.repo, "checkout", "-q", "-b", "side");
    await q.lands("On the side", { "docs/side.md": "one\n" });
    await q.asks("X-a", "Change src/cart.ts");
    gitIn(q.repo, "checkout", "-q", "main");
    q.makes("On main", { "src/cart.ts": "two\n" });
    gitIn(q.repo, "merge", "-q", "--no-ff", "-m", "Merge side", "side");
    gitIn(q.repo, "update-ref", "refs/remotes/origin/main", "HEAD");
    await q.read();
    expect(q.why("X-a")?.[0]).toMatch(/^src\/cart\.ts changed in /);

    const gone = "0123456789".repeat(4);
    const moved = q.facts.moved?.get("X-a");
    expect(moved).toBeDefined();
    const queue = queueOf(fieldsOf(q.store.queue.fields()));
    const task = queue.tasks.get("X-a");
    if (task === undefined) throw new Error("no task");
    queue.tasks.set("X-a", {
      ...task,
      rests: { commit: gone, ticket: null, at: 1, written: 1 },
    });
    q.facts.moved = new Map([["X-a", { since: gone, paths: "unread" }]]);
    expect(checkAgain(queue, q.facts, new Map(), "X-a")).toEqual([
      "git cannot say what changed since 012345678, the commit it was written at",
    ]);
  });
});

describe("AC2: a task it comes after", () => {
  it("is a reason once it landed, was dropped or got other details, after the details were saved", async () => {
    const q = await shop();
    for (const key of ["X-lands", "X-goes", "X-other", "X-same"])
      await q.asks(key, "Do it");
    await q.asks("X-a", "Do more", {
      after: ["X-lands", "X-goes", "X-other", "X-same"],
    });
    expect(q.why("X-a")).toBeUndefined();
    q.later(MINUTE);
    q.act("drop", (queue, writer) => dropTask(queue, writer, "X-goes"));
    q.set("X-other", { request: "Do another thing" });
    q.set("X-same", { note: "At night" });
    // What landed was done by a task of the factory.
    q.begun.set("X-lands", "t-1");
    const made = await q.lands(ticket("X-lands"));
    expect(q.why("X-a")).toEqual([
      `X-lands, which it comes after, landed in ${made}`,
      "X-goes, which it comes after, was dropped",
      "the details of X-other, which it comes after, were changed",
    ]);
  });

  it("is the only thing said of a task that was saved before commits were kept", async () => {
    const q = await shop();
    const { targets } = q.facts;
    delete q.facts.targets;
    q.add("X-first", {});
    q.add(
      "X-a",
      {},
      {
        ...DETAILS,
        request: "Change src/cart.ts",
        after: ["X-first"],
      },
    );
    q.facts.targets = targets ?? new Map();
    q.begun.set("X-first", "t-1");
    const made = await q.lands(ticket("X-first"), { "src/cart.ts": "two\n" });
    expect(q.why("X-a")).toEqual([
      `X-first, which it comes after, landed in ${made}`,
    ]);
  });
});

it("AC2: a document taken away from the task it comes after is a change of its details, and a look at them is none", async () => {
  const q = await shop();
  const page = {
    name: "a.md",
    title: "A",
    kind: "markdown" as const,
    size: 1,
    sha256: "0".repeat(64),
  };
  await q.asks("X-first", "Do it", { documents: [page] });
  await q.asks("X-a", "Do more", { after: ["X-first"] });
  await q.lands("Something else");
  await q.looked("X-first");
  expect(q.why("X-a")).toBeUndefined();
  q.later(MINUTE);
  q.set("X-first", { documents: [] });
  expect(q.why("X-a")).toEqual([
    "the details of X-first, which it comes after, were changed",
  ]);
});

it("AC4: only the ticket is said to hold a task: not a changed file in the Backlog", async () => {
  const q = await shop();
  await q.asks("X-a", "See src/cart.ts");
  q.move(["X-a"], "backlog");
  await q.lands("One", { "src/cart.ts": "two\n" });
  const task = taskIn(q, "X-a");
  expect(task).toMatchObject({ canStart: false });
  expect(task.checkAgain).toHaveLength(1);
  expect(task.ticketLanded).toBeUndefined();
});

it("AC5: a look while git does not say where the branch is keeps the commit that was known", async () => {
  const q = await shop();
  await q.asks("X-a", "Change src/cart.ts");
  await q.lands("One", { "src/cart.ts": "two\n" });
  const { rests } = taskIn(q, "X-a");
  delete q.facts.targets;
  expect((await q.looked("X-a")).change).toBeNull();
  expect(taskIn(q, "X-a").rests).toEqual(rests);
  expect(q.why("X-a")).toHaveLength(1);
});

describe("AC4: a ticket that is on the branch already", () => {
  it("keeps the task queued with the reason, and the lane goes on to the next", async () => {
    const q = await shop();
    await q.asks("X-a", "Do it");
    await q.asks("X-b", "Do it");
    const made = await q.lands(ticket("X-a"));
    expect(taskIn(q, "X-a")).toMatchObject({
      state: "queued",
      canStart: false,
      checkAgain: [
        `its ticket is already on the branch it lands on, in ${made}`,
      ],
    });
    expect(taskIn(q, "X-a").ticketLanded).toBe(true);
    expect(taskIn(q, "X-b").canStart).toBe(true);
    expect(q.view().pool?.next?.key).toBe("X-b");
    // What comes after it does not wait for it.
    await q.asks("X-c", "Do it", { after: ["X-a"] });
    expect(taskIn(q, "X-c").canStart).toBe(true);
  });

  it("holds one that is added or planned with such a key, until somebody says it is to be done", async () => {
    const q = await shop();
    await q.lands(ticket("X-a"));
    await q.asks("X-a", "Do it");
    expect(taskIn(q, "X-a")).toMatchObject({
      state: "queued",
      canStart: false,
    });
    await q.looked("X-a");
    expect(q.why("X-a")).toBeUndefined();
    expect(taskIn(q, "X-a").canStart).toBe(true);
    // Another commit that names it is another matter.
    await q.lands(ticket("X-a"));
    expect(taskIn(q, "X-a").canStart).toBe(false);
  });

  it("lands with the next commit that names it, once it was done all the same", async () => {
    const q = await shop();
    await q.lands(ticket("X-a"));
    await q.asks("X-a", "Do it");
    await q.looked("X-a");
    q.begun.set("X-a", "t-1");
    expect(taskIn(q, "X-a").state).toBe("started");
    await q.lands(ticket("X-a"));
    expect(taskIn(q, "X-a").state).toBe("landed");
  });
});

describe("AC5: the mark is gone", () => {
  it("when the details are saved again, by a person or an agent, and later changes count from then", async () => {
    const q = await shop();
    await q.asks("X-a", "Change src/cart.ts");
    await q.lands("One", { "src/cart.ts": "two\n" });
    expect(q.why("X-a")).toHaveLength(1);
    q.set("X-a", { request: "Change src/cart.ts, now with two" }, "s1");
    expect(q.why("X-a")).toBeUndefined();
    await q.read();
    expect(q.why("X-a")).toBeUndefined();
    const made = await q.lands("Two", { "src/cart.ts": "three\n" });
    expect(q.why("X-a")).toEqual([`src/cart.ts changed in ${made} (Two)`]);
    // The same text once more is a saving too.
    q.set("X-a", { request: "Change src/cart.ts, now with two" });
    expect(q.why("X-a")).toBeUndefined();
  });

  it("when it is said that they were looked at, which a second time changes nothing", async () => {
    const q = await shop();
    await q.asks("X-first", "Do it");
    await q.asks("X-a", "Change src/cart.ts", { after: ["X-first"] });
    q.begun.set("X-first", "t-1");
    await q.lands(ticket("X-first"), { "src/cart.ts": "two\n" });
    expect(q.why("X-a")).toHaveLength(2);
    expect((await q.looked("X-a", "s1")).change).not.toBeNull();
    expect(q.why("X-a")).toBeUndefined();
    expect((await q.looked("X-a")).change).toBeNull();
  });

  it("but not by another change of the task, nor when it is taken out and brought back", async () => {
    const q = await shop();
    await q.asks("X-a", "Change src/cart.ts");
    await q.lands("One", { "src/cart.ts": "two\n" });
    q.set("X-a", { title: "Another name" });
    await q.read();
    expect(q.why("X-a")).toHaveLength(1);
    const { change } = q.act("drop", (queue, writer) =>
      dropTask(queue, writer, "X-a"),
    );
    q.undo(change);
    await q.read();
    expect(q.why("X-a")).toHaveLength(1);
  });
});

it("AC3: what a task is told when it starts names the commit it was written at and each change", async () => {
  const q = await shop();
  await q.asks("X-a", "Change src/cart.ts");
  const written = gitIn(q.repo, "rev-parse", "--short=9", "HEAD");
  const made = await q.lands("One", { "src/cart.ts": "two\n" });
  const rows = q.store.queue.fields();
  const queue = queueOf(fieldsOf(rows));
  const task = queue.tasks.get("X-a");
  if (task === undefined) throw new Error("no task");
  expect(whyNotStart(queue, q.facts, "X-a").is).toBe("ready");
  const text = sinceSection(
    task,
    checkAgain(queue, q.facts, timesOf(rows), "X-a"),
  );
  expect(text).toContain("## Changed since this was written");
  expect(text).toContain(`at commit ${written}`);
  expect(text).toContain(`- src/cart.ts changed in ${made} (One)`);
  expect(sinceSection(task, [])).toBe("");
});

it("asks git a few times for a landing however many tasks there are, and not at all when nothing landed", async () => {
  const q = await shop();
  for (let n = 0; n < 50; n += 1)
    q.add(`X-${n}`, {}, { ...DETAILS, request: "Change src/cart.ts" });
  await q.read();
  q.makes("One", { "src/cart.ts": "two\n" });
  gitIn(q.repo, "update-ref", "refs/remotes/origin/main", "HEAD");
  const tip = gitIn(q.repo, "rev-parse", "HEAD");
  const at = { folder: q.repo, tip, landed: await readLanded(q.repo, tip) };
  const asked = vi.spyOn(git, "gitStream");
  const { moved } = await q.reader.read(at, q.store);
  expect(moved.size).toBe(50);
  expect(asked.mock.calls.length).toBeLessThanOrEqual(2);
  asked.mockClear();
  await q.reader.read(at, q.store);
  // A change that is none of the details asks nothing either.
  q.set("X-1", { title: "Another name" });
  expect((await q.reader.read(at, q.store)).moved.size).toBe(50);
  expect(asked).not.toHaveBeenCalled();
});
