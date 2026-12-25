/**
 * What the overview tells the Dashboard besides the numbers of `server.test.ts`: held tasks, the
 * tasks completed in 7 days, and whether a factory's files validate and can run on this machine.
 * Each is read over the fixture home after events were stored or files changed.
 */
import {
  cpSync,
  existsSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newEvent, type NewEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { FIXTURE_NOW } from "../../src/ui/fixture/make-fixture-home.js";
import type {
  EventsPageResponse,
  OverviewResponse,
  TaskRowView,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import { cli } from "../runtime/helpers.js";
import {
  FIXTURE_HOOK_MS,
  idOf,
  json,
  makeFixture,
  objectOf,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

const DAY = 86_400_000;

let fixture: Fixture;
let ui: Running;
let now = FIXTURE_NOW;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture, { now: () => now });
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const overview = () => json<OverviewResponse>(ui.server.port, "/api/overview");

function entryOf(name: string) {
  const entry = ui.home.registered().find((one) => one.name === name);
  if (entry === undefined) throw new Error(`the fixture has no ${name}`);
  return entry;
}

async function cardOf(name: string) {
  const card = (await overview()).factories.find((one) => one.name === name);
  if (card === undefined) throw new Error(`the overview has no ${name}`);
  return card;
}

/** Writes events to a task's log, as a runner beside the control room does. */
function append(factory: string, task: string, events: NewEvent[]): void {
  const { name, path } = entryOf(factory);
  const writer = Store.open({ name, root: path }, { env: fixture.env });
  try {
    writer.append(task, events, { runId: rootRunId(task) });
  } finally {
    writer.close();
  }
}

describe("held tasks", () => {
  it("are those whose factory changed, since that event, until a person accepts it", async () => {
    const task = idOf(fixture.manifest.tasks, "queued");
    expect((await overview()).held).toEqual([]);
    append("storefront", task, [
      newEvent("factory.changed", {
        from: "a".repeat(64),
        to: "b".repeat(64),
        reason: "the files changed; run ofs accept",
      }),
    ]);
    const { events } = await json<EventsPageResponse>(
      ui.server.port,
      `/api/task/${task}/events`,
    );
    const { held } = await overview();
    expect(held).toEqual([
      {
        factory: { id: entryOf("storefront").id, name: "storefront" },
        id: task,
        title: expect.stringMatching(/./),
        // Nobody named it: its name is from its request.
        name: expect.stringMatching(/./),
        standIn: true,
        kind: "factory-changed",
        message: "the files changed; run ofs accept",
        since: events.find(({ type }) => type === "factory.changed")?.time,
        // It is queued: it started no stage yet.
        startedBy: { kind: "manual" },
      },
    ]);
    expect(held?.[0]?.since).toEqual(expect.any(String));
    append("storefront", task, [
      newEvent("factory.accepted", {
        digest: "b".repeat(64),
        by: "human",
        channel: "cli",
      }),
    ]);
    expect((await overview()).held).toEqual([]);
  });

  it("do not repeat a gate that was opened again: it is among the open gates", async () => {
    const task = idOf(fixture.manifest.tasks, "waiting");
    const gateId = idOf(fixture.manifest.gates, "waitingShip");
    append("storefront", task, [
      newEvent("gate.reopened", {
        gateId,
        gate: "ship",
        differences: ["gate-answered-without-event"],
        found: ["the row held an answer"],
        reason: "answer it again",
      }),
    ]);
    const { gates, held } = await overview();
    expect(gates.map(({ id }) => id)).toContain(gateId);
    expect(held).toEqual([]);
  });
});

describe("how a task was started, and where it stands", () => {
  it("a failed task has the stage it last started, and a task nobody's trigger started was started by hand", async () => {
    const { failed, gates } = await overview();
    const task = idOf(fixture.manifest.tasks, "failed");
    const { events } = await json<EventsPageResponse>(
      ui.server.port,
      `/api/task/${task}/events?limit=500`,
    );
    const stages = events.filter(({ type }) => type === "stage.started");
    expect(stages.length).toBeGreaterThan(0);
    expect(failed).toMatchObject([
      { id: task, stage: stages.at(-1)?.stage, startedBy: { kind: "manual" } },
    ]);
    expect(gates.length).toBeGreaterThan(0);
    for (const gate of gates)
      expect(gate.startedBy).toEqual({ kind: "manual" });
  });

  it("a held task has the stage it last started", async () => {
    const task = idOf(fixture.manifest.tasks, "running");
    append("storefront", task, [
      newEvent("factory.changed", {
        from: "a".repeat(64),
        to: "b".repeat(64),
        reason: "the files changed; run ofs accept",
      }),
    ]);
    try {
      const { held } = await overview();
      expect(held).toMatchObject([{ id: task, stage: "implement" }]);
    } finally {
      append("storefront", task, [
        newEvent("factory.accepted", {
          digest: "b".repeat(64),
          by: "human",
          channel: "cli",
        }),
      ]);
    }
    expect((await overview()).held).toEqual([]);
  });

  it("a factory's card has when its last task was created, and none where it has no task", async () => {
    const { tasks } = await json<{ tasks: { createdAt: string }[] }>(
      ui.server.port,
      `/api/tasks?factory=${entryOf("storefront").id}&limit=500`,
    );
    const last = tasks
      .map(({ createdAt }) => createdAt)
      .toSorted()
      .at(-1);
    expect(last).toEqual(expect.any(String));
    expect((await cardOf("storefront")).lastTaskAt).toBe(last);
    expect(await cardOf("release-train")).not.toHaveProperty("lastTaskAt");
  });
});

describe("tasks completed in 7 days", () => {
  it("are counted by the day they completed, and leave the count as days pass", async () => {
    // Completed 6 and 5 days ago and since; docs-site has two, release-train never ran.
    expect((await cardOf("storefront")).completedWeek).toBe(3);
    expect((await cardOf("docs-site")).completedWeek).toBe(2);
    expect((await cardOf("release-train")).completedWeek).toBe(0);
    try {
      now = FIXTURE_NOW + DAY;
      expect((await cardOf("storefront")).completedWeek).toBe(2);
      now = FIXTURE_NOW + 30 * DAY;
      const card = await cardOf("storefront");
      expect(card.completedWeek).toBe(0);
      expect(card.counts.completed).toBe(3);
    } finally {
      now = FIXTURE_NOW;
    }
  });
});

describe("the counts of a card and the lists they lead to", () => {
  const ENDED = ["completed", "failed", "cancelled"];

  /** The tab of the Tasks page a row is under, by the page's rule (`tabOf`), written out here. */
  function tabOf({ status, holds, finishedByHand }: TaskRowView): string {
    if (finishedByHand !== undefined) return "completed";
    if (holds !== undefined && !ENDED.includes(status)) return "held";
    return status === "waiting_retry" ? "running" : status;
  }

  /** The counts of the factory's card, once each was found equal to what its tab lists. */
  async function agree(name: string) {
    const { id, listed, completedWeek } = await cardOf(name);
    if (listed === undefined) throw new Error("the card has no such counts");
    const { tasks } = await json<TasksResponse>(
      ui.server.port,
      `/api/tasks?factory=${id}`,
    );
    const under = (tab: string) =>
      tasks
        .filter((task) => tabOf(task) === tab)
        .map((task) => task.id)
        .toSorted();
    expect([...listed.waiting, ...listed.answered].toSorted()).toEqual(
      under("waiting_gate"),
    );
    expect([...listed.running, ...listed.retrying].toSorted()).toEqual(
      under("running"),
    );
    expect([listed.queued, listed.held, listed.failed]).toEqual(
      ["queued", "held", "failed"].map((tab) => under(tab).length),
    );
    return { ...listed, completedWeek };
  }

  const CHANGED = newEvent("factory.changed", {
    from: "a".repeat(64),
    to: "b".repeat(64),
    reason: "the files changed; run ofs accept",
  });
  const ACCEPTED = newEvent("factory.accepted", {
    digest: "b".repeat(64),
    by: "human",
    channel: "cli",
  });

  it("agree for every factory of the fixture", async () => {
    for (const { name } of (await overview()).factories) await agree(name);
  });

  it("agree while a running task is held: it is counted as held alone", async () => {
    const task = idOf(fixture.manifest.tasks, "running");
    const before = await agree("storefront");
    append("storefront", task, [CHANGED]);
    try {
      const after = await agree("storefront");
      expect(before.running).toContain(task);
      expect(after.running).not.toContain(task);
      expect(after.held).toBe(before.held + 1);
    } finally {
      append("storefront", task, [ACCEPTED]);
    }
  });

  it("agree when every failed task was marked resolved: none is counted as failed", async () => {
    const task = idOf(fixture.manifest.tasks, "failed");
    const before = await agree("storefront");
    expect(before.failed).toBe(1);
    const done = await cli(["resolve", task, "--note", "merged by hand"], {
      home: fixture.manifest.home,
    });
    expect(done.code, done.err).toBe(0);
    const after = await agree("storefront");
    expect(after.failed).toBe(0);
    // Its status is as it was, and the page lists it as complete: so does the card.
    expect((await cardOf("storefront")).counts.failed).toBe(1);
    expect(after.completedWeek).toBe(Number(before.completedWeek) + 1);
  });
});

describe("whether a factory can run", () => {
  /** Each step is later than a check is kept for. */
  const later = () => {
    now += 30_000;
  };

  /** Runs `body` with a file replaced, and puts it back. */
  async function withFile(
    file: string,
    text: string,
    body: () => Promise<void>,
  ): Promise<void> {
    const before = readFileSync(file);
    writeFileSync(file, text);
    later();
    try {
      await body();
    } finally {
      writeFileSync(file, before);
      later();
    }
  }

  it("nothing to fix and no error in the files of a factory that can", async () => {
    expect(await cardOf("storefront")).toMatchObject({
      thingsToFix: 0,
      fileErrors: 0,
    });
  });

  it("says so of a factory that was registered and never ran", async () => {
    const dir = join(fixture.dir, "just-registered");
    cpSync(entryOf("storefront").path, dir, { recursive: true });
    const file = join(dir, "factory.yaml");
    const data = objectOf(parse(readFileSync(file, "utf8")), file);
    data["name"] = "just-registered";
    data["repositories"] = [{ owner: "example-org", name: "not-here" }];
    writeFileSync(file, stringify(data));
    await registerFactory(dir, { env: fixture.env });
    expect(await cardOf("just-registered")).toMatchObject({
      fresh: true,
      completedWeek: 0,
      thingsToFix: 1,
      fileErrors: 0,
    });
  });

  it("counts what this machine lacks", async () => {
    const file = join(fixture.manifest.home, "config.yaml");
    const config = objectOf(parse(readFileSync(file, "utf8")), file);
    config["checkouts"] = {};
    config["roles"] = {};
    await withFile(file, stringify(config), async () => {
      // Each lacks its checkout. A role without a mapping is nothing to fix: it resolves by
      // default (773).
      expect(await cardOf("storefront")).toMatchObject({
        thingsToFix: 1,
        fileErrors: 0,
      });
      expect((await cardOf("docs-site")).thingsToFix).toBe(1);
      expect((await cardOf("release-train")).thingsToFix).toBe(1);
    });
  });

  it("counts the errors of files that do not validate, and does not say whether they could run", async () => {
    const file = join(entryOf("storefront").path, "factory.yaml");
    const data = objectOf(parse(readFileSync(file, "utf8")), file);
    data["schemaVersion"] = 7;
    const before = await cardOf("storefront");
    expect(before.fileErrors).toBe(0);
    await withFile(file, stringify(data), async () => {
      const card = await cardOf("storefront");
      expect(card.fileErrors).toBeGreaterThan(0);
      expect(card).not.toHaveProperty("thingsToFix");
    });
    expect((await cardOf("storefront")).fileErrors).toBe(0);
  });

  it("a folder that is gone is one thing to fix, with no word about its files", async () => {
    const { path } = entryOf("docs-site");
    later();
    renameSync(path, `${path}-away`);
    try {
      const card = await cardOf("docs-site");
      expect(card.thingsToFix).toBe(1);
      expect(card).not.toHaveProperty("fileErrors");
      // Kept for 30 seconds: many reads in a row read the files once.
      renameSync(`${path}-away`, path);
      now += 29_000;
      expect((await cardOf("docs-site")).thingsToFix).toBe(1);
      now += 1000;
      expect((await cardOf("docs-site")).thingsToFix).toBe(0);
    } finally {
      if (existsSync(`${path}-away`)) renameSync(`${path}-away`, path);
    }
  });
});
