// @module-tag data
/**
 * A store an earlier release saved opens with this version, and nothing in it is lost. The stores
 * are in test/fixtures/older-stores, each written by the code of the release it is named after
 * (`make.mjs` there). Add the next one in the change that raises SCHEMA_VERSION, when the newest
 * release has a schema that none of them has.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { TextRef } from "../../src/exec/event-payloads.js";
import { factoryPaths } from "../../src/exec/home.js";
import { renderLogJsonl, readTaskLog } from "../../src/exec/log.js";
import { SCHEMA_VERSION, Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import { useTempHome } from "./helpers.js";

const ctx = useTempHome();

const Saved = z.object({
  factoryId: z.string(),
  sql: z.array(z.string()),
  blobs: z.record(z.string(), z.string()),
});

type Row = Record<string, SQLOutputValue>;

/** The rows of every table, by the table's name. */
function rowsOf(stateDb: string): Map<string, Row[]> {
  const db = new DatabaseSync(stateDb, { readOnly: true });
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((row) => String(row["name"]));
  const rows = new Map(
    tables.map((name) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]),
  );
  db.close();
  return rows;
}

/** The store of `release` under the test's home, as that release left it. */
function savedBy(release: string) {
  const file = new URL(
    `../fixtures/older-stores/${release}.json`,
    import.meta.url,
  );
  const text = readFileSync(file, "utf8");
  const factory = { name: "older", root: join(ctx.home, "factory") };
  const paths = factoryPaths(factory);
  // A factory's id is made from its folder, which is another one here.
  const { factoryId } = Saved.parse(JSON.parse(text));
  const saved = Saved.parse(JSON.parse(text.replaceAll(factoryId, paths.id)));
  mkdirSync(join(paths.dir, "blobs"), { recursive: true });
  for (const [name, content] of Object.entries(saved.blobs))
    writeFileSync(join(paths.dir, "blobs", name), content);
  const db = new DatabaseSync(paths.stateDb);
  for (const statement of saved.sql) db.exec(statement);
  db.close();
  return { factory, before: rowsOf(paths.stateDb), stateDb: paths.stateDb };
}

/** Every text an event refers to, wherever in the event it is. */
function textsIn(value: unknown): TextRef[] {
  if (Array.isArray(value)) return value.flatMap(textsIn);
  if (!(value instanceof Object)) return [];
  const ref = z
    .object({ sha256: z.string(), size: z.number() })
    .loose()
    .safeParse(value);
  return ref.success ? [ref.data] : Object.values(value).flatMap(textsIn);
}

describe.each(["v0.3.0"])("a store saved by %s", (release) => {
  it("keeps every row it had when this version opens it", () => {
    const { factory, before, stateDb } = savedBy(release);
    expect(before.get("schema_version")).not.toEqual([
      { version: SCHEMA_VERSION },
    ]);
    Store.open(factory).close();
    const after = rowsOf(stateDb);
    expect(after.get("schema_version")).toEqual([{ version: SCHEMA_VERSION }]);
    for (const [table, rows] of before) {
      if (table === "schema_version") continue;
      expect(rows.length, `${table} holds nothing to lose`).toBeGreaterThan(0);
      // A later version may add columns and rows.
      expect(after.get(table), table).toEqual(
        expect.arrayContaining(rows.map((row) => expect.objectContaining(row))),
      );
    }
  });

  it("gives every task, event and text to this version's readers", () => {
    const { factory, before } = savedBy(release);
    const store = Store.open(factory);
    const bodies = (before.get("events") ?? []).map((row) =>
      String(row["body"]),
    );
    expect(store.allEvents()).toEqual(bodies.map((body) => JSON.parse(body)));

    const tasks = store.listTasks();
    expect(tasks.map((task) => task.id)).toEqual(
      before.get("tasks")?.map((row) => row["id"]),
    );
    expect(tasks).toMatchObject([
      { status: "completed", ticket: "X-quiet", name: "Quiet flag" },
      {
        status: "failed",
        ticket: "X-mend",
        resolved: { note: "Mended by hand." },
      },
      { status: "waiting_gate", name: "Retry rules" },
      { status: "cancelled", request: "Drop the old flag." },
      {
        status: "queued",
        ticket: "I-7",
        trigger: { automation: "issues", key: "7" },
      },
    ]);
    const read = tasks.flatMap((task) => {
      expect(verifyTaskState(store, task.id).differences).toEqual([]);
      return renderLogJsonl(readTaskLog(store, task.id)).trimEnd().split("\n");
    });
    expect(read).toHaveLength(bodies.length);

    const texts = textsIn(store.allEvents());
    expect(texts.some((ref) => ref.blob !== undefined)).toBe(true);
    for (const ref of texts)
      expect(
        createHash("sha256").update(store.readText(ref)).digest("hex"),
      ).toBe(ref.sha256);

    expect(tasks.flatMap((task) => store.turns(task.id))).toHaveLength(
      before.get("turns")?.length ?? 0,
    );
    expect(store.listGates().map((gate) => gate.delegate)).toEqual([
      "steward",
      undefined,
    ]);
    store.close();
  });
});
