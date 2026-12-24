/**
 * The line `agent watch` of `ofs doctor` (D-agent-children-3), and the watch's program built again
 * when it is gone. On Windows the answer `held` is that of the real watch; elsewhere a script
 * stands in for the compiler and writes one that stands in for the watch.
 */
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkAgentWatch } from "../../src/doctor/agent-watch.js";
import { checkMachine } from "../../src/doctor/checks.js";
import {
  watchOnWindows,
  watchProgram,
} from "../../src/harness/agent-watch-windows.js";
import { present, useTemp } from "./helpers.js";

const WINDOWS = process.platform === "win32";
const temp = useTemp();

/** A machine whose compiler makes a program that answers `held`, and how often it was run. */
function standIn() {
  const env = { LOCALAPPDATA: temp("local"), SystemRoot: temp("system") };
  const compiler = join(
    env.SystemRoot,
    "Microsoft.NET",
    "Framework64",
    "v4.0.30319",
    "csc.exe",
  );
  const log = join(env.SystemRoot, "builds");
  mkdirSync(dirname(compiler), { recursive: true });
  writeFileSync(
    compiler,
    `#!/bin/sh
echo built >> '${log}'
printf '#!/bin/sh\\necho held\\n' > program.exe
/bin/chmod 755 program.exe
`,
    { mode: 0o755 },
  );
  const builds = () => readFileSync(log, "utf8").split("\n").length - 1;
  return { env, builds };
}

describe("the agent watch in ofs doctor", () => {
  const UNWATCHED =
    "nothing watches the agents on this machine, so what they started goes on running when a runner is killed: ";

  it("is held where the watch can be built and started", async () => {
    const env = WINDOWS ? process.env : standIn().env;
    expect(await checkAgentWatch(env)).toEqual({
      status: "ok",
      check: "agent watch",
      detail: "held: what an agent starts ends with its runner",
    });
    expect(existsSync(watchProgram(env))).toBe(true);
  });

  it("is a warning with the reason where the compiler is missing", async () => {
    const empty = temp("system");
    const env = { LOCALAPPDATA: temp("local"), SystemRoot: empty };
    expect(await checkAgentWatch(env)).toEqual({
      status: "warn",
      check: "agent watch",
      detail: `${UNWATCHED}there is no .NET Framework 4 compiler in ${join(empty, "Microsoft.NET")}`,
    });
  });

  it("is a warning with the reason where the watch may not be started", async () => {
    const env = { LOCALAPPDATA: temp("local") };
    const program = watchProgram(env);
    mkdirSync(dirname(program), { recursive: true });
    writeFileSync(program, "not a program");
    const { status, detail } = await checkAgentWatch(env);
    expect(status).toBe("warn");
    expect(detail).toContain(`${UNWATCHED}spawn`);
  });

  it("is listed on Windows only", async () => {
    const machine = { env: process.env, cwd: temp("cwd"), home: temp("home") };
    const { checks } = await checkMachine(machine);
    expect(checks.map(({ check }) => check)).toEqual([
      "home",
      "node",
      "git",
      ...(WINDOWS ? ["agent watch"] : []),
    ]);
  });
});

// The compiler of the test is a shell script; what is tested is the same on every system.
it.skipIf(WINDOWS)(
  "builds the watch again for the next agent when its program is gone, and not while it is there",
  async () => {
    const { env, builds } = standIn();
    const said: string[] = [];
    const agent = async () => {
      const child = spawn(process.execPath, ["-e", "process.stdin.resume()"], {
        stdio: ["pipe", "ignore", "ignore"],
      });
      const { held, cleared } = watchOnWindows(
        child,
        present(child.pid, "the pid"),
        { env, say: (line) => void said.push(line) },
      );
      const answer = await held;
      child.stdin.end();
      await cleared;
      return answer;
    };
    expect([await agent(), await agent(), builds()]).toEqual([true, true, 1]);
    rmSync(watchProgram(env));
    expect([await agent(), builds()]).toEqual([true, 2]);
    expect(said).toEqual([]);
  },
);
