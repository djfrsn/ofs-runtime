/**
 * The setup of the tests of `factory/land/direct.mjs` with `LAND_BATCH`: tasks that wait for the
 * landing slot, and a check that notes each of its runs.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect } from "vitest";
import { z } from "zod";
import { SLOT_HELD } from "../../factory/land/direct.mjs";
import { CHECK, type Landing, makeLanding } from "./direct-repos.js";

export const DIRECT = new URL("../../factory/land/direct.mjs", import.meta.url);
export const MEND = fileURLToPath(
  new URL("../../factory/land/mend.mjs", import.meta.url),
);

/** One run of a check: which, on which commit and files, and what the landing told it. */
const Seen = z.object({
  kind: z.string(),
  commit: z.string(),
  tip: z.string(),
  files: z.array(z.string()),
  heads: z.string(),
  moved: z.object({ base: z.array(z.string()), change: z.array(z.string()) }),
});

export const SHORT = {
  LAND_MOVED_CHECK: 'node -e "require(process.env.SHORT_FILE)"',
};
/** The recheck of what failed is the same check once more. */
export const RECHECK = { LAND_RECHECK: CHECK };

/** The three tasks of most tests. */
export const ABC = ["t-a", "t-b", "t-c"];

/** A repository of its own for each test of the file, and what the tests do with it. */
export function useBatch() {
  let dir = "";
  let at: Landing;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ofs-direct-batch-"));
    at = makeLanding(dir);
  });
  afterEach(() => {
    at.cleanUp();
  });

  /**
   * The settings of a landing whose check fails where a file `bad` is. `during` is what happens while
   * the first check runs, as the body of a script; `runs` are the checks so far.
   */
  function checking(during = "") {
    const notes = join(dir, "runs");
    writeFileSync(notes, "");
    const script = (kind: string) =>
      at.checkFile(
        `${kind}.cjs`,
        `const fs = require("node:fs");
        const { execFileSync, spawnSync } = require("node:child_process");
        const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
        const first = fs.readFileSync(${JSON.stringify(notes)}, "utf8") === "";
        const files = git(".", "ls-files").split("\\n");
        fs.appendFileSync(${JSON.stringify(notes)}, JSON.stringify({
          kind: "${kind}", files, commit: git(".", "rev-parse", "HEAD"),
          tip: git(".", "merge-base", "HEAD", "origin/main"), heads: process.env.LAND_MOVED_CHANGE ?? "",
          moved: process.env.LAND_MOVED_FILES ? JSON.parse(fs.readFileSync(process.env.LAND_MOVED_FILES, "utf8")) : { base: [], change: [] },
        }) + "\\n");
        if (first) { ${during} }
        if (files.includes("bad")) { console.log("bad is there"); process.exit(1); }`,
      );
    return {
      env: {
        LAND_BATCH: "4",
        LAND_CHECK: CHECK,
        CHECK_FILE: script("full"),
        SHORT_FILE: script("short"),
      },
      runs: () =>
        readFileSync(notes, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => Seen.parse(JSON.parse(line))),
    };
  }

  /** Another landing has the slot, until the returned function is called. */
  function busy(): () => void {
    mkdirSync(dirname(at.slot), { recursive: true });
    writeFileSync(
      at.slot,
      JSON.stringify({ pid: process.pid, at: Date.now(), task: "t-busy" }),
    );
    return () => {
      rmSync(at.slot);
    };
  }

  /** One look of the landing of the task `name`, whose worktree has that name too. */
  const look = (
    name: string,
    env: NodeJS.ProcessEnv,
  ): ReturnType<Landing["run"]> =>
    at.run(join(dir, name), { OFS_TASK_ID: name, ...env });

  /** The tasks `names` wait in this order for a slot that is then free. */
  async function waitInLine(names: string[], env: NodeJS.ProcessEnv) {
    const free = busy();
    for (const name of names)
      expect((await look(name, env)).outputs?.waiting).toBe(
        `${SLOT_HELD} (task t-busy)`,
      );
    free();
  }

  const abc = (b: Record<string, string> = { "b.txt": "b\n" }) => {
    at.task("t-a", { "a.txt": "a\n" });
    at.task("t-b", b);
    at.task("t-c", { "c.txt": "c\n" });
  };

  return {
    get dir() {
      return dir;
    },
    get at() {
      return at;
    },
    checking,
    busy,
    look,
    waitInLine,
    abc,
  };
}
