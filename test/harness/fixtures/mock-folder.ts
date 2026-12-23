/**
 * What the mock agent does to the folder it is started in, for the tests of what the runtime does
 * with that folder afterwards (`MOCK_CHILD`, `MOCK_FOLDER`).
 */
import { spawn } from "node:child_process";
import { chmodSync } from "node:fs";
import path from "node:path";

/**
 * `1`: a long-lived child in the agent's process group, like the Claude adapter's agent CLI, which
 * outlives the agent unless it is signalled. `apart:<ms>`: a child outside that group, which no
 * signal to the group reaches and which ends by itself after `<ms>`; until then it stands in the
 * folder the agent was started in, which on Windows keeps that folder from being removed.
 */
export function startChild(how: string | undefined): void {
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
