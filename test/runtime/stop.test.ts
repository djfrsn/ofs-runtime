/**
 * `ofs stop` and `ofs restart` in process, where no process has to exit: what they say when there
 * is nothing to stop, when the process cannot be asked, and when they refuse. The real processes
 * are in stop-process.test.ts.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MachineState } from "../../src/runtime/machine.js";
import { cli, useTemp } from "./helpers.js";

const temp = useTemp();

/** Writes the lock of a runtime process `pid` with a fresh heartbeat, as a process that cannot be asked leaves it. */
function lockOf(home: string, pid: number): void {
  MachineState.open({ OFS_HOME: home }).close();
  const db = new DatabaseSync(join(home, "runtime.db"));
  db.prepare(
    "INSERT INTO processes (name, owner, pid, started_at, heartbeat_at) VALUES ('start', 'other', ?, ?, ?)",
  ).run(pid, Date.now(), Date.now());
  db.close();
}

describe("ofs stop with nothing to stop", () => {
  it.each([["stop"], ["stop", "--now"]])(
    "%s %s: says that no runtime process runs, and exits 0",
    async (...args) => {
      const run = await cli(args, { home: temp("home") });
      expect(run).toEqual({
        code: 0,
        out: "no runtime process is running on this OFS_HOME\n",
        err: "",
      });
    },
  );

  it("says that the process is gone when a dead one left a fresh heartbeat", async () => {
    const home = temp("home");
    // A process that has ended: its id names nobody.
    const { pid } = spawnSync(process.execPath, ["-e", ""]);
    lockOf(home, pid);
    const run = await cli(["stop"], { home });
    expect(run).toEqual({
      code: 0,
      out: `the runtime process (pid ${pid}) is gone, and only its old heartbeat was left\n`,
      err: "",
    });
  });
});

describe("a runtime process that cannot be asked", () => {
  it("one of an earlier version is not waited for, and ofs restart starts nothing", async () => {
    const home = temp("home");
    // Alive, and without the row a process that looks for requests writes.
    lockOf(home, process.pid);
    for (const command of ["stop", "restart"]) {
      const run = await cli([command], { home });
      expect(run.code, command).toBe(1);
      expect(run.err).toContain("runs a version that does not know ofs stop");
      expect(run.out).toBe("");
    }
    const restart = await cli(["restart"], { home });
    expect(restart.err).toContain("nothing was started");
  });
});

describe("ofs restart", () => {
  it("starts when nothing ran", async () => {
    const run = await cli(["restart", "--drain"], { home: temp("home") });
    expect(run.code, run.err).toBe(0);
    expect(run.out).toMatch(
      /^no runtime process is running on this OFS_HOME\nruntime started: .* \(drain\)\nruntime stopped/,
    );
  });

  it("leaves the running process alone when the machine config is invalid", async () => {
    const home = temp("home");
    const holder = MachineState.open({ OFS_HOME: home });
    try {
      const lock = holder.acquireRuntimeLock();
      writeFileSync(join(home, "config.yaml"), "limits: [\n");
      const run = await cli(["restart"], { home });
      expect(run.code).toBe(2);
      expect(run.err).toContain("config.yaml cannot be parsed");
      expect(lock.held?.stopAsked()).toBeUndefined();
      lock.held?.release();
    } finally {
      holder.close();
    }
  });
});

describe("an agent of a running task", () => {
  it.each(["stop", "restart"])(
    "is refused ofs %s: it would wait for its own turn",
    async (command) => {
      const home = temp("home");
      const holder = MachineState.open({ OFS_HOME: home });
      try {
        const lock = holder.acquireRuntimeLock();
        const run = await cli([command], {
          home,
          env: { OFS_AGENT_SESSION: "1" },
        });
        expect(run.code).toBe(2);
        expect(run.err).toContain("cannot stop or restart the runtime");
        expect(lock.held?.stopAsked()).toBeUndefined();
        lock.held?.release();
      } finally {
        holder.close();
      }
    },
  );
});
