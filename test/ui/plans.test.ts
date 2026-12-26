// @module-tag ordinary
/**
 * The plans kept as files on a branch (`GET /api/factory/<id>/plans`), read from a real repository
 * and a real store (`plans-home.ts`).
 */
import {
  appendFileSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlansResponse } from "../../src/ui/server/plans/types.js";
import { gitIn, useTemp } from "../runtime/helpers.js";
import {
  COMPLETED,
  commit,
  FIRST,
  listen,
  planned as plannedIn,
  pulled,
  PULLS,
  SECOND,
  soon,
} from "./plans-home.js";

const temp = useTemp();
afterEach(() => vi.unstubAllEnvs());

const planned = (plans?: Record<string, string>) =>
  plannedIn(temp("plans"), plans);

/** Every task of an answer by its key. */
const byKey = ({ plans }: PlansResponse) =>
  Object.fromEntries(
    (plans ?? [])
      .flatMap(({ groups }) => groups)
      .flatMap(({ tasks }) => tasks)
      .map((task) => [task.key, task]),
  );

describe("the answer about the plans kept as files", () => {
  it("AC1: are given in the order of their files, with the state of each task and the count of each group", async () => {
    const shop = await planned({
      "10-second.yaml": SECOND,
      "02-first.yaml": FIRST,
      "notes.md": "no plan",
    });
    shop.lands("Old work (#3)", "Merge pull request #5 from example-org/old");
    const answer = await shop.read(await shop.open());
    expect(answer.factory).toEqual({
      id: shop.factory.id,
      name: "shop-factory",
    });
    expect(answer.unread).toEqual([]);
    expect(answer.plans).toEqual([
      {
        file: "02-first.yaml",
        plan: "first",
        goal: "Search that finds things",
        count: { done: 2, running: 0, total: 7 },
        groups: [
          {
            group: "index",
            title: "The index",
            count: { done: 1, running: 0, total: 4 },
            tasks: [
              {
                key: "X-index",
                title: "Build the index",
                state: "not-started",
              },
              {
                key: "X-swap",
                title: "<b>Swap</b> it when it is whole",
                note: "At night",
                state: "waiting",
                waitsFor: ["X-index", "X-page"],
              },
              {
                key: "before-keys",
                title: "Work from before tasks had keys",
                state: "done",
                pulls: [
                  { number: 3, url: `${PULLS}/3` },
                  { number: 5, url: `${PULLS}/5` },
                ],
              },
              {
                key: "half-landed",
                title: "One of its two is not there",
                state: "not-started",
              },
            ],
          },
          {
            group: "rest",
            count: { done: 1, running: 0, total: 3 },
            tasks: [
              { key: "X-page", title: "The page", state: "not-started" },
              {
                key: "choose",
                title: "Choose the words",
                state: "person",
                byPerson: true,
              },
              { key: "X-never", title: "Decided against", state: "dropped" },
              { key: "by-hand", title: "Ended by hand", state: "done" },
            ],
          },
        ],
        releases: [
          { needs: ["index"], when: "tested", raises: "middle", met: false },
        ],
      },
      {
        file: "10-second.yaml",
        plan: "second",
        goal: "Everything after it",
        paused: "Until the first is done",
        count: { done: 0, running: 0, total: 1 },
        groups: [
          {
            group: "later",
            title: "Later",
            count: { done: 0, running: 0, total: 1 },
            tasks: [
              {
                key: "X-later",
                title: "Waits for a task of the other plan",
                state: "waiting",
                // What was decided against holds nobody up.
                waitsFor: ["X-index"],
              },
            ],
          },
        ],
        releases: [],
      },
    ]);
  });

  it("AC2: a ticket on the default branch is done with its pull request, and one of an open task is running with that task", async () => {
    const shop = await planned({ "a.yaml": FIRST });
    const landed = await shop.task("X-index", [pulled(7), ...COMPLETED]);
    // Of two that have the ticket, the one that has not ended.
    await shop.task("X-page", COMPLETED);
    const running = await shop.task("X-page", [pulled(8)]);
    await shop.task("X-swap", COMPLETED);
    shop.lands(
      "Build the index (#7)\n\nTicket: X-index\r\n\nAnd more.",
      "Names one in a sentence (#9)\n\nSee Ticket: X-swap",
    );
    const stop = shop.startRunner();
    const answer = await shop.read(await shop.open());
    stop();
    const tasks = byKey(answer);
    expect(tasks["X-index"]).toMatchObject({
      state: "done",
      task: { id: landed, status: "completed" },
      pulls: [{ number: 7, url: `${PULLS}/7` }],
    });
    expect(tasks["X-page"]).toMatchObject({
      state: "running",
      task: { id: running, status: "queued" },
      pulls: [{ number: 8, url: `${PULLS}/8` }],
    });
    expect(answer.plans?.[0]?.count).toEqual({ done: 2, running: 1, total: 7 });
    // A task that ended without its commit on the branch is not done, and does not run.
    expect(tasks["X-swap"]).toMatchObject({
      state: "waiting",
      waitsFor: ["X-page"],
    });
  });

  it("AC3: a task that waits for two names only the one that is not done", async () => {
    const shop = await planned({ "a.yaml": FIRST });
    shop.lands("The page (#4)\n\nTicket: X-page");
    const answer = await shop.read(await shop.open());
    expect(byKey(answer)["X-swap"]).toMatchObject({
      state: "waiting",
      waitsFor: ["X-index"],
    });
  });
});

describe("files, releases and repositories", () => {
  it("AC4: a file that cannot be read is named with the reason, and the other plans are given", async () => {
    const shop = await planned({
      "1-broken.yaml": "plan: [never closed\n",
      "2-no-key.yaml":
        "plan: p\ngoal: g\ngroups:\n- group: a\n  tasks:\n  - title: no key\n",
      "3-empty.yaml": "",
      "4-large.yaml": `plan: p\ngoal: ${"g".repeat(300_000)}\n`,
      // Two bytes a letter: under the limit in letters, over it in bytes.
      "5-large.yaml": `plan: p\ngoal: ${"é".repeat(150_000)}\n`,
      "6-good.yaml": SECOND,
    });
    const answer = await shop.read(await shop.open());
    expect(answer.plans?.map(({ plan }) => plan)).toEqual(["second"]);
    expect(answer.unread).toEqual([
      { file: "1-broken.yaml", reason: expect.stringMatching(/line \d+/) },
      {
        file: "2-no-key.yaml",
        reason: expect.stringMatching(/^groups\.0\.tasks\.0\.key: /),
      },
      { file: "3-empty.yaml", reason: "is empty; expected a mapping" },
      { file: "4-large.yaml", reason: "it is too large" },
      { file: "5-large.yaml", reason: "it is too large" },
    ]);
  });

  it("AC5: a release is met when all it needs is done, and not with one task missing", async () => {
    const plan = `
plan: p
goal: g
groups:
- group: one
  tasks:
  - { key: X-a, title: a }
  - { key: X-no, title: never, dropped: true }
- group: two
  tasks:
  - { key: X-b, title: b }
  - { key: X-c, title: c }
- group: empty
  tasks:
releases:
- needs: [one, two]
- needs: [one, X-b]
- needs: [one]
- needs: [empty]
- needs: [no-such-thing]
`;
    const shop = await planned({ "a.yaml": plan });
    shop.lands("a\n\nTicket: X-a", "b\n\nTicket: X-b");
    const r = await shop.open();
    const met = async () =>
      (await shop.read(r)).plans?.[0]?.releases.map((one) => one.met);
    expect(await met()).toEqual([false, true, true, false, false]);
    shop.lands("c\n\nTicket: X-c");
    expect(await met()).toEqual([true, true, true, false, false]);
  });

  it("gives the version a release became, where the file says it", async () => {
    const plan = `
plan: p
goal: g
groups:
- group: one
  tasks:
  - { key: a, title: a, done: true }
releases:
- { needs: [one], raises: last, released: 0.2.0 }
- { needs: [one], raises: middle }
`;
    const shop = await planned({ "a.yaml": plan });
    const answer = await shop.read(await shop.open());
    expect(answer.plans?.[0]?.releases).toEqual([
      { needs: ["one"], raises: "last", released: "0.2.0", met: true },
      { needs: ["one"], raises: "middle", met: true },
    ]);
  });

  it("AC6: a repository without the branch has no plan, and neither has a folder in none", async () => {
    const shop = await planned();
    const r = await shop.open();
    expect(await shop.read(r)).toMatchObject({ plans: null, unread: [] });
    // A branch of that name that the remote does not have is no plan.
    gitIn(shop.checkout, "branch", "plans");
    expect(await shop.read(r)).toMatchObject({ plans: null, unread: [] });
    rmSync(join(shop.checkout, ".git"), { recursive: true, force: true });
    expect(await shop.read(r)).toMatchObject({ plans: null, unread: [] });
    // With this set, git itself is asked, and says that there is no repository.
    vi.stubEnv("GIT_CEILING_DIRECTORIES", join(shop.checkout, ".."));
    expect(await shop.read(r)).toMatchObject({ plans: null, unread: [] });
  });

  it("does not pass a repository that git refuses to read for one without a plan", async () => {
    const shop = await planned({ "a.yaml": FIRST });
    const r = await shop.open();
    const config = join(shop.checkout, ".git", "config");
    // An extension has git asked, and git ends with 128 for the line it cannot read.
    appendFileSync(config, "[extensions]\n[broken\n");
    expect((await r.get(shop.path)).status).toBe(500);
  });

  it("reads a file again that git could not give the last time", async () => {
    const shop = await planned({ "a.yaml": FIRST, "b.yaml": SECOND });
    const id = gitIn(
      shop.checkout,
      "rev-parse",
      "refs/remotes/origin/plans:plans/a.yaml",
    ).trim();
    const objects = join(shop.checkout, ".git", "objects", id.slice(0, 2));
    const object = join(objects, id.slice(2));
    const r = await shop.open();
    renameSync(object, `${object}.away`);
    expect((await shop.read(r)).unread).toEqual([
      { file: "a.yaml", reason: "git could not read it" },
    ]);
    renameSync(`${object}.away`, object);
    const { plans, unread } = await shop.read(r);
    expect(plans).toHaveLength(2);
    expect(unread).toEqual([]);
  });
});

describe("reading the plans", () => {
  it("finds what landed where the checkout does not say which branch is the default one", async () => {
    const shop = await planned({ "a.yaml": FIRST });
    shop.lands("The index\n\nTicket: X-index");
    gitIn(
      shop.checkout,
      "symbolic-ref",
      "--delete",
      "refs/remotes/origin/HEAD",
    );
    const r = await shop.open();
    expect(byKey(await shop.read(r))["X-index"]?.state).toBe("not-started");
    gitIn(
      shop.checkout,
      "update-ref",
      "refs/remotes/origin/main",
      "refs/remotes/origin/trunk",
    );
    expect(byKey(await shop.read(r))["X-index"]?.state).toBe("done");
  });

  it("is refused for a page of another site and for a factory there is not", async () => {
    const shop = await planned({ "a.yaml": FIRST });
    const r = await shop.open();
    const site = { "Sec-Fetch-Site": "cross-site" };
    expect((await r.get(shop.path, site)).status).toBe(403);
    expect((await r.get("/api/factory/none/plans")).status).toBe(404);
  });

  it("asks git once for a commit, however often the plans are asked for", async () => {
    const shop = await planned({ "a.yaml": FIRST, "b.yaml": SECOND });
    const trace = join(temp("trace"), "git.log");
    const reads = () =>
      existsSync(trace)
        ? readFileSync(trace, "utf8").match(
            /built-in: git (?:log|ls-tree|cat-file)/g,
          )
        : null;
    const r = await shop.open();
    vi.stubEnv("GIT_TRACE", trace);
    await shop.read(r);
    expect(reads()).toHaveLength(4);
    await shop.task("X-page");
    expect(byKey(await shop.read(r))["X-page"]?.state).toBe("paused");
    expect(reads()).toHaveLength(4);
  });

  it.each([
    ["git's files", []],
    // As a checkout has it that was made sparse once: its files are not read around git.
    ["git alone", ["config", "extensions.worktreeConfig", "true"]],
  ])(
    "tells a page that is open when either branch moves, and not otherwise, by %s",
    async (_, config) => {
      const shop = await planned({ "a.yaml": FIRST });
      if (config.length > 0) gitIn(shop.checkout, ...config);
      // A factory that never ran is told of in another way when it does (`factories`).
      await shop.task("X-page");
      const r = await shop.open(20);
      const { heard, stream } = listen(r);
      const told = () => heard.text.split("event: plans\n").length - 1;
      try {
        await soon(() => expect(heard.text).toContain("event: hello"));
        shop.lands("The index (#7)\n\nTicket: X-index");
        await soon(() => expect(told()).toBe(1));
        expect(heard.text).toContain(
          `event: plans\ndata: ${JSON.stringify({ factoryId: shop.factory.id })}\n\n`,
        );
        expect(byKey(await shop.read(r))["X-index"]?.state).toBe("done");
        commit(shop.remote, "plans", "One plan more", {
          "a.yaml": FIRST,
          "b.yaml": SECOND,
        });
        shop.fetch();
        await soon(() => expect(told()).toBe(2));
        expect((await shop.read(r)).plans).toHaveLength(2);
        // A task is told by its events, as on every page; it moves no branch.
        const task = await shop.task("X-swap");
        await soon(() => expect(heard.text).toContain(`"taskId":"${task}"`));
        expect(told()).toBe(2);
      } finally {
        stream.destroy();
      }
    },
  );
});
