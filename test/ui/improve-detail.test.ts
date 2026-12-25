/**
 * `GET /api/improve/proposal/<id>/detail` over the fixture home: the change of a proposal as lines
 * (from git for one on a branch, from its patch file for one outside git), the signals it was
 * made from, its turns and the reports of a comparison; what it says when there is no change to
 * read; and that text of the log goes out without the folders of this machine.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ImproveDetailResponse } from "../../src/ui/server/api/improve-detail-types.js";
import {
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const docsId = () => fixture.manifest.factories.docs.id;
const fx = () => fixture.manifest.improve;
const path = (id: string) =>
  `/api/improve/proposal/${id}/detail?factory=${docsId()}`;
const detail = (id: string) => json<ImproveDetailResponse>(port, path(id));
const records = () =>
  join(fixture.manifest.home, "factories", docsId(), "improve");

/** The files of a change that is lines; fails for one that is not. */
function filesOf({ change }: ImproveDetailResponse) {
  if (change.kind !== "lines") throw new Error(`the change is ${change.kind}`);
  return change.files;
}

describe("GET /api/improve/proposal/<id>/detail", () => {
  it("reads the change of a proposal on a branch from git, as files, hunks and numbered lines", async () => {
    const d = await detail(fx().proposals.open);
    const files = filesOf(d);
    expect(files.map((f) => [f.name, f.change, f.added, f.removed])).toEqual([
      ["factory.yaml", "changed", 1, 1],
      ["workers/reviewer/worker.md", "changed", 2, 0],
    ]);
    expect(d.change).toMatchObject({ cut: false });
    const [yaml, worker] = files;
    const changed = yaml?.hunks.flatMap((h) => h.lines) ?? [];
    const removed = changed.find((l) => l.kind === "removed");
    const added = changed.find((l) => l.kind === "added");
    expect(removed?.text).toContain("Check that the page reads well.");
    expect(added?.text).toContain("Ask for changes once");
    // A line that was replaced keeps its place: the same number before and after.
    expect(removed?.before).toBeGreaterThan(0);
    expect(removed?.after).toBeUndefined();
    expect(added?.after).toBe(removed?.before);
    expect(added?.before).toBeUndefined();
    const same = changed.find((l) => l.kind === "same");
    expect(same?.before).toBeGreaterThan(0);
    expect(same?.after).toBe(same?.before);
    expect(yaml?.hunks[0]?.header).toMatch(/^@@ -\d+,\d+ \+\d+,\d+ @@/);
    expect(worker?.hunks.flatMap((h) => h.lines).at(-1)?.text).toBe(
      "Write what you want changed as one list, not one finding per round.",
    );
  });

  it("sends the signals the proposal was made from, each with its task, its kind and its time", async () => {
    const d = await detail(fx().proposals.open);
    expect(d.signalCount).toBe(3);
    expect(d.signals).toHaveLength(3);
    for (const signal of d.signals) {
      expect(signal.eventId).toMatch(/^e-/);
      expect(signal.taskId).toMatch(/^t-/);
      expect(signal.kind).toBe("visit-limit");
      expect(signal.stage).toBeDefined();
      expect(Date.parse(signal.time)).not.toBeNaN();
      // The task is in the factory's state, so the row can be called what the task is.
      expect(signal.title).toBeTruthy();
    }
    expect(d.turns).toBe(1);
  });

  it("names the reports of a comparison once a person has run one", async () => {
    const id = fx().proposals.open;
    expect((await detail(id)).compare).toEqual([{ suite: "smoke" }]);
    const report = join(records(), id, "bench-current-smoke.md");
    writeFileSync(report, "# smoke\n");
    try {
      const [smoke] = (await detail(id)).compare;
      expect(smoke?.suite).toBe("smoke");
      expect(Date.parse(smoke?.currentAt ?? "")).not.toBeNaN();
      expect(smoke?.proposedAt).toBeUndefined();
    } finally {
      rmSync(report);
    }
  });

  it("reads the change of a proposal outside git from its patch file", async () => {
    const d = await detail(fx().proposals.dismissed);
    expect(filesOf(d)).toEqual([
      expect.objectContaining({
        name: "workers/planner/worker.md",
        change: "changed",
        added: 1,
        removed: 0,
        binary: false,
      }),
    ]);
    const lines = filesOf(d)[0]?.hunks[0]?.lines ?? [];
    expect(lines.map((l) => l.kind)).toEqual([
      "same",
      "same",
      "same",
      "same",
      "added",
    ]);
    expect(lines.at(-1)).toMatchObject({ after: 5 });
  });

  it("a refused proposal kept no change, and says how many turns were refused", async () => {
    const d = await detail(fx().proposals.refused);
    expect(d.change).toEqual({ kind: "none" });
    expect(d.turns).toBe(3);
  });
});

describe("GET /api/improve/proposal/<id>/detail, of a record by hand", () => {
  it("a change that is gone is said to be gone, and log text goes out without this machine's folders", async () => {
    const dir = join(records(), "p-deadbeef-7");
    mkdirSync(dir, { recursive: true });
    const secret = join(fixture.dir, "somebody", "notes.txt");
    writeFileSync(
      join(dir, "proposal.json"),
      JSON.stringify({
        id: "p-deadbeef-7",
        createdAt: "2026-03-08T00:00:00.000Z",
        state: "open",
        mode: "git",
        git: {
          repository: join(fixture.dir, "no-such-checkout"),
          branch: "ofs/improve-p-deadbeef-7",
          base: "0000000000000000000000000000000000000001",
          commit: "0000000000000000000000000000000000000002",
        },
        pattern: {
          id: "p-deadbeef",
          eventIds: ["e-1"],
          signals: [
            {
              kind: "permission-denied",
              eventId: "e-1",
              taskId: "t-gone01",
              time: "2026-03-07T10:00:00.000Z",
              detail: `tool Read, ${secret}`,
              target: `Read ${secret}`,
              excerpt: `Read ${secret} was denied; so was ~/keys and C:\\Users\\somebody`,
            },
            "not a signal",
            ...[
              "https://example.com/pull/41",
              "/deliveries/tasks/t-gone01",
              "//elsewhere.example/x",
            ].map((target) => ({
              kind: "example.qa/bug",
              eventId: "s-0123456789abcdef",
              taskId: "t-gone01",
              time: "2026-03-07T11:00:00.000Z",
              excerpt: "The button does nothing.",
              plugin: "example.qa",
              target,
            })),
          ],
        },
        turns: [{ turn: 1 }, { turn: 2 }],
        bench: { suites: ["../../outside", "smoke"] },
      }),
    );
    try {
      const reply = await http(port, path("p-deadbeef-7"));
      expect(reply.status).toBe(200);
      expect(reply.body).not.toContain(fixture.dir);
      const d: ImproveDetailResponse = JSON.parse(reply.body);
      expect(d.change).toEqual({ kind: "gone" });
      expect(d.signals[0]).toEqual({
        eventId: "e-1",
        taskId: "t-gone01",
        kind: "permission-denied",
        time: "2026-03-07T10:00:00.000Z",
        detail: "tool Read, <path>",
        excerpt: "Read <path> was denied; so was <path> and <path>",
      });
      // What is no signal reads as one with nothing in it, and breaks nothing.
      expect(d.signals[1]).toMatchObject({ eventId: "", taskId: "", kind: "" });
      // The evidence of a plugin's signal goes out as the plugin gave it, unless it leaves the page.
      expect(d.signals.slice(2).map(({ link }) => link)).toEqual([
        { kind: "outside", url: "https://example.com/pull/41" },
        { kind: "inside", path: "/deliveries/tasks/t-gone01" },
        undefined,
      ]);
      expect(d.turns).toBe(2);
      // A suite whose name could leave the record's folder names no report.
      expect(d.compare).toEqual([
        { suite: "../../outside" },
        { suite: "smoke" },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses an id that is not a proposal's, a proposal no factory has, and every method but GET", async () => {
    for (const id of ["not-an-id", "p-00000000-9"])
      expect((await http(port, path(id))).status, id).toBe(404);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const r = await http(port, path(fx().proposals.open), { method });
      expect(r.status, method).toBe(405);
      expect(r.headers["allow"]).toBe("GET");
    }
  });
});
