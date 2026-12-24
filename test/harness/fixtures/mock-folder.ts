/**
 * What the mock agent does to the folder it is started in, for the tests of what the runtime does
 * with that folder afterwards (`MOCK_CHILD`, `MOCK_FOLDER`).
 */
import { spawn } from "node:child_process";
import { appendFileSync, chmodSync } from "node:fs";
import path from "node:path";

/**
 * `1`: a long-lived child in the agent's process group, like the Claude adapter's agent CLI, which
 * outlives the agent unless it is signalled. `apart:<ms>`: a child outside that group, which no
 * signal to the group reaches and which ends by itself after `<ms>`; until then it stands in the
 * folder the agent was started in, which on Windows keeps that folder from being removed.
 * `tree:<file>`: a child in the group, and one in a session of its own, as the shell a real agent
 * runs a command in, which has a child and does not end when it is asked to. The agent and each
 * of the three write their process id as a line of `<file>`.
 */
export function startChild(how: string | undefined): void {
  const file = /^tree:(.+)$/.exec(how ?? "")?.[1];
  if (file !== undefined) {
    const live = `require("node:fs").appendFileSync(${JSON.stringify(file)}, process.pid + "\\n"); setInterval(() => undefined, 1000);`;
    const shell = `process.on("SIGTERM", () => undefined); require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(live)}], { stdio: "ignore" }); ${live}`;
    appendFileSync(file, `${process.pid}\n`);
    spawn(process.execPath, ["-e", live], { stdio: "ignore" }).unref();
    spawn(process.execPath, ["-e", shell], {
      stdio: "ignore",
      detached: true,
    }).unref();
  }
  if (how === "1")
    spawn(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], {
      stdio: "ignore",
    }).unref();
  const apart = /^apart:(\d+)$/.exec(how ?? "")?.[1];
  if (apart !== undefined)
    spawn(process.execPath, ["-e", `setTimeout(() => undefined, ${apart})`], {
      stdio: "ignore",
      detached: true,
    }).unref();
}

/**
 * `kept`: nobody can remove the folder the agent was started in, because nothing may be taken out
 * of the folder above it any more. The test gives that folder back its mode. Not on Windows.
 */
export function keepFolder(how: string | undefined): void {
  if (how === "kept") chmodSync(path.dirname(process.cwd()), 0o555);
}
