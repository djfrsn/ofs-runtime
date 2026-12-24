/** The work of `ofs pool`; `src/cli/commands/pool.ts` declares the command. */
import {
  readWorkPool,
  type PoolCommand,
  type PoolKey,
  type PoolStatus,
} from "../../runtime/work-status.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json } from "../shared.js";

export interface PoolFlags {
  history?: boolean;
  json?: boolean;
}

const seconds = (ms: number): string =>
  ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`;

/** Why a command was let through before one that waits, on a line of its own. */
function wentBeforeLine(c: PoolCommand): string {
  if (c.wentBefore === undefined) return "";
  const { label, taskId, longestMs, startsInMs } = c.wentBefore;
  const whose = taskId === undefined ? "" : ` of ${taskId}`;
  return `      went before ${label}${whose}: its earlier runs took at most ${seconds(longestMs)}, and that one was expected to wait another ${seconds(startsInMs)}\n`;
}

function commandLine(c: PoolCommand, verb: string): string {
  const whose = c.taskId === undefined ? "" : `  ${c.taskId}`;
  const units = String(c.units).padStart(4);
  const turn = c.turnAfter === undefined ? "" : `  turn after ${c.turnAfter}`;
  return `${units}  ${c.label}${whose}  ${verb} ${seconds(c.forMs)}  pid ${c.pid}${turn}\n${wentBeforeLine(c)}`;
}

function keyLine(k: PoolKey): string {
  const cpu = k.cpuMs === undefined ? "not measured" : seconds(k.cpuMs);
  const width =
    k.width === undefined ? "not learned yet" : `charged ${k.width}`;
  const exit =
    k.lastExitCode === undefined ? "" : `, last exit ${k.lastExitCode}`;
  return `  ${k.key}\n    ${k.runs} run${k.runs === 1 ? "" : "s"}, wall ${seconds(k.wallMs)}, processor ${cpu}, ${width}, waited ${seconds(k.waitedMs)}${exit}\n`;
}

function weightsText(status: PoolStatus): string {
  if (!status.cpuMeasured)
    return "as declared (processor time is not measured on Windows)";
  return status.settings.weights === "learn"
    ? "learned from what commands measure"
    : "as declared";
}

function formatPool(status: PoolStatus): string {
  const lines = [
    `work pool: ${status.inUse} of ${status.size} units in use\n`,
    `  ${status.reason}; weights: ${weightsText(status)}\n`,
  ];
  if (status.holders.length > 0) lines.push("holding:\n");
  for (const holder of status.holders) lines.push(commandLine(holder, "for"));
  if (status.waiters.length > 0) lines.push("waiting:\n");
  for (const waiter of status.waiters) lines.push(commandLine(waiter, "since"));
  if (status.history !== undefined) {
    lines.push(
      status.history.length === 0
        ? "measured: nothing yet\n"
        : "measured (medians of the kept runs):\n",
    );
    for (const key of status.history) lines.push(keyLine(key));
  }
  return lines.join("");
}

export function poolAction(context: CliContext, opts: PoolFlags): void {
  const status = readWorkPool(context.options.env ?? process.env, {
    history: opts.history === true,
  });
  if (opts.json === true) json(context.io, status);
  else context.io.stdout(formatPool(status));
  context.setExitCode(EXIT.ok);
}
