/**
 * `ofs check-slot [--queue <name>] -- <command>…`: a person, the foreman and an agent inside a
 * turn take a slot of the same queue the runtime's own checks wait in (docs/cli.md). It needs no
 * gate and no person, and it frees the slot however the command ends.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { updateConfig } from "../../src/registry/config.js";
import { openSlotQueue, type SlotQueue } from "../../src/runtime/slot-queue.js";
import { cli, useTemp } from "./helpers.js";
import { until } from "./queue-helpers.js";

const temp = useTemp();

/** A script that writes `<dir>/ran` and exits with `code`. */
function script(dir: string, code: number): string {
  const file = join(dir, `exit-${code}.mjs`);
  writeFileSync(
    file,
    `import { writeFileSync } from "node:fs";\n` +
      `writeFileSync(${JSON.stringify(join(dir, "ran"))}, "");\n` +
      `process.exit(${code});\n`,
  );
  return file;
}

/** A row of a holder whose process is gone, as a killed `ofs check-slot` leaves behind. */
function insertDeadHolder(home: string, queue: string): void {
  const db = new DatabaseSync(join(home, "runtime.db"));
  try {
    db.prepare(
      `INSERT INTO command_slots
         (owner, queue, ticket, pid, state, label, factory_id, task_id, enqueued_at, started_at, heartbeat_at)
       VALUES ('ghost', ?, 1, 2147483646, 'running', 'a killed check', '', '', ?, ?, ?)`,
    ).run(queue, Date.now(), Date.now(), Date.now());
  } finally {
    db.close();
  }
}

/** A queue handle on `home` that the test closes itself. */
function queueOn(env: NodeJS.ProcessEnv): SlotQueue {
  return openSlotQueue({ env, pollMs: 10 });
}

describe("ofs check-slot", () => {
  it("runs the command and frees the slot, and keeps its exit code", async () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    const dir = temp("work");
    const ok = await cli(["check-slot", "--", "node", script(dir, 0)], {
      home,
    });
    expect(ok.code).toBe(0);
    const failed = await cli(["check-slot", "--", "node", script(dir, 3)], {
      home,
    });
    expect(failed.code).toBe(3);
    const queue = queueOn(env);
    try {
      expect(queue.rows()).toEqual([]);
    } finally {
      queue.close();
    }
  });

  it("says that it waits, and runs when the slot is free", async () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1 };
    });
    const queue = queueOn(env);
    const held = await queue.take({ queue: "heavy", label: "a person" });
    try {
      const run = cli(["check-slot", "--", "node", script(temp("work"), 0)], {
        home,
      });
      await until(
        () => queue.rows().some((r) => r.state === "waiting"),
        "the command joined the queue",
      );
      held.release();
      const done = await run;
      expect(done.code).toBe(0);
      expect(done.err).toContain(
        "waiting for a slot of the heavy queue for `node",
      );
      expect(done.err).toContain("(0 ahead, 1 at a time)");
      expect(done.err).toMatch(/got a slot of the heavy queue after \d+s/);
      expect(queue.rows()).toEqual([]);
    } finally {
      held.release();
      queue.close();
    }
  }, 120_000);

  it("takes the slot of a holder whose process was killed", async () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1 };
    });
    const queue = queueOn(env);
    queue.close();
    insertDeadHolder(home, "heavy");
    const run = await cli(["check-slot", "--", "node", script(temp("w"), 0)], {
      home,
    });
    expect(run.code).toBe(0);
    expect(run.err).not.toContain("waiting for a slot");
  });

  it("two queues have their own limits and do not block each other", async () => {
    const home = temp("home");
    const env = { OFS_HOME: home };
    updateConfig(env, (c) => {
      c.limits.queues = { heavy: 1, browser: 1 };
    });
    const queue = queueOn(env);
    const held = await queue.take({ queue: "heavy", label: "a person" });
    try {
      // The `heavy` queue is full; a command of the `browser` queue runs at once.
      const other = await cli(
        [
          "check-slot",
          "--queue",
          "browser",
          "--",
          "node",
          script(temp("w"), 0),
        ],
        { home },
      );
      expect(other.code).toBe(0);
      expect(other.err).not.toContain("waiting for a slot");
    } finally {
      held.release();
      queue.close();
    }
  });

  it("refuses a queue name that is not one, and no command at all", async () => {
    const home = temp("home");
    const none = await cli(["check-slot"], { home });
    expect(none.code).toBe(2);
    expect(none.err).toContain("ofs check-slot -- npm run check");
    const bad = await cli(
      ["check-slot", "--queue", "none", "--", "node", "-v"],
      { home },
    );
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("is not a queue name");
  });
});
