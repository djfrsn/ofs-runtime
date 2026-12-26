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
  const silent = runtimeProcess?.silent === true ? runtimeProcess : undefined;
  const outlived = alive?.outlived;
  return {
    alive: alive !== undefined,
    pid: alive?.pid,
    version: alive?.version,
    startedAt: alive && new Date(alive.startedAt).toISOString(),
    running: slots.filter(({ pid }) => pid === alive?.pid).length,
    stopping: alive && readStopAsked(env),
    silent: silent && {
      pid: silent.pid,
      since: new Date(silent.heartbeatAt).toISOString(),
    },
    tookBack: outlived && {
      pid: outlived.pid,
      version: outlived.version,
      at: new Date(outlived.at).toISOString(),
    },
    handingOver: handingOver.map((old) => ({
      pid: old.pid,
      version: old.version,
      steps: old.steps,
      silent: old.silent ? true : undefined,
    })),
  };
}

function statusText(status: ReturnType<typeof statusOf>): string {
  const { alive, pid, version, startedAt, running, stopping } = status;
  const asked =
    stopping === undefined
      ? ""
      : `; it was asked to stop ${stopping === "now" ? "at once" : "after its running steps"}`;
  const { silent, tookBack } = status;
  const none =
    silent === undefined
      ? "no runner is running on this OFS_HOME; start one with: ofs start\n"
      : `the runner (pid ${silent.pid}) has not reported since ${silent.since}, but its process is there: the machine slept, or it hangs; no other starts beside it\n`;
  const runner = alive
    ? `runner online (pid ${pid}${versionText(version)}, since ${startedAt}): ${running} task${running === 1 ? "" : "s"} running${asked}\n`
    : none;
  const back =
    tookBack === undefined
      ? ""
      : `it starts steps again since ${tookBack.at}: the runner that took over from it (pid ${tookBack.pid}${versionText(tookBack.version)}) died\n`;
  const old = status.handingOver.map(
    (one) =>
      `handing over, ${one.steps} step${one.steps === 1 ? "" : "s"} left: the runner before it (pid ${one.pid}${versionText(one.version)}) ends them, starts no other, and exits${one.silent === true ? "; it has not reported for a while" : ""}\n`,
  );
  return [runner, back, ...old].join("");
}

export function statusAction(context: CliContext, opts: StatusFlags): void {
  const env = context.options.env ?? process.env;
  const status = statusOf(readMachineStatus(env), env);
  if (opts.json === true) json(context.io, status);
  else context.io.stdout(statusText(status));
  context.setExitCode(EXIT.ok);
}
