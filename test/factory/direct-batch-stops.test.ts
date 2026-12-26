// @module-tag protection
/**
 * What stops a batch of `factory/land/direct.mjs` halfway (`LAND_BATCH`): a change that goes away
 * while it is checked, a landing that is killed, and a task that mends the base and goes first.
 */
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect } from "vitest";
import { z } from "zod";
import { BATCH_LEFT, MEND_FIRST } from "../../factory/land/direct.mjs";
import { BESIDE } from "../helpers/beside.js";
import {
  AB,
  ABC,
  type Batch,
  DIRECT,
  it,
  MEND,
  SHORT,
} from "./direct-batch-setup.js";
import { appears, git, until } from "./direct-repos.js";

/** Code that runs `file` in the worktree of t-b, as its own command does. */
const script = (t: Batch, file: string, ...args: string[]) =>
  `spawnSync(process.execPath, ${JSON.stringify([file, ...args])}, { cwd: ${JSON.stringify(join(t.dir, "t-b"))}, env: { ...process.env, OFS_TASK_ID: "t-b" } });`;
const waitingFile = (t: Batch) => join(dirname(t.at.slot), "waiting");

describe(
  "a change that goes away while it is checked with others",
  BESIDE,
  () => {
    it.for<[how: string, during: (t: Batch) => string]>([
      ["is cancelled", (t) => script(t, fileURLToPath(DIRECT), "release")],
      ["is cancelled in this factory", (t) => script(t, MEND, "release")],
      [
        "has a new commit",
        (t) =>
          `git(${JSON.stringify(join(t.dir, "t-b"))}, "commit", "-q", "--allow-empty", "-m", "More");`,
      ],
      [
        "has lost its worktree",
        (t) =>
          `fs.rmSync(${JSON.stringify(join(t.dir, "t-b"))}, { recursive: true });`,
      ],
      [
        "has not looked for longer than the limit",
        (t) =>
          `for (const name of fs.readdirSync(${JSON.stringify(waitingFile(t))})) {
          const file = ${JSON.stringify(waitingFile(t))} + "/" + name;
          const one = JSON.parse(fs.readFileSync(file, "utf8"));
          if (one.task === "t-b") fs.writeFileSync(file, JSON.stringify({ ...one, seen: one.seen - 601000 }));
        }`,
      ],
    ])(
      "is not pushed when it %s, and the others land",
      async ([, during], { t }) => {
        const { checking, look, inLine, abc } = t;
        abc();
        const { env, runs } = checking(during(t));
        inLine(ABC, env);

        const a = await look("t-a", { ...env, ...SHORT });

        expect(a.outputs?.result, a.err).toBe("merged");
        expect(t.at.subjects()).toEqual(["Add c.txt", "Add a.txt", "initial"]);
        // No check passed on these two alone, so they got a full one.
        expect(runs().map((run) => run.kind)).toEqual(["full", "full"]);
        expect(runs()[1]?.commit).toBe(t.at.tip());
        expect((await look("t-c", env)).outputs?.commit).toBe(t.at.tip());
      },
    );

    it("is checked again when it is the one that has the slot", async ({
      t,
    }) => {
      const { checking, look, inLine, ab } = t;
      ab();
      const own = join(t.dir, "t-a");
      const { env, runs } = checking(
        `git(${JSON.stringify(own)}, "commit", "-q", "--allow-empty", "-m", "More");`,
      );
      inLine(AB, env);
      const a = await look("t-a", env);
      expect(a.outputs?.result, a.err).toBe("merged");
      expect(runs()).toHaveLength(2);
      expect(git(t.at.origin, "log", "-1", "--format=%B", "main~1")).toContain(
        "- More",
      );
    });

    it("is not pushed with no time for another check either", async ({ t }) => {
      const { checking, look, inLine, ab } = t;
      ab();
      const before = t.at.tip();
      const { env } = checking(script(t, fileURLToPath(DIRECT), "release"));
      const tight = {
        ...env,
        LAND_CHECK_TIMEOUT_SECONDS: "1800",
        OFS_STAGE_TIMEOUT_SECONDS: "2000",
      };
      inLine(AB, tight);
      const a = await look("t-a", tight);
      expect(a.outputs, a.err).toEqual({ waiting: BATCH_LEFT });
      expect(t.at.tip()).toBe(before);
    });
  },
);

describe("a landing with a batch that is killed", BESIDE, () => {
  it("leaves nothing landed when it dies during the check, and the others go on", async ({
    t,
  }) => {
    const { checking, look, waitInLine, abc } = t;
    abc();
    const before = t.at.tip();
    const started = join(t.dir, "started");
    // The check goes on until its landing is killed: then the test removes the file.
    const { env, runs } = checking(
      `fs.writeFileSync(${JSON.stringify(started)}, "");
      const nap = new Int32Array(new SharedArrayBuffer(4));
      while (fs.existsSync(${JSON.stringify(started)})) Atomics.wait(nap, 0, 0, 25);`,
    );
    await waitInLine(ABC, env);
    let holder = 0;
    const killed = t.at.run(
      join(t.dir, "t-a"),
      { OFS_TASK_ID: "t-a", ...env },
      (pid) => {
        holder = pid;
      },
    );
    await appears(started);
    process.kill(holder, "SIGKILL");
    await killed;
    rmSync(started);
    expect(t.at.tip()).toBe(before);

    // Its own record is there still, so the next landing takes it along with the rest.
    const b = await look("t-b", env);
    expect(b.outputs?.result, b.err).toBe("merged");
    expect(runs()).toHaveLength(2);
    expect(t.at.subjects()).toHaveLength(4);
    for (const name of ["t-a", "t-c"])
      expect((await look(name, env)).outputs?.result).toBe("merged");
    expect(t.at.subjects()).toHaveLength(4);
  });

  // The remote's hook ends the landing at the moment of the push. Git's `sh` on Windows does not
  // know the ids of the system's processes.
  it.skipIf(process.platform === "win32").for([
    ["none of it", 1],
    ["all of it", 0],
  ] as const)(
    "has %s on the base when it dies at the push",
    async ([, code], { t }) => {
      const { checking, look, inLine, abc } = t;
      abc();
      const pid = join(t.dir, "pid");
      const hook = join(t.at.origin, "hooks", "pre-receive");
      mkdirSync(dirname(hook), { recursive: true });
      writeFileSync(
        hook,
        `#!/bin/sh\nkill -9 "$(cat '${pid}')"\nexit ${code}\n`,
      );
      chmodSync(hook, 0o755);
      const { env, runs } = checking();
      inLine(ABC, env);
      const before = t.at.tip();
      const killed = await t.at.run(
        join(t.dir, "t-a"),
        { OFS_TASK_ID: "t-a", ...env },
        (id) => {
          writeFileSync(pid, String(id));
        },
      );
      expect(killed.outputs).toBeUndefined();
      if (code === 0)
        await until(() => t.at.tip() !== before, "the push reached the base");
      expect(t.at.subjects()).toHaveLength(code === 0 ? 4 : 1);
      rmSync(hook);

      for (const name of ["t-c", "t-a", "t-b"]) {
        const ran = await look(name, env);
        expect(ran.outputs?.result, ran.err).toBe("merged");
        expect(ran.outputs?.checked).toContain(
          "3 changes that landed together",
        );
      }
      expect(t.at.subjects()).toHaveLength(4);
      expect(runs()).toHaveLength(code === 0 ? 1 : 2);
      // The slot of the killed landing is the next one's to take over, with what it left.
      t.at.task("t-d", { "d.txt": "d\n" });
      expect((await look("t-d", env)).outputs?.result).toBe("merged");
      expect(t.at.leftovers()).toEqual([]);
    },
  );
});

/** One look of the landing of a mend task, as this factory's stage `land` runs it. */
function mendLooks(t: Batch, env: NodeJS.ProcessEnv) {
  const file = join(t.dir, "mend.json");
  writeFileSync(file, "{}");
  const ran = spawnSync(process.execPath, [MEND, "land"], {
    cwd: join(t.dir, "t-m"),
    encoding: "utf8",
    env: {
      ...process.env,
      OFS_STAGE_TIMEOUT_SECONDS: "",
      OFS_TASK_ID: "t-m",
      OFS_OUTPUTS_FILE: file,
      LAND_BY: "direct",
      ...env,
    },
  });
  const said = z.looseObject({ result: z.string().optional() });
  return { ...said.parse(JSON.parse(readFileSync(file, "utf8"))), ran };
}
/** The worktree of t-m, whose mending has said that it fixes the base. */
const mender = (t: Batch) => {
  const tree = t.at.task("t-m", { "mend.txt": "m\n" });
  const gitDir = readFileSync(join(tree, ".git"), "utf8")
    .replace("gitdir: ", "")
    .trim();
  writeFileSync(
    join(gitDir, "ofs-mend.json"),
    JSON.stringify({ result: "fix" }),
  );
};

describe("a task that mends the base", BESIDE, () => {
  it("lands alone and before the others, also when it came last", async ({
    t,
  }) => {
    const { checking, busy, look, inLine, abc } = t;
    abc();
    mender(t);
    const { env, runs } = checking();
    inLine(ABC, env);
    const free = busy();
    expect(mendLooks(t, env).ran.status).toBe(75);
    free();

    const a = await look("t-a", env);
    expect(a.code, a.err).toBe(75);
    expect(a.outputs).toEqual({ waiting: `${MEND_FIRST} (task t-m)` });
    const mended = mendLooks(t, env);
    expect(mended.result, mended.ran.stderr).toBe("merged");
    expect(t.at.subjects()).toEqual(["Add mend.txt", "initial"]);
    expect((await look("t-a", env)).outputs?.result).toBe("merged");
    expect(t.at.subjects()).toHaveLength(5);
    expect(runs()).toHaveLength(2);
  });

  it("does not wait for the halves of a batch that failed", async ({ t }) => {
    const { checking, look, inLine, ab } = t;
    ab({ bad: "x\n" });
    mender(t);
    const looks = `spawnSync(process.execPath, ${JSON.stringify([MEND, "land"])}, { cwd: ${JSON.stringify(join(t.dir, "t-m"))}, env: { ...process.env, LAND_BY: "direct", OFS_TASK_ID: "t-m", OFS_OUTPUTS_FILE: ${JSON.stringify(join(t.dir, "m.json"))} } });`;
    const { env, runs } = checking(looks);
    inLine(AB, env);
    const a = await look("t-a", env);
    expect(a.outputs, a.err).toEqual({ waiting: `${MEND_FIRST} (task t-m)` });
    expect(runs()).toHaveLength(1);
  });
});
