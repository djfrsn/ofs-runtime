/**
 * `GET /api/contributions`: what the plugins of the fixture home add to the pages of a factory,
 * in each state a page must draw (working, nothing to show, a refused view, failing deliveries,
 * uninstalled with its records kept). It starts no plugin, names no folder, sends a body only where
 * one is asked for, and a store it cannot read leaves the rest of the answer whole.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { checkView } from "../../src/app/view.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import {
  CONTRIBUTION_LIMITS,
  contributionsAnswer,
  type ContributionsResponse,
} from "../../src/ui/server/api/contributions-types.js";
import { MARKUP_SCRIPT } from "../../src/ui/fixture/manifest.js";
import {
  FIXTURE_HOOK_MS,
  http,
  idOf,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;
let shop: string;
let docs: string;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
  shop = fixture.manifest.factories.storefront.id;
  docs = fixture.manifest.factories.docs.id;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

/** The live stream of a server, as text, and the request to end it with. */
function listening(at: number) {
  const stream = { text: "" };
  const req = get({ host: "127.0.0.1", port: at, path: "/api/live" }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (chunk: string) => {
      stream.text += chunk;
    });
  });
  // The test ends the stream itself.
  req.on("error", () => undefined);
  return { stream, req };
}

/** Every file under `dir` with its digest, but what SQLite keeps beside a database it reads. */
function snapshot(dir: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of readdirSync(dir, {
    withFileTypes: true,
    recursive: true,
  }))
    if (entry.isFile() && !/\.db-(shm|wal)$/.test(entry.name)) {
      const file = join(entry.parentPath, entry.name);
      const digest = createHash("sha256").update(readFileSync(file));
      found.set(relative(dir, file), digest.digest("hex"));
    }
  return found;
}

async function read(query: string): Promise<ContributionsResponse> {
  const reply = await http(port, `/api/contributions?${query}`);
  expect(reply.status, reply.body).toBe(200);
  // Strict: a field the schema does not name fails here.
  return contributionsAnswer.parse(JSON.parse(reply.body));
}

const plugins = () => fixture.manifest.plugins;
const byId = <T extends { id: string }>(list: readonly T[], id: string) =>
  list.find((one) => one.id === id);

describe("the plugins and the views of a factory, without their bodies", () => {
  it("lists every plugin of the machine with how it stands for the factory", async () => {
    const {
      plugins: listed,
      kept,
      failed,
      version,
    } = await read(`factory=${shop}`);
    expect(version).toBe(0);
    expect(failed).toEqual([]);
    expect(listed.map(({ id }) => id)).toEqual([
      "example.broken",
      "example.checks",
      "example.quiet",
      "example.slow",
    ]);
    const checks = byId(listed, plugins().checks);
    expect(checks).toMatchObject({
      name: "Checks",
      version: "0.1.0",
      source: "installed",
      asks: ["tasks:delivery", "storage:own", "ui:contribute"],
      elsewhere: 0,
      enabled: {
        asksMore: false,
        delivery: { state: "working", failures: 0, lastMs: 4 },
      },
    });
    expect(checks?.enabled?.delivery.delivered).toBeGreaterThan(5);
    expect(checks?.enabled?.declares.map(({ attach }) => attach)).toEqual([
      "task",
      "factory",
      "page",
    ]);
    // Not enabled here: its name and what it asks for, and nothing of how it runs.
    const quiet = byId(listed, plugins().quiet);
    expect(quiet?.enabled).toBeUndefined();
    expect(quiet?.elsewhere).toBe(1);
    const slow = byId(listed, plugins().slow);
    expect(slow?.enabled?.delivery).toMatchObject({
      state: "paused",
      failures: 5,
    });
    expect(slow?.enabled?.delivery.pausedAt).toBeDefined();
    // Uninstalled, and what it recorded is still there.
    expect(kept.map(({ plugin }) => plugin)).toEqual([plugins().gone]);
    expect(kept[0]?.records).toBeGreaterThan(0);
  });

  it("gives each view of the factory and its pages in its state, with its summary and no body", async () => {
    const { views, left, summaries, observations } = await read(
      `factory=${shop}`,
    );
    expect(left).toEqual({ views: 0, observations: 0 });
    expect(summaries).toEqual([]);
    expect(observations).toEqual([]);
    expect(views.map(({ id, attach, state }) => [id, attach, state])).toEqual([
      [plugins().views.refused, "factory", "refused"],
      [plugins().views.factory, "factory", "fresh"],
      [plugins().views.page, "page", "fresh"],
      [plugins().views.unavailable, "page", "unavailable"],
      [plugins().views.stale, "factory", "stale"],
    ]);
    const health = byId(views, plugins().views.factory);
    expect(health?.view?.body).toEqual([]);
    expect(health?.view?.summary?.status.word).toMatch(/^Checks /);
    // A page has no summary, so nothing of it is sent but its name.
    expect(byId(views, plugins().views.page)?.view).toBeUndefined();
    const refused = byId(views, plugins().views.refused);
    expect(refused?.view).toBeUndefined();
    expect(refused?.problems).toEqual([
      { path: "body[0].colour", message: "is no field of the schema" },
      expect.objectContaining({ path: "body[1].value" }),
    ]);
  });

  it("shows a factory with a plugin that has nothing to show as one without views", async () => {
    const answer = await read(`factory=${docs}`);
    expect(answer.views).toEqual([]);
    expect(byId(answer.plugins, plugins().quiet)?.enabled).toMatchObject({
      delivery: { state: "working" },
      declares: [{ id: "example.quiet/notes", attach: "factory" }],
    });
    // A factory nothing was ever delivered for has no store, and still an answer.
    const release = fixture.manifest.factories.release.id;
    const none = await read(`factory=${release}`);
    expect(none.views).toEqual([]);
    expect(none.plugins).toHaveLength(4);
  });
});

describe("the bodies, where a page asks for them", () => {
  it("sends the views of one kind, each as the check returns it", async () => {
    const factory = await read(`factory=${shop}&bodies=factory`);
    expect(factory.plugins).toEqual([]);
    expect(factory.views.map(({ attach }) => attach)).toEqual([
      "factory",
      "factory",
      "factory",
    ]);
    const health = byId(factory.views, plugins().views.factory);
    expect(checkView(health?.view)).toMatchObject({ ok: true, missing: [] });
    expect(health?.view?.body.length).toBeGreaterThan(0);
    const pages = await read(`factory=${shop}&bodies=page`);
    expect(pages.views.map(({ id, state }) => [id, state])).toEqual([
      [plugins().views.page, "fresh"],
      [plugins().views.unavailable, "unavailable"],
    ]);
    expect(JSON.stringify(pages.views[0]?.view)).toContain('"type":"chart"');
  });

  it("sends the views of a task and what plugins observed of it, a plugin's markup as text", async () => {
    const failed = idOf(fixture.manifest.tasks, "failed");
    const { views, observations } = await read(
      `factory=${shop}&task=${failed}`,
    );
    expect(views.map(({ id, task, state }) => [id, task, state])).toEqual([
      [plugins().views.task, failed, "fresh"],
    ]);
    expect(JSON.stringify(views[0]?.view)).toContain(MARKUP_SCRIPT);
    const [seen] = observations;
    expect(seen).toMatchObject({
      plugin: plugins().checks,
      gone: false,
      kind: "checks.ended",
      status: "bad",
      link: { kind: "outside" },
    });
    expect(seen?.text).toContain(MARKUP_SCRIPT);
    // The plugin that is gone still has what it observed, marked as such.
    const completed = idOf(fixture.manifest.tasks, "completed");
    const kept = await read(`factory=${shop}&task=${completed}`);
    expect(
      kept.observations.filter(({ gone }) => gone).map(({ plugin }) => plugin),
    ).toContain(plugins().gone);
    // A task no plugin knows has an answer, and nothing in it.
    const unknown = await read(`factory=${shop}&task=t-nothing`);
    expect([unknown.views, unknown.observations]).toEqual([[], []]);
  });

  it("gives one line for each task's views where tasks are listed", async () => {
    const { summaries, views } = await read(`factory=${shop}&summaries=tasks`);
    expect(summaries.length).toBeGreaterThan(2);
    expect(summaries.length).toBeLessThanOrEqual(CONTRIBUTION_LIMITS.summaries);
    const failed = summaries.find(
      ({ task }) => task === idOf(fixture.manifest.tasks, "failed"),
    );
    expect(failed).toMatchObject({
      plugin: plugins().checks,
      id: plugins().views.task,
      status: { tone: "bad", word: "Checks stopped" },
      statistics: [{ label: "Events seen" }],
    });
    // The views of the factory ride along without their bodies.
    expect(views.every(({ view }) => (view?.body ?? []).length === 0)).toBe(
      true,
    );
  });
});

describe("reading", () => {
  it("starts no plugin and leaves every file of the home as it was", async () => {
    const { home, tasks } = fixture.manifest;
    const before = snapshot(home);
    for (const id of [shop, docs]) {
      for (const more of [
        "",
        "&bodies=factory",
        "&bodies=page",
        "&summaries=tasks",
      ])
        await read(`factory=${id}${more}`);
      for (const task of Object.values(tasks))
        await read(`factory=${id}&task=${task}`);
    }
    // A plugin that was started would have been delivered to, or have left its last start on record.
    expect(snapshot(home)).toEqual(before);
  });

  it("stays within what a page should be sent", async () => {
    const sizes: Record<string, number> = {};
    for (const more of [
      "",
      "&bodies=factory",
      "&bodies=page",
      "&summaries=tasks",
    ])
      sizes[more] = (
        await http(port, `/api/contributions?factory=${shop}${more}`)
      ).body.length;
    // The list every page of a factory asks for: four plugins and five views, without a body.
    expect(sizes[""]).toBeLessThan(6 * 1024);
    for (const size of Object.values(sizes))
      expect(size).toBeLessThan(CONTRIBUTION_LIMITS.viewBytes);
  });
});

describe("the live stream, when a page reads what plugins added", () => {
  it("does not take the read for a change of the plugins' records", async () => {
    const own = await makeFixture();
    const running = await serve(own, { pollMs: 20 });
    const { stream, req } = listening(running.server.port);
    try {
      await vi.waitFor(() => expect(stream.text).toContain("event: hello"));
      const { id } = own.manifest.factories.storefront;
      await http(running.server.port, `/api/contributions?factory=${id}`);
      const entry = running.home.factories().find((one) => one.id === id);
      const task = own.manifest.tasks["queued"];
      if (entry === undefined || task === undefined)
        throw new Error("the fixture has no queued task");
      const log = Store.open(
        { name: entry.name, root: entry.path },
        { env: own.env },
      );
      log.append(
        task,
        [{ type: "error", payload: { during: "a test", message: "one" } }],
        { runId: rootRunId(task) },
      );
      log.close();
      // The check of the logs that finds this event has looked at the plugins' records before it.
      await vi.waitFor(() => expect(stream.text).toContain("event: append"));
      expect(stream.text).not.toContain("event: plugins");
    } finally {
      req.destroy();
      await running.close();
      own.cleanup();
    }
  });
});

describe("what is asked for wrongly, and what cannot be read", () => {
  it("refuses a factory that is not registered and a parameter it does not know", async () => {
    expect((await http(port, "/api/contributions")).status).toBe(404);
    expect((await http(port, "/api/contributions?factory=nope")).status).toBe(
      404,
    );
    for (const query of ["bodies=task", "summaries=all"])
      expect(
        (await http(port, `/api/contributions?factory=${shop}&${query}`))
          .status,
        query,
      ).toBe(400);
  });

  it("names what it could not read and answers with the rest", async () => {
    const own = await makeFixture();
    const running = await serve(own);
    try {
      const { home, factories, plugins: ids } = own.manifest;
      const id = factories.storefront.id;
      const path = `/api/contributions?factory=${id}`;
      // A row of the store that is no record at all, and a skipped event whose reason names a folder.
      const db = new DatabaseSync(join(home, "factories", id, "extension.db"));
      db.prepare(
        "UPDATE records SET body = '{\"record\":\"view\"}' WHERE plugin = ? AND task = ''",
      ).run(ids.broken);
      db.prepare("UPDATE deliveries SET skipped = ? WHERE plugin = ?").run(
        JSON.stringify({
          count: 2,
          last: {
            id: "e-1",
            type: "deploy.announced",
            seq: 9,
            reason: "cannot read /srv/elsewhere/secret/file",
            at: "2026-03-08T14:00:00.000Z",
          },
        }),
        ids.checks,
      );
      db.close();
      const { port: at } = running.server;
      const first = contributionsAnswer.parse(
        JSON.parse((await http(at, path)).body),
      );
      expect(first.failed).toEqual([ids.broken]);
      expect(first.views.map(({ id: view }) => view)).not.toContain(
        ids.views.refused,
      );
      expect(first.views.length).toBe(4);
      expect(
        byId(first.plugins, ids.checks)?.enabled?.delivery.skipped,
      ).toEqual({
        count: 2,
        last: { type: "deploy.announced", at: "2026-03-08T14:00:00.000Z" },
      });
      // A binding that is damaged: that plugin is named, and the others are listed.
      writeFileSync(
        join(home, "plugins", "enabled", ids.slow, `${id}.json`),
        "{",
      );
      const second = contributionsAnswer.parse(
        JSON.parse((await http(at, path)).body),
      );
      expect(second.failed).toEqual([ids.slow, ids.broken]);
      expect(second.plugins.map(({ id: plugin }) => plugin)).not.toContain(
        ids.slow,
      );
      // The store itself is no database any more: the plugins are listed, and nothing of theirs.
      writeFileSync(join(home, "factories", id, "extension.db"), "not sqlite");
      const third = contributionsAnswer.parse(
        JSON.parse((await http(at, path)).body),
      );
      expect(third.failed).toContain("the records of this factory");
      expect(third.views).toEqual([]);
      expect(third.plugins.length).toBe(3);
    } finally {
      await running.close();
      own.cleanup();
    }
  });

  it("tells the open pages when a plugin's records change, and leaves out a view with nothing in it", async () => {
    const own = await makeFixture();
    const running = await serve(own, { pollMs: 20 });
    const { stream, req } = listening(running.server.port);
    try {
      const { home, factories, plugins: ids } = own.manifest;
      const id = factories.storefront.id;
      const path = `/api/contributions?factory=${id}`;
      await vi.waitFor(() => expect(stream.text).toContain("event: hello"));
      const before = contributionsAnswer.parse(
        JSON.parse((await http(running.server.port, path)).body),
      );
      expect(before.views.map((view) => view.id)).toContain(ids.views.factory);
      expect(stream.text).not.toContain("event: plugins");
      // The plugin's next answer has nothing in the view: the host keeps it, and no page shows it.
      const db = new DatabaseSync(join(home, "factories", id, "extension.db"));
      db.prepare(
        "UPDATE records SET body = json_set(body, '$.view.body', json('[]')) WHERE plugin = ? AND task = '' AND body ->> '$.view.id' = ?",
      ).run(ids.checks, ids.views.factory);
      db.close();
      await vi.waitFor(() =>
        expect(stream.text).toContain(
          `event: plugins\ndata: ${JSON.stringify({ factoryId: id })}\n\n`,
        ),
      );
      const after = contributionsAnswer.parse(
        JSON.parse((await http(running.server.port, path)).body),
      );
      expect(after.views.map((view) => view.id)).not.toContain(
        ids.views.factory,
      );
      expect(after.views.length).toBe(before.views.length - 1);
      // The same holds for a task's view: emptied, it has no line where tasks are listed.
      const lines = async () =>
        contributionsAnswer.parse(
          JSON.parse(
            (await http(running.server.port, `${path}&summaries=tasks`)).body,
          ),
        ).summaries;
      const [first] = await lines();
      if (first === undefined) throw new Error("the fixture has no summary");
      const again = new DatabaseSync(
        join(home, "factories", id, "extension.db"),
      );
      again
        .prepare(
          "UPDATE records SET body = json_set(body, '$.view.body', json('[]')) WHERE plugin = ? AND task = ?",
        )
        .run(first.plugin, first.task);
      again.close();
      expect((await lines()).map(({ task }) => task)).not.toContain(first.task);
      const ofTask = contributionsAnswer.parse(
        JSON.parse(
          (await http(running.server.port, `${path}&task=${first.task}`)).body,
        ),
      );
      expect(ofTask.views).toEqual([]);
    } finally {
      req.destroy();
      await running.close();
      own.cleanup();
    }
  });
});
