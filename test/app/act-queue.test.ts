// @module-tag data
/**
 * Changing the queue from the control room (docs/ui.md, "Acting from the page"): `POST
 * /api/act/queue/<act>` leaves the change `ofs queue` leaves but for where it came from, and what the
 * page asks before it acts (`GET …/queue/commit`, `…/steps`) is what then happens.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { QueueView } from "../../src/queue/view.js";
import { useTemp } from "../runtime/helpers.js";
import { refusal } from "./act-helpers.js";
import { draftedIn, SESSION } from "./queue-helpers.js";

const temp = useTemp();
const drafted = (started?: NodeJS.ProcessEnv) =>
  draftedIn(temp("act-queue"), started === undefined ? {} : { started });

const lane = ({ lanes }: QueueView, name: string) =>
  lanes.find((one) => one.name === name)?.tasks;

describe("a draft from the control room", () => {
  it("AC6: is committed as the preview says, at the end or in front, and undone while none has started", async () => {
    const q = await drafted();
    const ask = (where: string) =>
      q.get(`/commit?draft=${q.id}&lane=Main${where}`);
    const before = await q.read();
    const front = await ask("&front=1");
    const end = await ask("");
    expect(end.order).toEqual(["X-1", "X-2", "X-a", "X-b", "X-c"]);
    // What it needs further down the lane comes along, and is said.
    expect(front).toMatchObject({
      order: ["X-2", "X-a", "X-b", "X-c", "X-1"],
      moved: ["X-2"],
      version: before.version,
    });
    // Asking wrote nothing.
    expect({ ...(await q.read()), now: "" }).toEqual({ ...before, now: "" });

    for (const [asked, at] of [
      [end, false],
      [front, true],
    ] as const) {
      const { change, order } = await q.acted("commit", {
        draft: q.id,
        lane: "Main",
        front: at,
      });
      expect(order).toEqual(asked.order);
      const after = await q.read();
      expect(lane(after, "Main")).toEqual(asked.order);
      expect(after.drafts).toEqual([]);
      await q.acted("undo", { change });
      const back = await q.read();
      expect(back.drafts).toMatchObject([{ name: "Search" }]);
      expect(lane(back, "Main")).toEqual(["X-1", "X-2"]);
    }
    const { changes } = await q.person("history");
    expect(changes.at(-2)).toMatchObject({
      kind: "commit",
      actor: { kind: "person", name: "sam", via: "control-room" },
    });
  });

  it("AC2, AC7: is marked as seen, tidied and restored; a task an agent writes cannot be removed", async () => {
    const q = await drafted();
    const news = async () => (await q.read()).drafts[0]?.news;
    expect(await news()).toEqual({ new: 3, changed: 0, removed: 0 });
    // The session wrote X-c last.
    const refused = await q.send("drop", { key: "X-c" });
    expect(refused.status).toBe(422);
    expect(refusal(refused).error).toContain("an agent is writing X-c");
    const { version } = await q.read();
    await q.acted("seen", { draft: q.id });
    await q.agent("set", "X-a", "--request", "Second");
    // Nobody saw what was written since.
    const stale = await q.send("seen", { draft: q.id }, version);
    expect(stale.status).toBe(409);
    expect(refusal(stale)).toEqual({
      error:
        "it was changed since this page read it, so nothing was done: look at it again",
      command: expect.stringContaining(`ofs queue draft seen ${q.id}`),
    });
    expect(await news()).toEqual({ new: 0, changed: 1, removed: 0 });
    await q.acted("restore", { key: "X-a" });
    await q.acted("drop", { key: "X-b" });
    await q.acted("rename-draft", { draft: q.id, name: "Find" });
    const { drafts, tasks } = await q.read();
    // What a person does is no news.
    expect(drafts).toMatchObject([
      { name: "Find", news: { new: 0, changed: 0, removed: 0 } },
    ]);
    expect(tasks.find(({ key }) => key === "X-a")?.request).toBe("First");
    expect(tasks.find(({ key }) => key === "X-b")?.removed).toBe(true);
    await q.acted("restore", { key: "X-b" });
    expect((await q.read()).tasks.some(({ removed }) => removed)).toBe(false);
  });

  it("is moved by the steps the server names, each with what comes along", async () => {
    const q = await drafted();
    const steps = async (key: string) =>
      (await q.get(`/steps?key=${key}`)).steps;
    expect(await steps("X-b")).toEqual([
      { to: "down", moved: [] },
      { to: "end", moved: [] },
    ]);
    const { order } = await q.acted("move", {
      keys: ["X-c"],
      to: { before: "X-a" },
    });
    expect(order).toEqual(["X-c", "X-a", "X-b"]);
    expect(await steps("X-b")).toEqual([
      { to: "top", moved: ["X-a"] },
      { to: "up", moved: ["X-a"] },
    ]);
  });

  it("is changed by an agent as one of its session: that is news", async () => {
    const q = await drafted(SESSION);
    await q.acted("seen", { draft: q.id });
    await q.acted("drop", { key: "X-c" });
    expect((await q.read()).drafts[0]).toMatchObject({
      news: { removed: 1 },
      editing: true,
    });
  });

  it("AC5: is said to be looked at, which takes the mark from it", async () => {
    const q = await drafted();
    const criteria = join(temp("criteria"), "c.md");
    writeFileSync(criteria, "- It is there");
    await q.person("set", "X-1", "--request", "Do it", "--criteria", criteria);
    q.lands("Do it\n\nTicket: X-1");
    const task = async () =>
      (await q.read()).tasks.find(({ key }) => key === "X-1");
    expect(await task()).toMatchObject({
      state: "queued",
      canStart: false,
      checkAgain: [expect.stringContaining("its ticket is already on")],
    });
    await q.acted("looked-at", { key: "X-1" });
    expect(await task()).toMatchObject({ state: "queued", canStart: true });
    expect((await task())?.checkAgain).toBeUndefined();
  });

  it("AC5: takes no text of a task, and no act of another name", async () => {
    const q = await drafted();
    expect((await q.send("set", { key: "X-a", request: "Mine" })).status).toBe(
      404,
    );
    expect((await q.send("drop", { key: "X-a", title: "Mine" })).status).toBe(
      400,
    );
  });
});

describe("a document of a queued task", () => {
  it("AC3: is served as the documents of a task are, and never one of another name", async () => {
    const q = await drafted();
    const of = (name: string) => q.r.get(`${q.base}/task/X-a/document/${name}`);
    const sent = await of("page.html");
    expect(sent.status).toBe(200);
    expect(sent.body).toBe("<title>Page</title><p>Fast</p>");
    expect(sent.headers["content-security-policy"]).toContain("sandbox");
    expect((await of("other.html")).status).toBe(404);
    expect((await of("..%2Fstate.db")).status).toBe(400);
  });
});
