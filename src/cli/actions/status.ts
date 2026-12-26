/** The work of `ofs status`; `src/cli/commands/start.ts` declares the command. */
import {
  type MachineStatus,
  readMachineStatus,
} from "../../runtime/machine-status.js";
import { readStopAsked } from "../../runtime/stop-asked.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json } from "../shared.js";

export interface StatusFlags {
  json?: boolean;
}

/** `, version 0.3.0`, or nothing for a runner that wrote none down. */
const versionText = (version: string | undefined) =>
  version === undefined ? "" : `, version ${version}`;

function statusOf(
  { slots, runtimeProcess, handingOver }: MachineStatus,
  env: NodeJS.ProcessEnv,
) {
  const alive = runtimeProcess?.alive === true ? runtimeProcess : undefined;
  return {
    alive: alive !== undefined,
    pid: alive?.pid,
    version: alive?.version,
    startedAt: alive && new Date(alive.startedAt).toISOString(),
    running: slots.filter(({ pid }) => pid === alive?.pid).length,
    stopping: alive && readStopAsked(env),
    handingOver: handingOver.map(({ pid, version, steps }) => ({
      pid,
      version,
      steps,
    })),
  };
}

function statusText(status: ReturnType<typeof statusOf>): string {
  const { alive, pid, version, startedAt, running, stopping } = status;
  const asked =
    stopping === undefined
      ? ""
      : `; it was asked to stop ${stopping === "now" ? "at once" : "after its running steps"}`;
  const runner = alive
    ? `runner online (pid ${pid}${versionText(version)}, since ${startedAt}): ${running} task${running === 1 ? "" : "s"} running${asked}\n`
    : "no runner is running on this OFS_HOME; start one with: ofs start\n";
  const old = status.handingOver.map(
    (one) =>
      `handing over, ${one.steps} step${one.steps === 1 ? "" : "s"} left: the runner before it (pid ${one.pid}${versionText(one.version)}) ends them, starts no other, and exits\n`,
  );
  return [runner, ...old].join("");
}

export function statusAction(context: CliContext, opts: StatusFlags): void {
  const env = context.options.env ?? process.env;
  const status = statusOf(readMachineStatus(env), env);
  if (opts.json === true) json(context.io, status);
  else context.io.stdout(statusText(status));
  context.setExitCode(EXIT.ok);
}
