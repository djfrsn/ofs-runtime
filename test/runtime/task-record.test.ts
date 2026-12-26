// @module-tag data
/**
 * What a task's row holds (docs/execution.md, "The store"): its ticket, name, trigger and source,
 * filled from the log of an older store, checked by `ofs verify`, and what the runner and a lookup
 * read. And the one description of a new task that every door hands over.
 */
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { START_PATH, Started } from "../../src/app/act.js";
import { cancelTask } from "../../src/exec/interventions.js";
import type { Store } from "../../src/exec/store.js";
import { readConfig } from "../../src/registry/config.js";
import { locateTask } from "../../src/runtime/records.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { room } from "../app/act-helpers.js";
import {
  connect,
  homeEnv,
  StartResult,
  type ToolArguments,
} from "../mcp/helpers.js";
import { logOf } from "../review/helpers.js";
import { fakeDrivers, present, taskIdFrom, useTemp } from "./helpers.js";
import { KEY, scratchHome, stateDbOf, type Scratch } from "./ticket-helpers.js";
import { olderStore, readValue, tamper } from "./verify-helpers.js";

const temp = useTemp();

/** Runs `ofs` and returns what it printed; it must succeed. */
async function out(s: Scratch, ...args: string[]): Promise<string> {
  const ran = await s.run(args);
  expect(ran.code, ran.out + ran.err).toBe(0);
  return ran.out;
}

const queue = async (s: Scratch, request: string, ...flags: string[]) =>
  taskIdFrom(
    (
      await out(s, "run", request, "--factory", s.factory, "--detach", ...flags)
    ).replace("queued ", ""),
  );

/** Opens the scratch home's runtime and the store of its one factory. */
async function withStore<T>(
  s: Scratch,
  use: (at: {
    store: Store;
    runtime: ReturnType<typeof openRuntime>;
    create: (request: string, ticket?: string) => string;
  }) => T | Promise<T>,
): Promise<T> {
  const env = homeEnv(s.home);
  const runtime = openRuntime({ env, driverFactory: fakeDrivers().factory });
  try {
    const entry = present(readConfig(env).factories[0], "the factory");
    const { store, executor } = await runtime.prepare(entry);
    const create = (request: string, ticket?: string) =>
      executor.createTask(request, { ticket }).id;
    return await use({ store, runtime, create });
  } finally {
    await runtime.close();
  }
}

describe("a home from before the row held them", () => {
  it("has every task's ticket, name and source from its log, and verifies clean", async () => {
    const s = await scratchHome(temp, "older-record");
    const keyed = await queue(s, "one", "--ticket", KEY, "--name", "Fix login");
    const derived = await queue(s, "The page is slow");
    const renamed = await queue(s, "three", "--name", "First");
    await out(s, "rename", renamed, "Second");
    const bare = await queue(s, "four", "--name", "Fourth");
    await out(s, "rename", bare, "");
    const read = () => withStore(s, ({ store }) => store.listTasks());
    const before = await read();
    expect(before.map((t) => [t.id, t.ticket, t.name, t.standIn])).toEqual([
      [keyed, KEY, "Fix login", undefined],
      [derived, undefined, "The page is slow", true],
      [renamed, undefined, "Second", undefined],
      [bare, undefined, undefined, undefined],
    ]);
    for (const task of before) expect(task.factorySource).toBeDefined();

    olderStore(stateDbOf(s));
    expect(await read()).toEqual(before);
    await out(s, "verify", "--all");
    expect(await out(s, "show", KEY)).toContain(keyed);
  });

  it("is refused by a runtime older than its store", async () => {
    const s = await scratchHome(temp, "newer-record");
    await queue(s, "one");
    tamper(stateDbOf(s), ["UPDATE schema_version SET version = version + 1"]);
    const refused = await s.run(["tasks"]);
    expect(refused.code).not.toBe(0);
    expect(refused.out + refused.err).toContain("is newer than this runtime");
  });
});

describe("a row that is not what the log leads to", () => {
  it.each([
    ["ticket", "'other'", "task-ticket"],
    ["name", "'other'", "task-name"],
    ["stand_in", "1", "task-name"],
    ["started_by", `'{"automation":"a","key":"k"}'`, "task-trigger"],
    ["factory_source", "NULL", "task-source"],
  ])("is found by ofs verify: %s", async (column, value, kind) => {
    const s = await scratchHome(temp, "row");
    await queue(s, "one", "--ticket", KEY, "--name", "Fix login");
    tamper(stateDbOf(s), [`UPDATE tasks SET ${column} = ${value}`]);
    const found = await s.run(["verify", "--all"]);
    expect(found.code).toBe(1);
    expect(found.out).toContain(`1 difference (${kind})`);
  });
});

/** How SQLite finds the rows of each statement `use` runs on the tasks or the log. */
function plansOf(db: string, use: () => void): string[] {
  const prepared = vi.spyOn(DatabaseSync.prototype, "prepare");
  const asked: string[] = [];
  try {
    use();
    asked.push(...prepared.mock.calls.map(([sql]) => sql));
  } finally {
    prepared.mockRestore();
  }
  const handle = new DatabaseSync(db, { readOnly: true });
  try {
    return asked
      .filter((sql) => /^\s*SELECT\b.*\bFROM (?:tasks|events)\b/s.test(sql))
      .map((sql) =>
        handle
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .all(...Array.from(sql.matchAll(/\?/g), () => null))
          .map((row) => String(row["detail"]))
          .join("; "),
      );
  } finally {
    handle.close();
  }
}

describe("a home with a thousand ended tasks", () => {
  it("looks at the tasks that are open or may owe steps, and finds one by its ticket, through an index", async () => {
    const s = await scratchHome(temp, "thousand");
    await withStore(s, ({ store, runtime, create }) => {
      const ended = store.transaction(() =>
        Array.from({ length: 1000 }, (_, i) => {
          const id = create(`Do ${i}.`, `K-${i}`);
          cancelTask(store, id, { by: "human" });
          return id;
        }),
      );
      const open = create("Wait.", KEY);
      expect(store.tasksToLookAt()).toHaveLength(1001);
      // What a runner does once with the ends it finds to owe nothing.
      store.settleEnds(ended, store.maxSeq());
      expect(store.tasksToLookAt().map((t) => t.id)).toEqual([open]);

      const plans = plansOf(stateDbOf(s), () => {
        store.tasksToLookAt();
        expect(locateTask(runtime, "K-7").task.id).toBe(ended[7]);
        expect(store.startedBy("inbox")).toEqual([]);
      });
      expect(plans.length).toBeGreaterThanOrEqual(3);
      for (const plan of plans) expect(plan).not.toMatch(/SCAN (tasks|events)/);
    });
  });

  it("is settled by the first look of a runner, also after the store was moved on", async () => {
    const s = await scratchHome(temp, "settled");
    await withStore(s, ({ store, create }) => {
      for (const request of ["One.", "Two."])
        cancelTask(store, create(request), { by: "human" });
    });
    olderStore(stateDbOf(s));
    const left = () =>
      readValue(stateDbOf(s), "SELECT COUNT(*) FROM ends_to_check");
    await out(s, "tasks");
    expect(left()).toBe("2");
    await out(s, "start", "--drain");
    expect(left()).toBe("0");
  });

  it("keeps an end that was written after the look that settles", async () => {
    const s = await scratchHome(temp, "race");
    await withStore(s, ({ store, create }) => {
      const id = create("One.");
      const seq = store.maxSeq();
      cancelTask(store, id, { by: "human" });
      store.settleEnds([id], seq);
      expect(store.tasksToLookAt().map((t) => t.id)).toEqual([id]);
    });
  });
});

/** Writes a file into the scratch home, where `ofs` runs, and returns its name. */
function given(s: Scratch, name: string, text: string): string {
  writeFileSync(join(s.home, name), text);
  return name;
}

describe("the doors a task is started at", () => {
  it("record the same task but for who started it", async () => {
    const s = await scratchHome(temp, "same");
    const request = "  make the greeting kinder\n";
    const ticket = "X-kinder";
    const name = "Kinder greeting";
    const text = "# A note\n\nBe kind.\n";
    const criteria = ["The greeting names the reader", "No test is removed"];
    const list = criteria.map((c, i) => `${i + 1}. ${c}`).join("\n");
    const documents = [{ name: "note.md", content: text }];
    const said = { factory: s.factory, request, ticket, name, documents };

    const flags = ["--ticket", ticket, "--name", name];
    flags.push("--criteria", given(s, "criteria.md", list));
    flags.push("--attach", given(s, "note.md", text));
    const typed = await queue(s, request, ...flags);
    const mcp = await connect({ home: s.home, spawnPid: process.pid });
    let asked: string;
    try {
      const { json } = await mcp.call("start_task", { ...said, criteria });
      asked = StartResult.parse(json).task.taskId;
    } finally {
      await mcp.close();
    }
    const page = await room(s.home);
    const sent = await page.act(START_PATH, { ...said, criteria: list });
    const clicked = Started.parse(JSON.parse(sent.body)).task.id;

    /** The events of the start, without the task's own id and who caused each. */
    const recorded = async (id: string) =>
      (await logOf(s.home, id)).map(({ type, payload }) => {
        const { actor, ...rest } = payload;
        return { type, rest: JSON.stringify(rest).replaceAll(id, "ID"), actor };
      });
    const all = await Promise.all([typed, asked, clicked].map(recorded));
    const [first = [], ...others] = all.map((events) =>
      events.map(({ type, rest }) => ({ type, rest })),
    );
    expect(first.map((e) => e.type)).toContain("task.created");
    expect(first[0]?.rest).toContain('"request":"make the greeting kinder"');
    for (const other of others) expect(other).toEqual(first);
    expect(all.map(([created]) => created?.actor)).toMatchObject([
      { via: "cli" },
      { via: "mcp" },
      { via: "control-room" },
    ]);
  });

  it("refuse a field that is wrong, and no task exists", async () => {
    const s = await scratchHome(temp, "wrong");
    const fine = { factory: s.factory, request: "a change", name: "A change" };
    const pdf = [{ name: "design.pdf", content: "x" }];
    const long = "x".repeat(4001);
    const mcp = await connect({ home: s.home, spawnPid: process.pid });
    const page = await room(s.home);
    const run = (request: string, ...flags: string[]) =>
      s.run(["run", request, "--factory", s.factory, "--detach", ...flags]);
    /** What each door says; every one must refuse. */
    const refusals = async (
      flags: string[],
      agent: ToolArguments,
      body: ToolArguments,
    ) => {
      const typed = await run(String(agent["request"] ?? "a change"), ...flags);
      const asked = await mcp.call("start_task", { ...fine, ...agent });
      const sent = await page.act(START_PATH, { ...fine, ...body });
      expect([typed.code, asked.isError, sent.status >= 400]).toEqual([
        2,
        true,
        true,
      ]);
      return [typed.err, asked.text, sent.body];
    };
    try {
      const ticket = { ticket: "not a key" };
      for (const said of await refusals(
        ["--ticket", ticket.ticket],
        ticket,
        ticket,
      ))
        expect(said).toContain("is not a ticket key");
      const name = { name: "two\nlines" };
      await refusals(["--name", name.name], name, name);
      for (const said of await refusals(
        ["--criteria", given(s, "long.md", long)],
        { criteria: [long] },
        { criteria: long },
      ))
        expect(said).toContain("at most 4000");
      for (const said of await refusals(
        ["--attach", given(s, "design.pdf", "x")],
        { documents: pdf },
        { documents: pdf },
      ))
        expect(said).toContain("design.pdf");
      const blank = { request: "  " };
      await refusals([], blank, blank);

      // The page has no field for these two, and an agent none for the risk.
      const effort = await run("a change", "--effort", "very high");
      expect(effort.code).toBe(2);
      expect(effort.err).toContain("error: --effort ");
      const asked = await mcp.call("start_task", {
        ...fine,
        effort: ["very high"],
      });
      expect(asked.isError).toBe(true);
      expect(asked.text).toContain("effort: ");
      const risk = await run("a change", "--risk", "huge");
      expect([risk.code, risk.err]).toEqual([
        2,
        expect.stringContaining("--risk must be low, medium or high"),
      ]);
    } finally {
      await mcp.close();
    }
    expect(await withStore(s, ({ store }) => store.listTasks())).toEqual([]);
  });
});
