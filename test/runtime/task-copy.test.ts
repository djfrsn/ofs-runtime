// @module-tag data
/**
 * The copy a task runs from (docs/execution.md, "The factory a task runs under"): one an earlier
 * version of ofs wrote, one this version cannot read, and none.
 */
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { factoryState } from "../../src/exec/factory-digest.js";
import { readConfig } from "../../src/registry/config.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { fakeDrivers, present } from "./helpers.js";
import {
  atGate,
  machine,
  MIDDLE,
  NEW_STEP,
  OLD_STEP,
  stages,
  written,
  yaml,
  type Machine,
} from "./own-files-helpers.js";
import { tamper } from "./verify-helpers.js";

/** Takes the task's copy away. */
function losesCopy(m: Machine, taskId: string): void {
  m.read((store) => {
    const { digest } = factoryState(store, taskId);
    rmSync(join(store.blobDir, present(digest, "the digest")));
  });
}

/** Changes the digest `task.created` recorded, as only another version of ofs could have. */
function setDigest(m: Machine, taskId: string, to: string | undefined): void {
  const db = m.read((store) => join(store.paths.dir, "state.db"));
  const body =
    to === undefined
      ? "json_remove(body, '$.payload.factoryDigest')"
      : `json_set(body, '$.payload.factoryDigest', '${to}')`;
  // The log refuses an update, so the trigger is dropped for this one statement.
  tamper(db, [
    "DROP TRIGGER IF EXISTS events_no_update",
    `UPDATE events SET body = ${body} WHERE task_id = '${taskId}' AND type = 'task.created'`,
  ]);
}

/** Gives the task the copy another version of ofs would have written: its own with `from` as `to`. */
function rewriteCopy(m: Machine, taskId: string, from: string, to: string) {
  const digest = m.read((store) => {
    const own = present(factoryState(store, taskId).digest, "the digest");
    const copy = readFileSync(join(store.blobDir, own), "utf8");
    const text = copy.replace(from, to);
    expect(text).not.toBe(copy);
    const next = createHash("sha256").update(text).digest("hex");
    writeFileSync(join(store.blobDir, next), text);
    return next;
  });
  setDigest(m, taskId, digest);
  return digest;
}

const otherFormat = (m: Machine, taskId: string) =>
  void rewriteCopy(m, taskId, '"format":1', '"format":2');

describe("a task opened by a version whose copies had no format number", () => {
  it.each([
    ["the present files are the same", yaml(OLD_STEP, MIDDLE)],
    ["the files were edited", yaml(NEW_STEP, "")],
  ])(
    "goes on from its copy, by an answer and by the runner, when %s",
    async (_what, edited) => {
      const m = await machine(yaml(OLD_STEP, MIDDLE));
      const tasks = [await atGate(m), await atGate(m)];
      const digests = tasks.map(({ taskId }) =>
        rewriteCopy(m, taskId, '"format":1,', ""),
      );
      m.write("factory.yaml", edited);

      const [first, second] = [
        present(tasks[0], "a task"),
        present(tasks[1], "a task"),
      ];
      const answered = await m.run("answer", first.gateId, "ship");
      expect(answered.code, answered.err).toBe(0);
      await m.run("answer", second.gateId, "ship", "--no-run");
      const drained = await m.run("start", "--drain");
      expect(drained.out).toContain("runner stopped: 1 run, 0 with errors");

      for (const [i, { taskId }] of tasks.entries()) {
        expect(m.read((s) => s.getTask(taskId)?.status)).toBe("completed");
        expect(written(m, taskId, "tidied")).toBe("old\n");
        // It is still the task of the copy it started with.
        expect(m.read((s) => factoryState(s, taskId).digest)).toBe(digests[i]);
      }
      expect(stages(m).filter((id) => id === "middle")).toHaveLength(2);
    },
  );
});

const CANCEL = (id: string) =>
  `task ${id} cannot go on: the runtime has no usable copy of the factory's files the task started with; cancel it with: ofs cancel ${id} and run the request again`;

describe("a task without a copy this version can read", () => {
  it.each([
    [
      "of another format",
      otherFormat,
      (id: string) =>
        `task ${id} cannot go on: this version of ofs cannot read the copy of the factory's files the task started with (format 2, and it reads 1); run the task with the version of ofs that started it, or move it to the present files with: ofs accept ${id}`,
    ],
    ["that is gone", losesCopy, CANCEL],
    [
      "with no digest in its log",
      (m: Machine, id: string) => setDigest(m, id, undefined),
      CANCEL,
    ],
  ])(
    "stops with what to do, once in its log, while others go on (a copy %s)",
    async (_what, breaks, message) => {
      const m = await machine(yaml(OLD_STEP, MIDDLE));
      const broken = await atGate(m);
      // Another task of the same factory, on other files.
      m.write("factory.yaml", yaml(NEW_STEP, MIDDLE));
      const other = await atGate(m);
      for (const { gateId } of [broken, other])
        await m.run("answer", gateId, "ship", "--no-run");
      breaks(m, broken.taskId);

      for (let i = 0; i < 2; i += 1) {
        const drained = await m.run("start", "--drain");
        expect(drained.out).toContain(message(broken.taskId));
        expect(drained.out).toContain("0 with errors");
      }
      expect(m.read((s) => s.getTask(other.taskId)?.status)).toBe("completed");
      const status = m.read((s) => s.getTask(broken.taskId)?.status);
      expect(["running", "waiting_gate"]).toContain(status);
      const errors = m.read((s) => s.eventsOf(broken.taskId, ["error"]));
      expect(errors.map((e) => e.payload.message)).toEqual([
        message(broken.taskId),
      ]);
      const resumed = await m.run("resume", broken.taskId);
      expect(resumed.code).toBe(1);
      expect(resumed.err).toContain(message(broken.taskId));
      expect((await m.run("show", broken.taskId)).out).toContain(
        message(broken.taskId),
      );
      // What the message says works.
      const act = message(broken.taskId).includes("ofs accept")
        ? "accept"
        : "cancel";
      const acted = await m.run(act, broken.taskId);
      expect(acted.code, acted.err).toBe(0);
      expect(m.read((s) => s.getTask(broken.taskId)?.status)).toBe(
        act === "accept" ? "completed" : "cancelled",
      );
    },
  );
});

describe("a finished task that owes a step and has no copy", () => {
  it("is named once by a runner, however often it looks", async () => {
    const m = await machine(yaml(OLD_STEP, MIDDLE));
    const { taskId, gateId } = await atGate(m);
    await m.run("answer", gateId, "ship");
    // On the same files the runner would write the same copy again.
    m.write("factory.yaml", yaml(NEW_STEP, MIDDLE));
    losesCopy(m, taskId);
    const rt = openRuntime({
      env: m.env,
      pollMs: 2,
      driverFactory: fakeDrivers().factory,
    });
    const quit = new AbortController();
    let loop: Promise<unknown> = Promise.resolve();
    try {
      const entry = present(readConfig(m.env).factories[0], "the factory");
      const store = rt.store(entry);
      const [end] = store.eventsOf(taskId, ["task.completed"]);
      const endSeq = present(end, "the end").seq;
      const owed = { end: "completed" as const, endSeq, steps: ["other"] };
      store.append(taskId, [{ type: "finally.owed", payload: owed }], {
        runId: `${taskId}/root`,
      });
      const listed = vi.spyOn(store, "tasksToLookAt");
      const said: string[] = [];
      loop = runStartLoop(rt, {
        signal: quit.signal,
        retryDelayMs: 0,
        log: (line) => said.push(line),
      });
      const refusals = () =>
        said.filter((line) => line.includes("after its end by hand"));
      const wait = { interval: 2, timeout: 10_000 };
      await vi.waitFor(() => expect(refusals()).toHaveLength(1), wait);
      const looks = listed.mock.calls.length + 10;
      await vi.waitFor(
        () => expect(listed.mock.calls.length).toBeGreaterThan(looks),
        wait,
      );
      expect(refusals()).toHaveLength(1);
    } finally {
      quit.abort();
      await loop;
      await rt.close();
    }
  });
});
