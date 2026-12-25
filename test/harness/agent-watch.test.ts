/**
 * What the watch of an agent does when the agent exits while its starter lives
 * (D-fast-processes-1): it reads the process table only when the agent left something. The `ps` on
 * the agent's `PATH` writes down that it was asked, and is the real one.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startAgent } from "../../src/harness/agent-watch.js";
import { alive, tempDir } from "./helpers.js";

const folder = tempDir("agent-watch");
afterAll(() => folder.cleanup());

/** Runs `script` as an agent until its watch has ended; whether the watch asked `ps`. */
async function watched(name: string, script: string): Promise<boolean> {
  const bin = join(folder.dir, name);
  mkdirSync(bin);
  const asked = join(bin, "asked");
  const ps = join(bin, "ps");
  writeFileSync(
    ps,
    `#!/bin/sh\n: > '${asked}'\nPATH=/usr/bin:/bin exec ps "$@"\n`,
  );
  chmodSync(ps, 0o755);
  const { cleared } = startAgent({
    command: process.execPath,
    args: ["-e", script],
    env: { PATH: bin },
    cwd: bin,
  });
  await cleared;
  return existsSync(asked);
}

describe.skipIf(process.platform === "win32")(
  "the watch of an agent that exits while its starter lives",
  () => {
    it("does not read the process table when the agent left nothing", async () => {
      expect(await watched("nothing", "process.exit(0)")).toBe(false);
    });

    it("reads it, and ends what is left, when the agent left a process", async () => {
      const left = join(folder.dir, "left");
      const asked = await watched(
        "something",
        `const child = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], { stdio: "ignore" });
require("node:fs").writeFileSync(${JSON.stringify(left)}, String(child.pid));
process.exit(0);`,
      );
      expect(asked).toBe(true);
      expect(alive(Number(readFileSync(left, "utf8")))).toBe(false);
    });
  },
);
