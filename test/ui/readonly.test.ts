/**
 * The control room is read-only by structure: it opens each state store and runtime.db with
 * SQLite's read-only flag, runs no migration, writes no file, reports a store it cannot read, and
 * reads while a writer appends.
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FactoryPaths } from "../../src/exec/home.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store, StoreSchemaError } from "../../src/exec/store.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  EventsPageResponse,
  OverviewResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import type { TaskCourseResponse } from "../../src/ui/server/api/course-types.js";
import type { TaskVerifyResponse } from "../../src/ui/server/api/evidence-types.js";
import {
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
  idOf,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

/** Every file under `dir` with its SHA-256. */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else
        out.set(
          relative(dir, p),
          createHash("sha256").update(readFileSync(p)).digest("hex"),
        );
    }
  };
  walk(dir);
  return out;
}

const sqliteOwn = (path: string) => /\.db-(shm|wal)$/.test(path);

function textRefs(
  value: unknown,
  at = "payload",
  out: string[] = [],
): string[] {
  if (!(value instanceof Object)) return out;
  if ("$text" in value && value.$text === true) {
    out.push(at);
    return out;
  }
  for (const [k, v] of Object.entries(value))
    if (!Array.isArray(value)) textRefs(v, `${at}.${k}`, out);
  return out;
}

/** Reads all the pages of one task ask for, every text of every event included; how many it read. */
async function readTask(port: number, id: string): Promise<number> {
  let reads = 0;
  const [, , verified, course, page] = await Promise.all([
    json(port, `/api/task/${id}`),
    json(port, `/api/task/${id}/evidence`),
    json<TaskVerifyResponse>(port, `/api/task/${id}/verify`),
    json<TaskCourseResponse>(port, `/api/task/${id}/course`),
    json<EventsPageResponse>(port, `/api/task/${id}/events`),
  ]);
  expect(verified.consistent, id).toBe(true);
  for (const { n } of course.visits) {
    await json(port, `/api/task/${id}/visit/${n}`);
    await json(port, `/api/task/${id}/visit/${n}/activity?middle=1`);
    await json(port, `/api/task/${id}/visit/${n}/events?kind=runtime`);
    reads += 1;
  }
  for (const e of page.events) {
    await json(port, `/api/task/${id}/event/${e.id}`);
    const paths = textRefs(e.payload);
    if (paths.length > 0) await json(port, `/api/task/${id}/visit/of/${e.id}`);
    for (const path of paths) {
      const r = await http(port, `/api/task/${id}/text/${e.id}?path=${path}`);
      expect(r.status, `${e.type} ${path}`).toBe(200);
      reads += 1;
    }
  }
  return reads;
}

/** Keeps the live stream open until it has looked at the stores `looks` times. */
async function live(ui: Running, looks: number): Promise<void> {
  const { port } = ui.server;
  const looked = vi.spyOn(ui.home, "factories");
  try {
    await new Promise<void>((done, reject) => {
      const req = get({ host: "127.0.0.1", port, path: "/api/live" }, (res) =>
        res.once("data", () => {
          // The page's connection has its own look; from here on only the poll asks.
          looked.mockClear();
          const seen = setInterval(() => {
            if (looked.mock.calls.length < looks) return;
            clearInterval(seen);
            req.destroy();
            done();
          }, 5);
        }),
      );
      req.once("error", reject);
    });
  } finally {
    looked.mockRestore();
  }
}

let fixture: Fixture;
beforeAll(async () => {
  fixture = await makeFixture();
}, FIXTURE_HOOK_MS);
afterAll(() => fixture?.cleanup());

describe("the control room writes nothing", () => {
  it("leaves every file of the home byte-for-byte as it was after reading all of it", async () => {
    const home = fixture.manifest.home;
    const before = snapshot(home);
    const ui = await serve(fixture, { pollMs: 10 });
    const port = ui.server.port;
    let reads = 0;
    try {
      await json<OverviewResponse>(port, "/api/overview");
      const { tasks } = await json<TasksResponse>(port, "/api/tasks");
      const read = await Promise.all(tasks.map((t) => readTask(port, t.id)));
      reads = read.reduce((sum, n) => sum + n, 0);
      for (const f of Object.values(fixture.manifest.factories)) {
        const dir = join(home, "factories", f.id, "blobs");
        for (const sha of existsSync(dir) ? readdirSync(dir) : [])
          expect((await http(port, `/api/blob/${f.id}/${sha}`)).status).toBe(
            200,
          );
      }
      // The live stream polls the stores too.
      await live(ui, 3);
    } finally {
      await ui.close();
    }
    expect(reads).toBeGreaterThan(50);
    const after = snapshot(home);
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (p) => before.get(p) !== after.get(p),
    );
    // Only SQLite's own -shm and -wal files may appear (a WAL database's first reader creates them).
    expect(changed.filter((p) => !sqliteOwn(p))).toEqual([]);
    for (const p of changed)
      expect(before.has(p), `${p} existed before and changed`).toBe(false);
  });

  it("opens a store read-only: writes are refused, nothing is created for a missing store", () => {
    const entry = new ReadHome({ env: fixture.env })
      .registered()
      .find((f) => f.name === "storefront");
    if (!entry) throw new Error("storefront");
    const paths: FactoryPaths = {
      home: fixture.manifest.home,
      id: entry.id,
      dir: join(fixture.manifest.home, "factories", entry.id),
      stateDb: join(fixture.manifest.home, "factories", entry.id, "state.db"),
      workspaces: "",
    };
    const store = Store.openReadOnly(paths);
    try {
      expect(store.readOnly).toBe(true);
      expect(() => store.putText("x")).toThrow();
      expect(() =>
        store.append(
          idOf(fixture.manifest.tasks, "queued"),
          [{ type: "deploy.announced", payload: {} } as never],
          { runId: "r" },
        ),
      ).toThrow();
    } finally {
      store.close();
    }
    const empty = mkdtempSync(join(tmpdir(), "ofs-ui-missing-"));
    try {
      const missing = {
        ...paths,
        dir: join(empty, "f"),
        stateDb: join(empty, "f", "state.db"),
      };
      expect(() => Store.openReadOnly(missing)).toThrow(/no state store/);
      expect(readdirSync(empty)).toEqual([]);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe("the control room writes nothing", () => {
  it("reports a store with a newer schema and does not migrate it; the other factories still show", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "ofs-ui-schema-"));
    try {
      const docsDb = join(
        fixture.manifest.home,
        "factories",
        fixture.manifest.factories.docs.id,
        "state.db",
      );
      const copy = join(tmp, "state.db");
      copyFileSync(docsDb, copy);
      const db = new DatabaseSync(copy);
      db.exec("UPDATE schema_version SET version = 99");
      db.close();
      const bytes = readFileSync(copy);
      const paths: FactoryPaths = {
        home: tmp,
        id: "x",
        dir: tmp,
        stateDb: copy,
        workspaces: "",
      };
      expect(() => Store.openReadOnly(paths)).toThrow(StoreSchemaError);
      expect(() => Store.openReadOnly(paths)).toThrow(
        /newer than this runtime/,
      );
      expect(readFileSync(copy).equals(bytes)).toBe(true);

      // The same through the server: the factory is named under problems, the others still show.
      copyFileSync(docsDb, join(tmp, "original.db"));
      const writer = new DatabaseSync(docsDb);
      writer.exec("UPDATE schema_version SET version = 99");
      writer.close();
      const ui = await serve(fixture);
      try {
        const o = await json<OverviewResponse>(ui.server.port, "/api/overview");
        // docs-site is now unreadable; release-train has no store yet, so it still shows as a fresh card.
        expect(o.factories.map((f) => f.name)).toEqual([
          "storefront",
          "release-train",
        ]);
        expect(o.problems).toHaveLength(1);
        expect(o.problems[0]).toMatchObject({ kind: "schema" });
        expect(o.problems[0]?.message).toMatch(/newer/);
      } finally {
        await ui.close();
        const restore = new DatabaseSync(docsDb);
        restore.exec("UPDATE schema_version SET version = 1");
        restore.close();
      }
      const check = new DatabaseSync(docsDb, { readOnly: true });
      expect(
        check.prepare("SELECT version FROM schema_version").get()?.["version"],
      ).toBe(1);
      check.close();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("reads while a writer appends (WAL): every appended event shows, nothing fails", async () => {
    const ui = await serve(fixture);
    const entry = ui.home.factories().find((f) => f.name === "storefront");
    if (!entry) throw new Error("storefront");
    const taskId = idOf(fixture.manifest.tasks, "queued");
    const writer = Store.open(
      { name: entry.name, root: entry.path },
      { env: fixture.env },
    );
    try {
      const before = (
        await json<EventsPageResponse>(
          ui.server.port,
          `/api/task/${taskId}/events`,
        )
      ).total;
      const reads: Promise<unknown>[] = [];
      for (let i = 0; i < 40; i += 1) {
        writer.append(
          taskId,
          [{ type: "deploy.announced", payload: { n: i } } as never],
          { runId: rootRunId(taskId) },
        );
        reads.push(
          json(ui.server.port, `/api/task/${taskId}/events`),
          json(ui.server.port, "/api/overview"),
        );
        if (i % 10 === 0) await new Promise((r) => setTimeout(r, 5));
      }
      await Promise.all(reads);
      const after = await json<EventsPageResponse>(
        ui.server.port,
        `/api/task/${taskId}/events`,
      );
      expect(after.total).toBe(before + 40);
      expect(
        after.events.filter((e) => e.type === "deploy.announced"),
      ).toHaveLength(40);
    } finally {
      writer.close();
      await ui.close();
    }
  });
});
