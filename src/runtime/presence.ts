/** Whether the process that wrote a row of `runtime.db` is still there. */
import { spawnSync } from "node:child_process";

/**
 * How old a heartbeat may be before its process counts as silent, and how often it beats in that
 * time. Two runners of one home hold to the same: a change raises `BESIDE_FORMAT`
 * (`runtime-tables.ts`).
 */
export const HEARTBEAT = { staleMs: 60_000, beats: 4 };

/** True when a process with this pid exists (EPERM: it exists but belongs to someone else). */
export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

/**
 * `silent`: a process with its id runs, but the row has had no heartbeat for a while. The machine
 * slept, the process hangs, or another program has the id by now (`startedAfter`).
 */
type Presence = "alive" | "silent" | "gone";

/** Says of a row where its process is. */
export type PresenceOf = (pid: number, heartbeatAt: number) => Presence;

export const presenceAt =
  (now: number, staleMs: number): PresenceOf =>
  (pid, heartbeatAt) => {
    if (!pidAlive(pid)) return "gone";
    return heartbeatAt < now - staleMs ? "silent" : "alive";
  };

/** The clocks of the process list count whole seconds. */
const CLOCK_SLACK_MS = 2000;

/** `[[days-]hours:]minutes:seconds`, as `ps` prints how long a process has run, in ms. */
function elapsedMs(text: string): number | undefined {
  const found = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(text.trim());
  if (found === null) return undefined;
  const [days = 0, hours = 0, minutes = 0, seconds = 0] = found
    .slice(1)
    .map((part) => Number(part ?? 0));
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

/**
 * True when the process that has this id now began after `time`: it is not the one that wrote a row
 * by then. False also when the system does not say. It runs a program and waits for it, so it is
 * asked only of a process that is silent.
 */
export function startedAfter(pid: number, time: number): boolean {
  // Its own id, as in a container whose runner always gets the same one: it knows its own age.
  if (pid === process.pid)
    return Date.now() - process.uptime() * 1000 > time + CLOCK_SLACK_MS;
  const [program, args] =
    process.platform === "win32"
      ? [
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            `[int64]((Get-Date) - (Get-Process -Id ${pid}).StartTime).TotalSeconds`,
          ],
        ]
      : ["ps", ["-o", "etime=", "-p", String(pid)]];
  const ran = spawnSync(program, args, {
    encoding: "utf8",
    timeout: 5000,
    windowsHide: true,
  });
  if (ran.status !== 0) return false;
  const text = ran.stdout.trim();
  const runs = /^\d+$/.test(text) ? Number(text) * 1000 : elapsedMs(text);
  return runs !== undefined && Date.now() - runs > time + CLOCK_SLACK_MS;
}
