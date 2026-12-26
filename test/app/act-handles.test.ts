/**
 * What an act leaves open. The control room's server holds the stores it has read open, read-only,
 * until it closes; an act opens the runtime for writing and closes it again, so it adds no open
 * file. On Windows a home cannot be removed while a file in it is open, which is how a leak, or a
 * server closed after its home was removed, shows there; here the open files are counted.
 *
 * This file makes its homes with a `useTemp` registered after the one of `act-helpers.ts`, the
 * order in which a removal used to come before the server's close.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readlinkSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  START_PATH,
  TASK_ACT_PATH,
  TASK_RIGHTS_PATH,
} from "../../src/app/act.js";
import { closeHolders } from "../runtime/helpers.js";
import { AGENT, declare, room } from "./act-helpers.js";
import { scratchTask } from "./act-task-helpers.js";

/** The files this process has open under `dir`, sorted; a name may be there more than once. */
function openUnder(dir: string): string[] {
  const names =
    process.platform === "linux"
      ? readdirSync("/proc/self/fd").flatMap((fd) => {
          try {
            return [readlinkSync(`/proc/self/fd/${fd}`)];
          } catch {
            return [];
          }
        })
      : execFileSync("lsof", ["-p", String(process.pid), "-Fn"], {
          encoding: "utf8",
        })
          .split("\n")
          .filter((line) => line.startsWith("n"))
          .map((line) => line.slice(1));
  return names.filter((name) => name.startsWith(dir)).toSorted();
}

/** The same without the file each server records its own memory in, a moment after it started. */
const storesUnder = (dir: string): string[] =>
  openUnder(dir).filter((name) => !name.includes("telemetry.db"));

// Windows has no list of a process's open files to read here; its removal of the home is the check.
describe.skipIf(process.platform === "win32")("what an act leaves open", () => {
  it("acts do not add up to more open files than the reading server holds, and a closed server holds none", async () => {
    const s = await scratchTask("handles", "gate");
    const older = await scratchTask("handles-older", "older");
    declare(older.home, {
      "foreman-bot": { accept: [{ factory: older.factory }] },
    });
    const r = await room(s.home);
    const agent = await room(older.home, AGENT);
    // The reads that open each home's store in its server.
    expect((await r.get(`${TASK_RIGHTS_PATH}/${s.taskId}`)).status).toBe(200);
    expect((await r.get(`/api/task/${s.taskId}`)).status).toBe(200);
    expect(
      (await agent.get(`${TASK_RIGHTS_PATH}/${older.taskId}`)).status,
    ).toBe(200);
    const reading = [storesUnder(s.home), storesUnder(older.home)];
    expect(reading[0]?.length).toBeGreaterThan(0);

    // The first act of each server. After it SQLite may keep one more descriptor of the store:
    // POSIX drops a process's locks on a file when any descriptor of it closes, so the writer's
    // is kept until the reader's locks are gone. It is one, however many acts follow.
    const first = await r.act(`${TASK_ACT_PATH}/retry`, { task: s.taskId });
    expect(first.status).toBe(409);
    const early = await agent.act(`${TASK_ACT_PATH}/cancel`, {
      task: older.taskId,
    });
    expect(early.status).toBe(403);
    const refusedAccept = await r.act(`${TASK_ACT_PATH}/accept`, {
      task: s.taskId,
    });
    expect(refusedAccept.status).toBe(409);
    const before = [storesUnder(s.home), storesUnder(older.home)];
    expect(before[0]?.length).toBeLessThanOrEqual(
      (reading[0]?.length ?? 0) + 1,
    );

    const started = await r.act(START_PATH, {
      factory: (await r.get("/api/overview")).body.match(/"id":"([^"]+)"/)?.[1],
      request: "another change",
    });
    expect(started.status, started.body).toBe(200);
    const refused = await r.act(START_PATH, {
      factory: "nosuch",
      request: "x",
    });
    expect(refused.status).toBe(404);
    const cancelled = await r.act(`${TASK_ACT_PATH}/cancel`, {
      task: s.taskId,
    });
    expect(cancelled.status, cancelled.body).toBe(200);
    const again = await r.act(`${TASK_ACT_PATH}/cancel`, { task: s.taskId });
    expect(again.status).toBe(409);
    const accepted = await agent.act(`${TASK_ACT_PATH}/accept`, {
      task: older.taskId,
    });
    expect(accepted.status, accepted.body).toBe(200);
    // Five acts later each server holds what it held after its first, and no more.
    await r.get(`/api/task/${s.taskId}`);
    const after = [storesUnder(s.home), storesUnder(older.home)];
    expect(after[0]).toEqual(before[0]);
    expect(after[1]?.length).toBeLessThanOrEqual((reading[1]?.length ?? 0) + 1);

    await closeHolders();
    expect([openUnder(s.home), openUnder(older.home)]).toEqual([[], []]);
  });
});
