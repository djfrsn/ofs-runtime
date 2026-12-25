/**
 * A plugin reads its own records back (docs/plugins.md, "Reading its own records"), and a plugin
 * written before that, and before settings and credentials, works as it did.
 */
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ExtensionStore,
  readRecords,
} from "../../src/plugins/extension-store.js";
import type { PluginRecord } from "../../src/plugins/protocol.js";
import { BESIDE } from "../helpers/beside.js";
import { cli, parseJson, useTemp } from "../runtime/helpers.js";
import {
  builtExample,
  deliveries,
  newHome,
  runTask,
  type Home,
} from "./deliver-helpers.js";
import { Clock, homeWithJob, HOUR, ID, runner } from "./jobs-helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");

const observation = (
  id: string,
  task: string,
  kind: string,
  text = "a",
): PluginRecord => ({
  record: "observation",
  id,
  task,
  time: "2026-01-01T00:00:00.000Z",
  kind,
  status: "neutral",
  text,
});

const view = (task: string, text: string): PluginRecord => ({
  record: "view",
  task,
  time: "2026-01-01T00:00:00.000Z",
  view: {
    id: `${ID}/task`,
    attach: "task",
    title: "T",
    components: 0,
    body: [{ type: "text", text }],
  },
});

/** Puts records into the factory's store as an answered delivery of the plugin does. */
function fill(at: Home, plugin: string, records: PluginRecord[]): void {
  mkdirSync(join(at.home, "factories", at.factory.id), { recursive: true });
  const store = ExtensionStore.open(at.factory.id, at.env);
  try {
    const delivered = { cursor: "c", events: 1, ms: 1, skipped: [] };
    store.commit(plugin, delivered, records);
  } finally {
    store.close();
  }
}

const pageSchema = z.object({
  records: z.array(z.json()),
  next: z.string().optional(),
});

/** Records in an order of their own, whatever the order they came in. */
const sorted = (records: readonly unknown[]) =>
  records.map((record) => JSON.stringify(record)).toSorted();

const isB = (record: PluginRecord) =>
  record.record === "observation" && record.kind === "b";

/** Asks `query` page after page, and writes each page down. */
const READS = (query: string) => `{
  let cursor;
  do {
    const page = await read({ ...${query}, cursor });
    note("page", page);
    cursor = page.next;
  } while (cursor !== undefined);
}`;

describe("records.read", BESIDE, () => {
  it("gives a plugin all of its own records a page at a time, and none of another's, by id, task and kind", async () => {
    const queries = [
      {},
      { id: "r7" },
      { id: `${ID}/task` },
      { task: "t-1" },
      { kind: "b" },
      { task: "t-1", kind: "b", limit: 10 },
      { id: "only-the-other" },
    ];
    const { at, lines } = await homeWithJob(temp, {
      run: `${queries.map((query) => `${READS(JSON.stringify(query))} note("done");`).join("\n")} return { records: [], checkpoint: null };`,
    });
    const own = [
      ...Array.from({ length: 230 }, (_, n) =>
        observation(`r${n}`, n % 2 ? "t-1" : "t-2", n % 3 ? "a" : "b", "own"),
      ),
      view("t-1", "own"),
      view("t-2", "own"),
    ];
    fill(at, ID, own);
    // The same names, by another plugin of the same factory.
    fill(at, "example.other", [
      ...own.map((record) =>
        record.record === "observation" ? { ...record, text: "other" } : record,
      ),
      observation("only-the-other", "t-1", "b", "other"),
    ]);
    await runner(at, new Clock()).pass();

    const answers: z.infer<typeof pageSchema>[][] = [[]];
    for (const [what, page] of lines())
      if (what === "page") answers.at(-1)?.push(pageSchema.parse(page));
      else if (what === "done") answers.push([]);
    const all = answers.map((pages) => pages.flatMap((p) => p.records));
    expect(answers.slice(0, -1).map((pages) => pages.length)).toEqual([
      3, 1, 1, 2, 1, 4, 1,
    ]);

    const expected = (keep: (record: PluginRecord) => boolean) =>
      sorted(own.filter(keep));
    expect(sorted(all[0] ?? [])).toEqual(expected(() => true));
    expect(all[1]).toEqual([expect.objectContaining({ id: "r7" })]);
    expect(sorted(all[2] ?? [])).toEqual(
      expected(({ record }) => record === "view"),
    );
    expect(sorted(all[3] ?? [])).toEqual(
      expected(({ task }) => task === "t-1"),
    );

    expect(sorted(all[4] ?? [])).toEqual(expected(isB));
    expect(sorted(all[5] ?? [])).toEqual(
      expected((record) => isB(record) && record.task === "t-1"),
    );
    expect(all[6]).toEqual([]);
    expect(JSON.stringify(all)).not.toContain("other");
  });

  it("ends a page before it is too large for a message", async () => {
    const { at, lines } = await homeWithJob(temp, {
      run: `${READS("{}")} return { records: [], checkpoint: null };`,
    });
    const large = "x".repeat(60_000);
    fill(
      at,
      ID,
      Array.from({ length: 20 }, (_, n) => view(`t-${n}`, large)),
    );
    await runner(at, new Clock()).pass();
    const pages = lines()
      .filter(([what]) => what === "page")
      .map(([, page]) => pageSchema.parse(page));
    expect(pages.map(({ records }) => records.length)).toEqual([8, 8, 4]);
  });

  it("is answered during a delivery, with what earlier ones left", async () => {
    const { at, lines } = await homeWithJob(temp, {
      run: `return { records: [], checkpoint: null };`,
      deliver: `
        note("before", (await read({ kind: "seen" })).records.map((r) => r.id));
        return { records: events.map((e) => ({ record: "observation", id: e.id, task: e.task.id, time: e.time, kind: "seen", status: "good", text: "a" })) };`,
      events: true,
    });
    const runs = runner(at, new Clock());
    await at.ofs(["run", "some work", "--detach"]);
    await runs.pass(1);
    await at.ofs(["run", "more work", "--detach"]);
    await runs.pass(2);
    const kept = readRecords(at.factory.id, {}, at.env).map(({ record }) =>
      record.record === "observation" ? record.id : "",
    );
    expect(kept).toHaveLength(2);
    const [first, second] = lines()
      .filter(([what]) => what === "before")
      .map(([, ids]) => z.array(z.string()).parse(ids));
    expect(first).toEqual([]);
    expect(second).toHaveLength(1);
    expect(kept).toContain(second?.[0]);
  });

  it.each([
    [
      "names a plugin",
      `await read({ plugin: "example.other" });`,
      'called records.read with what is not valid: Unrecognized key: "plugin"',
      undefined,
    ],
    [
      "has a cursor of its own making",
      `await read({ cursor: "7" });`,
      "cursor: is not the next of a page",
      undefined,
    ],
    [
      "comes without the permission",
      `await read({});`,
      "called records.read, which needs the permission storage:own",
      ["jobs:sync"],
    ],
    [
      "comes with too many others",
      // One write: sent one by one, each could be answered before the next arrives.
      `const ask = (_, n) => JSON.stringify({ jsonrpc: "2.0", id: "many-" + n, method: "records.read", params: {} }) + "\\n";
       process.stdout.write(Array.from({ length: 50 }, ask).join("")); await once(() => false);`,
      "asked for more than 16 answers at once",
      undefined,
    ],
  ])("is refused when it %s", async (_, run, why, permissions) => {
    const { at } = await homeWithJob(temp, {
      run,
      ...(permissions && {
        fields: { permissions: [...permissions, "ui:contribute"] },
      }),
    });
    await runner(at, new Clock()).pass();
    expect(await at.ofs(["plugin", "list"])).toContain(why);
  });
});

describe("the example with a setting", BESIDE, () => {
  it("greets with it and counts the observations it reads back", async () => {
    const at = await newHome(temp);
    await at.ofs(["plugin", "link", await builtExample(temp, "hello")]);
    const place = ["--factory", "deliveries"];
    await at.ofs(["plugin", "enable", "example.hello", ...place]);
    await runTask(at);
    await runTask(at);
    await at.ofs([
      "plugin",
      "set",
      "example.hello",
      "greeting",
      "good day",
      ...place,
    ]);
    // Makes its job due.
    await at.ofs(["plugin", "enable", "example.hello", ...place]);
    await at.ofs(["start", "--drain"]);
    const views = readRecords(at.factory.id, { record: "view" }, at.env);
    expect(JSON.stringify(views)).toContain(
      "good day, deliveries: greeting number 2, tasks ended: 2",
    );
  });
});

describe(
  "a plugin written before settings, credentials and records.read",
  BESIDE,
  () => {
    it("bundled with the SDK of then is delivered its events, and its job runs", async () => {
      const at = await newHome(temp);
      // `examples/plugins/hello` 0.3.0 with the SDK of that commit, as its build.mjs bundled it.
      const fixture = fileURLToPath(
        new URL("fixtures/hello-0.3.0", import.meta.url),
      );
      const folder = temp("p");
      cpSync(join(fixture, "ofs-plugin.json"), join(folder, "ofs-plugin.json"));
      mkdirSync(join(folder, "dist"));
      cpSync(join(fixture, "index.mjs.txt"), join(folder, "dist", "index.mjs"));
      await at.ofs(["plugin", "install", folder]);
      const enable = ["plugin", "enable", "example.hello"];
      await at.ofs([...enable, "--factory", "deliveries"]);
      const { taskId } = await runTask(at);
      expect((await deliveries(at))["example.hello"]).toMatchObject({
        delivered: 2,
        failures: 0,
      });
      const kept = readRecords(at.factory.id, {}, at.env).map(
        ({ record }) => record,
      );
      expect(kept).toHaveLength(2);
      expect(kept).toContainEqual(
        expect.objectContaining({ task: taskId, kind: "hello.ended" }),
      );
      expect(JSON.stringify(kept)).toContain(
        "hello, deliveries: greeting number 1",
      );
      expect((await cli(["plugin", "doctor"], at)).code).toBe(0);
      // What is kept of it has no field an older runtime would refuse.
      const record = join(at.home, "plugins", "installed", "example.hello");
      const { manifest } = parseJson(
        z.object({ manifest: z.record(z.string(), z.json()) }),
        readFileSync(join(record, "record.json"), "utf8"),
      );
      expect(Object.keys(manifest).toSorted()).toEqual([
        "apiVersion",
        "entrypoint",
        "events",
        "id",
        "name",
        "permissions",
        "version",
      ]);
    });

    it("is told at its start what it was told before, and nothing more", async () => {
      const { at, lines } = await homeWithJob(temp, {
        run: `note("told", told); return { records: [], checkpoint: null };`,
      });
      const clock = new Clock();
      await runner(at, clock).pass();
      clock.now += HOUR;
      const [told] = lines().filter(([what]) => what === "told");
      expect(told?.[1]).toEqual({
        apiVersion: 0,
        factory: { id: at.factory.id, name: "deliveries" },
        permissions: ["jobs:sync", "ui:contribute", "storage:own"],
        limits: { messageBytes: 1024 * 1024, requestMs: 10_000, graceMs: 5000 },
      });
    });
  },
);
