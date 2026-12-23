/**
 * What `ofs doctor` says about the control room a running `ofs start --serve` supervises. The
 * doctor loads this only when a runner's file says it serves one, so the check's modules load
 * for nobody else (`test/cli/startup.test.ts`).
 */
import { readControlRoomState } from "../../runtime/control-room-state.js";

interface Check {
  status: "ok" | "warn" | "fail";
  check: string;
  detail: string;
}

/** One line when a living runner supervises a server: where it is, and how often it was started again. */
function controlRoomChecks(env: NodeJS.ProcessEnv): Check[] {
  const room = readControlRoomState(env);
  if (room === undefined) return [];
  const last =
    room.lastReason === undefined
      ? ""
      : `; last stopped ${room.lastStoppedAt ?? ""}: ${room.lastReason}`;
  const count = `started again ${room.restarts} time${room.restarts === 1 ? "" : "s"}`;
  return [
    room.state === "serving"
      ? {
          status: "ok",
          check: "control room",
          detail: `served at ${room.url} by process ${room.pid ?? "?"} under the runner (pid ${room.runnerPid}); ${count}${last}`,
        }
      : {
          status: "warn",
          check: "control room",
          detail: `not serving at ${room.url}: the runner (pid ${room.runnerPid}) is starting it again and its tasks go on; ${count}${last}`,
        },
  ];
}

/** Adds that line to the doctor's checks. */
export function addTo(checks: Check[], env: NodeJS.ProcessEnv): void {
  checks.push(...controlRoomChecks(env));
}
