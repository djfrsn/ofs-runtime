/**
 * Which processes belong to a scenario, and how they are ended. A process belongs to it when the
 * scenario's temp folder is in its command line. A child of an agent names no folder: it is one
 * when it is in the process group of an agent or command that was marked (`marks.mjs`) and works
 * in that folder. The group alone is not enough: the machine gives an id again, and a process
 * that is not the scenario's must never be ended.
 */
import { spawnSync } from "node:child_process";
import { readlinkSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { groupsMarked } from "./marks.mjs";

/** Every process of the machine: its id, its group and its command line. */
function processes() {
  const { stdout } = spawnSync("ps", ["-A", "-ww", "-o", "pid=,pgid=,args="], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.split("\n").flatMap((line) => {
    const [, pid, group, args] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
    return pid === undefined
      ? []
      : [{ pid: Number(pid), group: Number(group), args }];
  });
}

/** The folder a process works in; empty when it is gone. */
function folderOf(pid) {
  if (process.platform === "linux") {
    try {
      return readlinkSync(`/proc/${pid}/cwd`);
    } catch {
      return "";
    }
  }
  const args = ["-a", "-d", "cwd", "-p", String(pid), "-Fn"];
  return spawnSync("lsof", args, { encoding: "utf8" }).stdout ?? "";
}

/** The processes of the scenario that keeps its files in `dir`, this one left out. */
export function startedUnder(dir) {
  const groups = groupsMarked(dir);
  return processes().filter(
    ({ pid, group, args }) =>
      pid !== process.pid &&
      (args.includes(dir) ||
        (groups.has(group) && folderOf(pid).includes(dir))),
  );
}

/** Waits until no process of the scenario is left, at most `ms`; gives those that are. */
export async function leftAfter(dir, ms) {
  const until = Date.now() + ms;
  for (;;) {
    const left = startedUnder(dir);
    if (left.length === 0 || Date.now() >= until) return left;
    await sleep(250);
  }
}

/** Whether a process is an agent or a command of the scenario itself, not a child of one. */
export const isOwn =
  (dir) =>
  ({ args }) =>
    args.includes(dir);

export async function endAll(found) {
  for (const { pid } of found) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // It ended by itself in the meantime.
    }
  }
  if (found.length > 0) await sleep(200);
}

/** One process as a line of a report. */
export const processText = ({ pid, args }) => `pid ${pid} ${args.slice(0, 90)}`;
