// @module-tag data
/**
 * The queue as the control room's server reads it: `GET /api/factory/<id>/queue`, and the tab Plans
 * once the queue holds the plans (docs/queue.md).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cli, useTemp } from "../runtime/helpers.js";
import { FIRST, listen, planned, SECOND, soon } from "./plans-home.js";

const temp = useTemp();
const FILES = { "02-first.yaml": FIRST, "10-second.yaml": SECOND };
const ORDER = `
lanes:
- lane: Search
  tasks: [X-index, X-page, X-swap]
- lane: Other
  tasks:
  - key: choose
    on: Windows PC
`;

async function shop(plans?: typeof FILES, order?: string) {
  const dir = temp("queue-ui");
  const made = await planned(dir, plans, order);
  const queue = async (...args: string[]) => {
    const { code, err } = await cli(
      ["queue", ...args, "--factory", made.factory.id],
      { home: join(dir, "home"), env: { OFS_ACTOR: "sam" } },
    );
    expect(code, err).toBe(0);
  };
  return { ...made, queue };
}

describe("GET /api/factory/<id>/queue", () => {
  it("gives an empty queue, and then what is in it, with what each task waits for", async () => {
    const s = await shop();
    const r = await s.open();
    const read = async () => {
      const sent = await r.get(`/api/factory/${s.factory.id}/queue`);
      expect(sent.status, sent.body).toBe(200);
      return JSON.parse(sent.body);
    };
    expect(await read()).toMatchObject({
      version: 0,
      lanes: [],
      pool: { slots: 2, tasks: [] },
      tasks: [],
    });
    await s.queue("add", "X-b", "--title", "B", "--after", "X-a");
    s.lands("A\n\nTicket: X-a");
    expect(await read()).toMatchObject({
      version: 1,
      pool: { tasks: ["X-b"] },
      tasks: [{ key: "X-b", waitsFor: [{ key: "X-a", landed: true }] }],
    });
    const criteria = join(temp("criteria"), "c.md");
    writeFileSync(criteria, "- It is there");
    await s.queue("set", "X-b", "--request", "Do it", "--criteria", criteria);
    expect(await read()).toMatchObject({
      slots: { used: 0, own: false },
      nextFree: { lane: null, why: "owed" },
      pool: {
        running: [],
        lent: 0,
        next: {
          key: "X-b",
          ready: true,
          why: "no runner is there to start it (ofs start)",
        },
      },
    });
  });
});

describe("the live message plans", () => {
  it("tells an open page of every change of the queue", async () => {
    const s = await shop();
    // A factory that never ran is told of in another way when it does (`factories`).
    await s.queue("lane", "add", "Main");
    const { heard, stream } = listen(await s.open(20));
    const told = () => heard.text.split("event: plans\n").length - 1;
    try {
      await soon(() => expect(heard.text).toContain("event: hello"));
      await s.queue("add", "X-a", "--title", "A");
      await soon(() => expect(told()).toBe(1));
      await s.queue("move", "X-a", "--backlog");
      await soon(() => expect(told()).toBe(2));
    } finally {
      stream.destroy();
    }
  });
});

describe("the tab Plans", () => {
  it("reads the same from the queue, once the plans are imported, as from the branch", async () => {
    const s = await shop(FILES, ORDER);
    s.lands("One (#3)", "Another (#5)", "The index (#7)\n\nTicket: X-index");
    const r = await s.open();
    const { now: _, ...before } = await s.read(r);
    await s.queue("import", "--from-branch");
    const { now: __, ...after } = await s.read(r);
    const groupNames = before.plans?.map((plan) => ({
      ...plan,
      groups: plan.groups.map(({ title, ...group }) => ({
        ...group,
        // The label is what the page showed: the title, where a group had one.
        group: title ?? group.group,
      })),
      releases: plan.releases.map((release) => ({
        ...release,
        needs: release.needs.map((need) =>
          need === "index" ? "The index" : need,
        ),
      })),
    }));
    expect(after).toEqual({ ...before, plans: groupNames });
  });

  it("goes on reading the branch while the queue has only drafts, and has no draft in it", async () => {
    const s = await shop(FILES, ORDER);
    const r = await s.open();
    const plans = async () => (await s.read(r)).plans?.map(({ goal }) => goal);
    const ofBranch = await plans();
    await s.queue("draft", "new", "Find", "--about", "Find things");
    await s.queue("draft", "add", "Find", "X-new", "--title", "New");
    expect(await plans()).toEqual(ofBranch);
    await s.queue("import", "--from-branch");
    expect(await plans()).toEqual(ofBranch);
    await s.queue("draft", "commit", "Find", "--lane", "Search");
    expect(await plans()).toEqual([...(ofBranch ?? []), "Find things"]);
  });
});
