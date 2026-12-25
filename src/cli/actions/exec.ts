/**
 * The work of `ofs exec`: one command run under the machine's work pool
 * (docs/design/work-pool.md). It waits for its units, runs the command with this terminal's
 * input and output, hands its exit code on and leaves the pool, also when it is cancelled.
 *
 * This module reads no machine config: every test command of every agent pays for its start.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { constants } from "node:os";
import { join, resolve, sep } from "node:path";
import { readTimes, watchedArgv, watchedShell } from "../../exec/commands.js";
import { factoryOfTask, ofsHome } from "../../exec/home.js";
import {
  readWeight,
  entersPool,
  UNITS_ENV,
  type WorkAsk,
  type WorkCost,
  type WorkHeld,
  type WorkHolder,
} from "../../exec/work.js";
import { AGENT_SESSION_MARKER } from "../../harness/env.js";
import { execKey } from "../../runtime/work-history.js";
import { WorkPool } from "../../runtime/work-pool.js";
import { holderText } from "../../runtime/work-text.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";

export interface ExecFlags {
  weight?: string;
  name?: string;
}

/** The signals handed on to the command, and what a shell reports for a command they ended. */
type Signal = "SIGINT" | "SIGTERM" | "SIGHUP";
const SIGNALS: readonly Signal[] = ["SIGINT", "SIGTERM", "SIGHUP"];

const LABEL_MAX = 60;

/** A folder with its links followed; as it is written when it does not exist. */
function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * The folders of a factory's state that hold one folder for each task: its workspace, and the
 * checkouts its proof commands run in (`src/proof/collect.ts`).
 */
const TASK_FOLDERS: readonly (string | undefined)[] = ["workspaces", "proof"];

/** The factory and task whose workspace or proof checkout `cwd` is in, when it is in one. */
export function taskOfFolder(
  cwd: string,
  home: string,
): { factoryId: string; taskId: string } | undefined {
  const root = join(real(home), "factories") + sep;
  const here = real(cwd);
  if (!here.startsWith(root)) return undefined;
  const [factoryId, folder, taskId] = here.slice(root.length).split(sep);
  return factoryId !== undefined &&
    TASK_FOLDERS.includes(folder) &&
    taskId !== undefined &&
    taskId !== ""
    ? { factoryId, taskId }
    : undefined;
}

/**
 * The task a command runs for: the one the runtime names to the commands it runs
 * (`OFS_TASK_ID`), wherever they run, else the one whose folder it is in (`taskOfFolder`). An id
 * this home has no workspace for is not used: it is a task of another home. In an agent's session
 * only the folder counts: an id the agent set itself would put its command in the turn of another
 * task, also of one that goes first (741). A proof command, which runs marked as such
 * a session, is in its task's proof checkout.
 */
function taskOf(
  env: NodeJS.ProcessEnv,
  cwd: string,
  home: string,
): { factoryId: string; taskId: string } | undefined {
  if ((env[AGENT_SESSION_MARKER] ?? "") !== "") return taskOfFolder(cwd, home);
  const taskId = env["OFS_TASK_ID"] ?? "";
  const factoryId = factoryOfTask(home, taskId);
  return factoryId === undefined
    ? taskOfFolder(cwd, home)
    : { factoryId, taskId };
}

/** `--weight` as given: a whole number from 0, or `all`. Undefined: not one. */
function weightFlag(text: string | undefined): WorkAsk["weight"] | undefined {
  if (text === undefined) return 1;
  return readWeight(/^\d+$/.test(text) ? Number(text) : text);
}

function askOf(
  words: readonly string[],
  opts: ExecFlags,
  weight: WorkAsk["weight"],
  where: { cwd: string; home: string; env: NodeJS.ProcessEnv },
): WorkAsk {
  const line = words.join(" ");
  const task = taskOf(where.env, where.cwd, where.home);
  const key = execKey(words, (word) => existsSync(resolve(where.cwd, word)));
  const ask: WorkAsk = {
    kind: "exec",
    label:
      opts.name ??
      (line.length > LABEL_MAX ? `${line.slice(0, LABEL_MAX - 1)}…` : line),
    key: `exec ${task?.factoryId ?? "-"} ${key}`,
    weight,
  };
  if (task !== undefined) {
    ask.factoryId = task.factoryId;
    ask.taskId = task.taskId;
  }
  return ask;
}

/** One argument as `cmd.exe` reads it back whole. */
const quoted = (word: string): string =>
  /^[\w./:=@\\-]+$/.test(word) ? word : `"${word.replaceAll('"', '""')}"`;

/**
 * Starts the command: its own process group on POSIX, with the pipe its times come back on and
 * the pipe whose closing tells the group that this process is gone (`commands.ts`), so no
 * command outlives its `ofs exec`.
 */
function start(
  words: readonly string[],
  env: NodeJS.ProcessEnv,
  cwd: string,
): ChildProcess {
  const [program = "", ...rest] = words;
  // One word with a blank in it is a shell line; several words are a program and its arguments.
  const line = rest.length === 0 && /\s/.test(program);
  const watched = line ? watchedShell(program) : watchedArgv(program, rest);
  if (watched !== undefined)
    return spawn(watched.file, watched.args, {
      cwd,
      env,
      detached: true,
      stdio: ["inherit", "inherit", "inherit", "pipe", "pipe"],
    });
  return spawn(line ? program : words.map(quoted).join(" "), {
    cwd,
    env,
    shell: true,
    stdio: "inherit",
  });
}

/** Sends `signal` to the command and everything it started. */
function pass(child: ChildProcess, signal: Signal): void {
  try {
    if (process.platform !== "win32" && child.pid !== undefined)
      process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    // already gone
  }
}

/**
 * Starts the command and runs it to its end with the signals handed on; resolves with what a
 * shell would report. The signals are listened for before the command starts: one that comes
 * right after would otherwise end this process, and nobody would report the command's end.
 */
function runToEnd(
  begin: () => ChildProcess,
): Promise<{ code: number; cost: Omit<WorkCost, "wallMs"> }> {
  let child: ChildProcess | undefined;
  const handlers = SIGNALS.map((signal) => {
    const handler = (): void => {
      if (child !== undefined) pass(child, signal);
    };
    process.on(signal, handler);
    return { signal, handler };
  });
  const started = begin();
  child = started;
  const times = readTimes(started.stdio[3]);
  return new Promise((done) => {
    const end = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      for (const { signal: name, handler } of handlers)
        process.off(name, handler);
      const cost: Omit<WorkCost, "wallMs"> = { exitCode };
      const cpuMs = times();
      if (cpuMs !== undefined) cost.cpuMs = cpuMs;
      const code =
        exitCode ?? 128 + (signal === null ? 0 : constants.signals[signal]);
      done({ code, cost });
    };
    started.on("error", (error) => {
      process.stderr.write(`ofs exec: ${error.message}\n`);
      end(127, null);
    });
    started.on("close", end);
  });
}

const seconds = (ms: number): string =>
  ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`;

/** The units, or the signal that gave the place up while it waited. */
type Entered = { held: WorkHeld } | { cancelledBy: Signal };

/** Waits for the units; a signal meanwhile gives the place up. */
async function enter(
  pool: WorkPool,
  ask: WorkAsk,
  say: (line: string) => void,
): Promise<Entered> {
  const cancel = new AbortController();
  let cancelledBy: Signal | undefined;
  const handlers = SIGNALS.map((signal) => {
    const handler = (): void => {
      cancelledBy = signal;
      cancel.abort();
    };
    process.on(signal, handler);
    return { signal, handler };
  });
  try {
    const held = await pool.enter(ask, {
      signal: cancel.signal,
      onWait: (behind: WorkHolder[], size, used) =>
        say(
          `ofs exec: waiting for the machine's work pool (${used} of ${size} units in use: ${behind.map(holderText).join("; ")})`,
        ),
    });
    if (held.behind.length > 0)
      say(`ofs exec: waited ${seconds(held.waitedMs)}, running now`);
    return { held };
  } catch (error) {
    if (cancelledBy !== undefined) return { cancelledBy };
    throw error;
  } finally {
    for (const { signal, handler } of handlers) process.off(signal, handler);
  }
}

export async function execAction(
  context: CliContext,
  opts: ExecFlags,
  run: { words: string[]; env: NodeJS.ProcessEnv },
): Promise<void> {
  const { io } = context;
  const cwd = context.options.cwd ?? process.cwd();
  const weight = weightFlag(opts.weight);
  if (weight === undefined) {
    io.stderr("ofs exec: --weight is a whole number, or all\n");
    context.setExitCode(EXIT.usage);
    return;
  }
  // Under a command that holds units already (a check that calls `ofs exec`), and with weight
  // 0, the command runs at once: it would otherwise wait for its own parent (1196).
  if (!entersPool(weight) || (run.env[UNITS_ENV] ?? "") !== "") {
    const ended = await runToEnd(() => start(run.words, run.env, cwd));
    context.setExitCode(ended.code);
    return;
  }
  const home = ofsHome(context.options.env ?? process.env);
  const pool = WorkPool.open(context.options.env ?? process.env);
  try {
    const entered = await enter(
      pool,
      askOf(run.words, opts, weight, { cwd, home, env: run.env }),
      (line) => io.stderr(`${line}\n`),
    );
    if ("cancelledBy" in entered) {
      context.setExitCode(128 + constants.signals[entered.cancelledBy]);
      return;
    }
    const { held } = entered;
    const startedAt = Date.now();
    let cost: WorkCost | undefined;
    try {
      const env = { ...run.env, [UNITS_ENV]: String(held.units) };
      const ended = await runToEnd(() => start(run.words, env, cwd));
      cost = { ...ended.cost, wallMs: Date.now() - startedAt };
      context.setExitCode(ended.code);
    } finally {
      held.done(cost);
    }
  } finally {
    pool.close();
  }
}
