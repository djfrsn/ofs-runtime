/** `ofs plugin records` (docs/cli.md): what plugins handed the host, read back without starting one. */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { runCli } from "../../src/cli/program.js";
import { displayWidth } from "../../src/cli/text-width.js";
import {
  ExtensionStore,
  readDelivery,
  readRecords,
} from "../../src/plugins/extension-store.js";
import type { PluginRecord } from "../../src/plugins/protocol.js";
import { parseJson, useTemp } from "../runtime/helpers.js";
import {
  newHome,
  plugin,
  runTask,
  withPlugin,
  type Home,
} from "./deliver-helpers.js";

const temp = useTemp();
const RECORDS = ["plugin", "records", "--factory", "deliveries"];

/** Runs `ofs` in the home without a person at it; `columns` is the width of its terminal. */
async function ofs(at: Home, args: string[], columns = 10_000) {
  let out = "";
  let err = "";
  const code = await runCli(
    args,
    { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
    { env: at.env, cwd: at.repo, interactive: false, columns },
  );
  return { code, out, err, lines: out.split("\n").slice(0, -1) };
}

const documentSchema = z.strictObject({
  factory: z.strictObject({ id: z.string(), name: z.string() }),
  total: z.number(),
  records: z.array(
    z.strictObject({
      plugin: z.string(),
      storedAt: z.string(),
      record: z.looseObject({ id: z.string() }),
    }),
  ),
});

const storeFile = (at: Home) =>
  join(at.home, "factories", at.factory.id, "extension.db");

/** Commits `count` records straight into the factory's store, each a second after the one before. */
function fill(at: Home, count: number, text = "number"): void {
  const records = Array.from(
    { length: count },
    (_, n): PluginRecord => ({
      record: "observation",
      id: `r${n}`,
      task: "t-many",
      time: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(),
      kind: "many",
      status: "neutral",
      text: `${text} ${n}`,
    }),
  );
  // The factory has run no task, so it has no folder yet.
  mkdirSync(dirname(storeFile(at)), { recursive: true });
  const store = ExtensionStore.open(at.factory.id, at.env);
  try {
    const delivered = { cursor: "c", events: 1, ms: 1, skipped: [] };
    store.commit("example.many", delivered, records);
  } finally {
    store.close();
  }
}

/** The line of a record of `example.hostile`. */
const hostile = (task: string, text = "�[31mred� �2J next�line") =>
  `2025-01-01T00:00:00Z  example.hostile  ${task}  hostile  bad  ${text}  https://example.test/�[2J`;

describe("the records of two plugins about two tasks", () => {
  const HOSTILE = "\u001b[31mred\u0007 \u009b2J\r\nnext\u202eline";
  const HOSTILE_URL = "https://example.test/\u001b[2J";
  /** The times `example.timed` gives. As text, the newest would sort before the one after it. */
  const TIMES = {
    "gate.opened": "2026-01-02T00:00:00.500Z",
    "task.created": "2026-01-02T00:00:00Z",
    "task.ended": "2026-01-01T00:00:00Z",
  };
  /** Kept for all the tests here; a folder of `temp` is removed after one. */
  let shared: string;
  let at: Home;
  let starts: string;
  let one: string;
  let two: string;

  beforeAll(async () => {
    shared = realpathSync.native(mkdtempSync(join(tmpdir(), "ofs-records-")));
    at = await newHome((prefix) => mkdtempSync(join(shared, `${prefix}-`)));
    starts = join(shared, "starts");
    const started = `appendFileSync(${JSON.stringify(starts)}, "started\\n");`;
    const timedCode = `const times = ${JSON.stringify(TIMES)};
      return { records: events.filter((e) => times[e.type]).map((e) => ({
        record: "observation", id: e.id, task: e.task.id, time: times[e.type],
        kind: e.type, status: "good", text: "saw " + e.type })) };`;
    const hostileCode = `return { records: events.filter((e) => e.type === "task.ended").map((e) => ({
        record: "observation", id: e.id, task: e.task.id, time: "2025-01-01T00:00:00Z",
        kind: "hostile", status: "bad", text: ${JSON.stringify(HOSTILE)},
        link: { kind: "outside", url: ${JSON.stringify(HOSTILE_URL)} } })) };`;
    await withPlugin(at, "example.timed", plugin(timedCode) + started);
    await withPlugin(at, "example.hostile", plugin(hostileCode) + started);
    one = (await runTask(at)).taskId;
    two = (await runTask(at)).taskId;
  });
  afterAll(() => rmSync(shared, { recursive: true, force: true }));

  const timed = (type: keyof typeof TIMES, task: string) =>
    `${TIMES[type]}  example.timed  ${task}  ${type}  good  saw ${type}`;

  it("AC1, AC6: are listed one per line, newest first, with no control character", async () => {
    const { code, err, lines } = await ofs(at, RECORDS);
    expect({ code, err }).toEqual({ code: 0, err: "" });
    expect(lines).toEqual([
      timed("gate.opened", two),
      timed("gate.opened", one),
      timed("task.created", two),
      timed("task.created", one),
      timed("task.ended", two),
      timed("task.ended", one),
      hostile(two),
      hostile(one),
    ]);
    expect(lines.join("")).not.toMatch(/[\p{Cc}\p{Cf}]/u);
  });

  it("AC2: are listed for one plugin, for one task, or for both", async () => {
    const ofPlugin = await ofs(at, [...RECORDS, "example.hostile"]);
    expect(ofPlugin.lines).toEqual([hostile(two), hostile(one)]);
    const ofTask = await ofs(at, [...RECORDS, "--task", one]);
    expect(ofTask.lines).toEqual([
      timed("gate.opened", one),
      timed("task.created", one),
      timed("task.ended", one),
      hostile(one),
    ]);
    const both = await ofs(at, [...RECORDS, "example.hostile", "--task", two]);
    expect(both.lines).toEqual([hostile(two)]);
  });

  it("AC3: are one JSON document, each record as it was kept", async () => {
    const { code, out } = await ofs(at, [...RECORDS, "--json"]);
    expect(code).toBe(0);
    const given = parseJson(documentSchema, out);
    expect(given.factory).toEqual({ id: at.factory.id, name: "deliveries" });
    const kept = readRecords(at.factory.id, {}, at.env);
    expect(kept).toHaveLength(8);
    expect(given.records).toHaveLength(8);
    expect(given.records).toEqual(expect.arrayContaining(kept));
    expect(given.records.at(-1)?.record).toMatchObject({
      task: one,
      text: HOSTILE,
      link: { kind: "outside", url: HOSTILE_URL },
    });
  });

  it("AC4: are none, said in one line, when the filter matches nothing", async () => {
    const args = [...RECORDS, "example.timed", "--task", "t-none"];
    expect(await ofs(at, args)).toMatchObject({
      code: 0,
      out: `no records from example.timed about task t-none in deliveries (${at.factory.id})\n`,
    });
    const asJson = await ofs(at, [...args, "--json"]);
    expect(asJson.code).toBe(0);
    expect(parseJson(documentSchema, asJson.out).records).toEqual([]);
  });

  it("have their text cut to the terminal's width, and never their link", async () => {
    const whole = hostile(two);
    const only = [...RECORDS, "example.hostile", "--task", two];
    expect((await ofs(at, only, whole.length)).lines).toEqual([whole]);
    const cut = (await ofs(at, only, whole.length - 1)).lines;
    expect(cut).toEqual([hostile(two, "�[31mred� �2J next�li…")]);
    expect(cut[0]).toHaveLength(whole.length - 1);
    // However narrow the terminal is, 20 cells of it are left.
    expect((await ofs(at, only, 10)).lines).toEqual([
      hostile(two, "�[31mred� �2J next�…"),
    ]);
  });

  it("AC7: are not listed for an unknown factory, an unknown plugin or a wrong limit", async () => {
    const cases: [string[], string][] = [
      [
        ["plugin", "records", "--factory", "nowhere"],
        'no registered factory matches "nowhere"',
      ],
      [
        [...RECORDS, "example.absent"],
        "no plugin with the id example.absent is installed",
      ],
      ...["0", "-1", "1.5", "many", ""].map((limit): [string[], string] => [
        [...RECORDS, "--limit", limit],
        `--limit takes a whole number of at least 1, not ${limit}`,
      ]),
    ];
    for (const [args, why] of cases) {
      const { code, out, err } = await ofs(at, args);
      expect({ code, out }, args.join(" ")).toEqual({ code: 2, out: "" });
      expect(err).toContain(why);
    }
  });

  it("AC8: are read without a change to the store and without starting a plugin", async () => {
    const state = () => ({
      bytes: readFileSync(storeFile(at)).toString("base64"),
      records: readRecords(at.factory.id, {}, at.env),
      deliveries: ["example.timed", "example.hostile"].map((id) =>
        readDelivery(at.factory.id, id, at.env),
      ),
      starts: readFileSync(starts, "utf8"),
    });
    const before = state();
    expect(before.starts).toContain("started");
    expect((await ofs(at, RECORDS)).code).toBe(0);
    expect((await ofs(at, [...RECORDS, "--json"])).code).toBe(0);
    expect(state()).toEqual(before);
  });
});

describe("a factory", () => {
  it("AC4: without a store has no records, and gets no store by being asked", async () => {
    const at = await newHome(temp);
    expect(await ofs(at, RECORDS)).toMatchObject({
      code: 0,
      err: "",
      out: `no records in deliveries (${at.factory.id})\n`,
    });
    const asJson = await ofs(at, [...RECORDS, "--json"]);
    expect(asJson.code).toBe(0);
    expect(parseJson(documentSchema, asJson.out).records).toEqual([]);
    expect(existsSync(storeFile(at))).toBe(false);
  });

  it("AC7: has the records of an uninstalled plugin listed by its id until they are purged", async () => {
    const at = await newHome(temp);
    await withPlugin(at, "example.many", plugin("return {};"));
    fill(at, 2);
    const uninstall = ["plugin", "uninstall", "example.many"];
    await at.ofs(uninstall);
    const args = [...RECORDS, "example.many"];
    const kept = await ofs(at, args);
    expect({ code: kept.code, err: kept.err }).toEqual({ code: 0, err: "" });
    expect(kept.lines).toEqual([
      "2026-01-01T00:00:01.000Z  example.many  t-many  many  neutral  number 1",
      "2026-01-01T00:00:00.000Z  example.many  t-many  many  neutral  number 0",
    ]);
    // Its id is known here, so a task without records of it is no mistake.
    expect(await ofs(at, [...args, "--task", "t-none"])).toMatchObject({
      code: 0,
      out: `no records from example.many about task t-none in deliveries (${at.factory.id})\n`,
    });

    await at.ofs([...uninstall, "--purge"]);
    const purged = await ofs(at, args);
    expect(purged).toMatchObject({ code: 2, out: "" });
    expect(purged.err).toContain("no plugin with the id example.many");
  });

  it("has a text of wide characters cut by the cells it takes", async () => {
    const at = await newHome(temp);
    fill(at, 1, "記録".repeat(40));
    const [line = ""] = (await ofs(at, RECORDS, 100)).lines;
    expect(line).toMatch(/ {2}neutral {2}(?:記録)+記?…$/);
    // A character of two cells may leave the last one empty.
    expect(displayWidth(line)).toBeGreaterThanOrEqual(99);
    expect(displayWidth(line)).toBeLessThanOrEqual(100);
  });

  it("AC5, AC10: with many records has 50 listed, or --limit of them, and all counted", async () => {
    const at = await newHome(temp);
    fill(at, 53);
    const { lines } = await ofs(at, RECORDS);
    expect(lines).toHaveLength(51);
    expect(lines[0]).toContain("number 52");
    expect(lines[50]).toBe("3 more not shown; show all with: --limit 53");
    const two = await ofs(at, [...RECORDS, "--limit", "2"]);
    expect(two.lines).toHaveLength(3);
    expect(two.lines[2]).toBe("51 more not shown; show all with: --limit 53");
    const all = await ofs(at, [...RECORDS, "--limit", "53"]);
    expect(all.lines).toHaveLength(53);
    const asJson = await ofs(at, [...RECORDS, "--limit", "2", "--json"]);
    const { total, records } = parseJson(documentSchema, asJson.out);
    expect(total).toBe(53);
    expect(records.map((r) => r.record.id)).toEqual(["r52", "r51"]);
  });
});

it("AC9: docs/cli.md and docs/plugins.md name the command and its options", () => {
  for (const name of ["cli.md", "plugins.md"]) {
    const url = new URL(`../../docs/${name}`, import.meta.url);
    expect(readFileSync(url, "utf8"), name).toContain(
      "ofs plugin records --factory <factory> [<plugin>] [--task <task>] [--limit <n>] [--json]",
    );
  }
});
