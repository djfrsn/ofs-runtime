// @module-tag data
/**
 * `ofs verify`: a task's rows compared with the state its own events lead to. This file covers
 * the command itself — a task only the runtime wrote, `--all`, `--json`, that it changes no file
 * of the home, that it is not human-only, and its usage errors. The differences it finds are in
 * `verify-tampering.test.ts`.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Store } from "../../src/exec/store.js";
import { verifyTaskState } from "../../src/exec/verify.js";
import { cli, parseJson, taskIdFrom, useTemp } from "./helpers.js";
import {
  AllVerifications,
  atGate,
  snapshot,
  tamper,
  Verification,
} from "./verify-helpers.js";

const temp = useTemp();

describe("a task that was only ever written by the runtime", () => {
  it("is consistent, and says so with exit 0", async () => {
    const s = await atGate(temp, "clean");
    const answered = await s.run(["answer", s.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toContain("completed");

    const verified = await s.run(["verify", s.taskId]);
    expect(verified.code, verified.out + verified.err).toBe(0);
    expect(verified.out).toMatch(
      new RegExp(
        `^task ${s.taskId} in ${s.factory} \\(${s.factoryId}\\): consistent \\(\\d+ events\\)\n$`,
      ),
    );

    const json = await s.run(["verify", s.taskId, "--json"]);
    const result = parseJson(Verification, json.out);
    expect(result.consistent).toBe(true);
    expect(result.differences).toEqual([]);
    expect(result.events).toBeGreaterThan(10);
  });
});

describe("ofs verify --all", () => {
  it("verifies every task of every registered factory and reports in JSON", async () => {
    const s = await atGate(temp, "all-json");
    const second = await s.run([
      "run",
      "another change",
      "--factory",
      s.factory,
    ]);
    expect(second.code, second.err).toBe(0);
    const other = taskIdFrom(second.out);

    const text = await s.run(["verify", "--all"]);
    expect(text.code, text.out + text.err).toBe(0);
    expect(text.out).toContain("verified 2 tasks of 1 registered factory");

    tamper(s.db, [
      `UPDATE visits SET count = 7 WHERE task_id = '${other}' AND stage = 'implement'`,
    ]);
    const json = await s.run(["verify", "--all", "--json"]);
    expect(json.code).toBe(1);
    const report = parseJson(AllVerifications, json.out);
    expect(report.verified).toBe(2);
    expect(report.differing).toBe(1);
    expect(report.tasks.filter((t) => t.consistent)).toHaveLength(1);
    expect(
      report.tasks.find((t) => t.taskId === other)?.differences[0]?.kind,
    ).toBe("stage-visits");
  });
});

describe("ofs verify changes nothing and refuses nobody", () => {
  it("leaves every file of the home as it was", async () => {
    const s = await atGate(temp, "readonly");
    const before = snapshot(s.home);

    expect((await s.run(["verify", s.taskId])).code).toBe(0);
    expect((await s.run(["verify", "--all"])).code).toBe(0);
    expect((await s.run(["verify", s.taskId, "--json"])).code).toBe(0);

    const after = snapshot(s.home);
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (path) => before.get(path) !== after.get(path),
    );
    // Only SQLite's own -shm and -wal files may appear (a WAL database's first reader makes them).
    expect(changed.filter((path) => !/\.db-(shm|wal)$/.test(path))).toEqual([]);
    for (const path of changed)
      expect(before.has(path), `${path} existed before and changed`).toBe(
        false,
      );
  });

  it("runs inside an agent session, where answering a gate is refused", async () => {
    const s = await atGate(temp, "agent");
    const out = await cli(["verify", s.taskId], {
      home: s.home,
      cwd: s.home,
      env: { OFS_AGENT_SESSION: "1" },
      interactive: false,
    });
    expect(out.code, out.err).toBe(0);
    expect(out.out).toContain("consistent");
  });
});

describe("ofs verify: usage", () => {
  it("needs a task id or --all, and reports an unknown task", async () => {
    const s = await atGate(temp, "usage");
    const bare = await s.run(["verify"]);
    expect(bare.code).toBe(2);
    expect(bare.err).toContain("ofs verify needs a task id, or --all");

    const unknown = await s.run(["verify", "t-zzzzzz"]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain("no task t-zzzzzz in any registered factory");

    const elsewhere = await s.run([
      "verify",
      "t-zzzzzz",
      "--factory",
      s.factory,
    ]);
    expect(elsewhere.code).toBe(2);
    expect(elsewhere.err).toContain(`no task t-zzzzzz in ${s.factory}`);

    const notAnId = await s.run(["verify", "nonsense", "--factory", s.factory]);
    expect(notAnId.code).toBe(2);
    expect(notAnId.err).toContain("is not a task id");
  });

  it("throws for a task with no row at all", async () => {
    const s = await atGate(temp, "norow");
    const store = Store.openReadOnly({
      home: s.home,
      id: s.factoryId,
      dir: join(s.home, "factories", s.factoryId),
      stateDb: s.db,
      workspaces: join(s.home, "factories", s.factoryId, "workspaces"),
    });
    try {
      expect(() => verifyTaskState(store, "t-zzzzzz")).toThrow(
        /no task t-zzzzzz in this factory/,
      );
    } finally {
      store.close();
    }
  });
});
