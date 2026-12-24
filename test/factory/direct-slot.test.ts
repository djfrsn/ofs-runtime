/**
 * The landing slot of `factory/land/direct.mjs`, a base that moves while a change is checked,
 * and what a killed landing leaves behind: one landing at a time in a repository, never a
 * blocked one, never a forced push.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import {
  CHECK_ENDED,
  CHECK_LEFT,
  SLOT_HELD,
  SLOT_OWN,
} from "../../factory/land/direct.mjs";
import type { RetrySpec } from "../../src/exec/config.js";
import { retryInterval } from "../../src/exec/retry.js";
import { fakeGh } from "../helpers/fake-gh.js";
import {
  appears,
  CHECK,
  git,
  isRunning,
  type Landing,
  makeLanding,
} from "./direct-repos.js";
import { PR_URL } from "./queue-forge.js";

let dir = "";
let at: Landing;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-direct-slot-"));
  at = makeLanding(dir);
});
afterEach(() => {
  at.cleanUp();
});

/** The id of a process that has ended. */
function deadPid(): number {
  const ended = spawnSync(
    process.execPath,
    ["-e", "process.stdout.write(String(process.pid))"],
    {
      encoding: "utf8",
    },
  );
  return Number(ended.stdout);
}

function holdSlot(holder: {
  pid: number;
  at: number;
  task: string;
  check?: number;
  checkStarted?: string;
}): void {
  mkdirSync(dirname(at.slot), { recursive: true });
  writeFileSync(at.slot, JSON.stringify(holder));
}

describe("the landing slot", () => {
  it("makes a second landing wait, without blocking it, and lets it land on top afterwards", async () => {
    const before = at.tip();
    const a = at.task("task-a", { "a.txt": "a\n" });
    const b = at.task("task-b", { "b.txt": "b\n" });
    const started = join(dir, "started");
    const release = join(dir, "release");
    // Says it started, then waits until the test lets it go.
    const waits = at.checkFile(
      "waits.cjs",
      'const fs = require("node:fs"); fs.writeFileSync(process.env.STARTED, "");' +
        "const nap = new Int32Array(new SharedArrayBuffer(4));" +
        "while (!fs.existsSync(process.env.RELEASE)) Atomics.wait(nap, 0, 0, 25);",
    );
    const pass = at.checkFile("pass.cjs", "");

    const first = at.run(a, {
      LAND_CHECK: CHECK,
      CHECK_FILE: waits,
      STARTED: started,
      RELEASE: release,
      OFS_TASK_ID: "first-task",
    });
    await appears(started);

    // A `gh` that answers nothing it was not told: any call of the waiting run is recorded.
    const gh = fakeGh(dir, []);
    const waiting = await at.run(b, {
      ...gh.env,
      PULL_REQUEST: PR_URL,
      LAND_CHECK: CHECK,
      CHECK_FILE: pass,
    });
    expect(gh.calls()).toEqual([]);
    expect(waiting.code).toBe(75);
    expect(waiting.outputs).toEqual({
      waiting: `${SLOT_HELD} (task first-task)`,
    });
    expect(waiting.out.trim()).toBe(`${SLOT_HELD} (task first-task)`);
    expect(at.tip()).toBe(before);
    // The first landing's slot and worktree are untouched by the one that waited.
    expect(JSON.parse(readFileSync(at.slot, "utf8")).task).toBe("first-task");
    // Its worktree, and beside it the file its check writes to.
    expect(at.trees().filter((path) => !path.endsWith(".log"))).toHaveLength(1);

    writeFileSync(release, "");
    expect((await first).outputs?.result).toBe("merged");
    const landed = at.tip();

    const second = await at.run(b, { LAND_CHECK: CHECK, CHECK_FILE: pass });
    expect(second.outputs?.result, second.err).toBe("merged");
    expect(git(at.origin, "rev-parse", "main^")).toBe(landed);
    expect(at.subjects()).toEqual(["Add b.txt", "Add a.txt", "initial"]);
    expect(at.leftovers()).toEqual([]);
  });

  it("looks again within 30 seconds at every look, with the settings written for it", () => {
    const Retry = z.object({
      intervalSeconds: z.number(),
      backoff: z
        .object({ factor: z.number(), maxSeconds: z.number() })
        .optional(),
    });
    const written = (file: string, line: RegExp) => {
      const text = readFileSync(new URL(file, import.meta.url), "utf8");
      return Retry.parse(parse(line.exec(text)?.[1] ?? ""));
    };
    // The direct landing's example of the docs, and this factory's own landing.
    const settings = [
      written(
        "../../docs/delivery.md",
        /LAND_BY: direct\n(?:.*\n){1,6}?\s+retry: (\{.*\})/,
      ),
      written(
        "../../factory/factory.yaml",
        /LAND_BY: direct\n(?:.*\n){1,60}?\s+retry: (\{.*\})/,
      ),
    ];
    for (const { backoff, intervalSeconds } of settings) {
      const spec: RetrySpec = { intervalSeconds };
      if (backoff !== undefined) spec.backoff = backoff;
      const waits = [1, 2, 10, 100, 1000].map((run) =>
        retryInterval(spec, run),
      );
      expect(Math.max(...waits)).toBeLessThan(30);
    }
  });
});

describe("a slot that is held or was left", () => {
  it("takes over the slot of a process that is gone, another task's or its own", async () => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    holdSlot({ pid: deadPid(), at: Date.now(), task: "gone" });
    const ran = await at.run(a);
    expect(ran.outputs?.result, ran.err).toBe("merged");

    const b = at.task("task-b", { "b.txt": "b\n" });
    holdSlot({ pid: deadPid(), at: Date.now(), task: "task-b" });
    const own = await at.run(b, {
      OFS_TASK_ID: "task-b",
      LAND_CHECK: CHECK,
      CHECK_FILE: at.checkFile("pass.cjs", ""),
    });
    expect(own.outputs?.result, own.err).toBe("merged");
    expect(at.leftovers()).toEqual([]);
  });

  it("never says it waits for its own task, and takes its slot over when the process id is another program's", async () => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    // This test's process stands for the landing from before a restart: still ending.
    holdSlot({ pid: process.pid, at: Date.now(), task: "task-a" });
    const ending = await at.run(a, { OFS_TASK_ID: "task-a" });
    expect(ending.code).toBe(75);
    expect(ending.outputs).toEqual({ waiting: SLOT_OWN });
    expect(ending.out).not.toContain("task-a");

    // Windows does not say when a process started: there the slot is held until its bound.
    if (process.platform === "win32") return;
    // Taken before this process started, so the id was another process's then.
    const earlier = Date.now() - process.uptime() * 1000 - 60_000;
    holdSlot({ pid: process.pid, at: earlier, task: "task-a" });
    const ran = await at.run(a, {
      OFS_TASK_ID: "task-a",
      LAND_SLOT_STALE_SECONDS: "86400",
    });
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(at.leftovers()).toEqual([]);
  });

  it("waits on a slot a running process holds, and takes it over past its bound", async () => {
    const before = at.tip();
    const a = at.task("task-a", { "a.txt": "a\n" });
    holdSlot({ pid: process.pid, at: Date.now() - 5000, task: "slow" });

    const waiting = await at.run(a);
    expect(waiting.code).toBe(75);
    expect(waiting.outputs).toEqual({ waiting: `${SLOT_HELD} (task slow)` });
    expect(at.tip()).toBe(before);
    expect(JSON.parse(readFileSync(at.slot, "utf8")).task).toBe("slow");

    const ran = await at.run(a, { LAND_SLOT_STALE_SECONDS: "1" });
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(at.leftovers()).toEqual([]);
  });

  it("waits on a slot that was made and not written, and takes it over past its bound", async () => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    mkdirSync(dirname(at.slot), { recursive: true });
    writeFileSync(at.slot, "");

    const waiting = await at.run(a);
    expect(waiting.code).toBe(75);
    expect(waiting.outputs).toEqual({ waiting: SLOT_HELD });

    // Its writer was killed before it wrote: the file's own time is its age.
    const old = new Date(Date.now() - 60_000);
    utimesSync(at.slot, old, old);
    const ran = await at.run(a, { LAND_SLOT_STALE_SECONDS: "30" });
    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(at.leftovers()).toEqual([]);
  });
});

describe("what a killed landing leaves", () => {
  it("ends the check of a landing that was killed before the next one checks", async () => {
    const before = at.tip();
    const a = at.task("task-a", { "a.txt": "a\n" });
    const started = join(dir, "started");
    // Writes its own process id and never ends.
    const hangs = at.checkFile(
      "hangs.cjs",
      'require("node:fs").writeFileSync(process.env.STARTED, String(process.pid));' +
        "setInterval(() => {}, 1000);",
    );
    let script = 0;
    const killed = at.run(
      a,
      { LAND_CHECK: CHECK, CHECK_FILE: hangs, STARTED: started },
      (pid) => {
        script = pid;
      },
    );
    await appears(started);
    // Until the slot says when the check started (reading that takes a moment): a
    // landing killed before it has noted that leaves its check alone, and says why.
    while (
      readFileSync(started, "utf8") === "" ||
      !readFileSync(at.slot, "utf8").includes('"checkStarted"')
    )
      await new Promise((next) => setTimeout(next, 10));
    const check = Number(readFileSync(started, "utf8"));
    at.mine(check);
    const slotWas = readFileSync(at.slot, "utf8");
    process.kill(script, "SIGKILL");
    expect((await killed).outputs).toBeUndefined();
    expect(at.tip()).toBe(before);
    expect(at.leftovers()).toContain("slot");
    expect(isRunning(check)).toBe(true);
    try {
      const ran = await at.run(a, {
        LAND_CHECK: CHECK,
        CHECK_FILE: at.checkFile("pass.cjs", ""),
      });

      // A held folder never stands in the next landing's way: its worktree has its own name.
      expect(ran.outputs?.result, ran.err).toBe("merged");
      // A check that was left alone says why in the note, which is this failure's message.
      const note = `outcome: ${JSON.stringify(ran.outputs)}; slot was: ${slotWas}`;
      // Windows: what the killed landing's check started is not found again and is left to end
      // by itself (docs/delivery.md), so its end is not asserted there; `cleanUp` ends it.
      if (process.platform === "win32") return;
      expect(ran.outputs?.note, note).toContain(CHECK_ENDED);
      const until = Date.now() + 20_000;
      while (isRunning(check) && Date.now() < until)
        await new Promise((next) => setTimeout(next, 25));
      expect(isRunning(check), note).toBe(false);
      expect(at.leftovers()).toEqual([]);
    } finally {
      // A failure here must not leave the check running on the machine.
      if (isRunning(check)) process.kill(check, "SIGKILL");
    }
  });

  it("does not end a process the slot names that is not shown to be its check", async () => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    // A person's program that was given the id of a check long gone; it leads its own group.
    const theirs = spawn(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000)"],
      {
        detached: true,
        stdio: "ignore",
      },
    );
    const pid = theirs.pid ?? 0;
    at.mine(pid);
    try {
      holdSlot({
        pid: deadPid(),
        at: Date.now(),
        task: "long-ago",
        check: pid,
        checkStarted: "Thu Jan 1 00:00:00 1970",
      });

      const ran = await at.run(a);

      expect(ran.outputs?.result, ran.err).toBe("merged");
      expect(ran.outputs?.note).toContain(CHECK_LEFT);
      // Windows shows no process to be a check and says that instead.
      if (process.platform !== "win32")
        expect(ran.outputs?.note).toContain(`process ${pid}: it started at `);
      expect(isRunning(pid)).toBe(true);
      expect(at.leftovers()).toEqual([]);
    } finally {
      theirs.kill("SIGKILL");
    }
  });

  it("removes the worktree a killed landing left before it checks", async () => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    git(at.work, "worktree", "add", "-q", "--detach", at.tree, "main");
    writeFileSync(join(at.tree, "left-behind.txt"), "half a check\n");
    holdSlot({ pid: deadPid(), at: Date.now(), task: "killed" });
    // Fails where the old worktree's file is still there.
    const clean = at.checkFile(
      "clean.cjs",
      'if (require("node:fs").existsSync("left-behind.txt")) process.exit(1);',
    );

    const ran = await at.run(a, { LAND_CHECK: CHECK, CHECK_FILE: clean });

    expect(ran.outputs?.result, ran.outputs?.reason ?? ran.err).toBe("merged");
    expect(at.leftovers()).toEqual([]);
  });
});

describe("a base that moves while a change is checked", () => {
  it("is not pushed over: with no room in the stage's limit the landing waits, and the next run lands on the new tip", async () => {
    const a = at.task("task-a", { "a.txt": "a\n" });
    const other = at.task("other", { "other.txt": "a person's change\n" });
    const pushed = join(dir, "pushed");
    // The first time it runs, somebody else's commit reaches the base.
    const moves = at.checkFile(
      "moves.cjs",
      'const fs = require("node:fs"); if (!fs.existsSync(process.env.PUSHED)) {' +
        'fs.writeFileSync(process.env.PUSHED, "");' +
        'require("node:child_process").execFileSync("git", ["push", "-q", "origin", "HEAD:main"],' +
        "{ cwd: process.env.OTHER, stdio: 'ignore' }); }",
    );
    const env = {
      LAND_CHECK: CHECK,
      CHECK_FILE: moves,
      PUSHED: pushed,
      OTHER: other,
      // Room for one check at its bound, and not for a second after it.
      LAND_CHECK_TIMEOUT_SECONDS: "1800",
      OFS_STAGE_TIMEOUT_SECONDS: "2000",
    };

    const first = await at.run(a, env);

    expect(first.code, first.err).toBe(75);
    expect(first.outputs).toEqual({
      waiting:
        "landing: main moved while the change was checked, landing again",
    });
    const theirs = git(other, "rev-parse", "HEAD");
    expect(at.tip()).toBe(theirs);
    expect(git(a, "for-each-ref", "refs/ofs")).toBe("");
    expect(at.leftovers()).toEqual([]);

    const second = await at.run(a, env);
    expect(second.outputs?.result, second.err).toBe("merged");
    expect(git(at.origin, "rev-parse", "main^")).toBe(theirs);
    expect(at.subjects()).toEqual(["Add a.txt", "Add other.txt", "initial"]);
  });
});
