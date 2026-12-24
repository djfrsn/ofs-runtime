/** Runs one command with a time limit, and ends it with what it started when the time is up. */
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

/** Only the end of an output is read, so only its end is kept. */
const KEPT_CHARACTERS = 1024 * 1024;
/** How long to wait for the output of a command that has ended: a process it left may hold it. */
const GRACE_MS = 1000;

const running = new Set();

/** The processes whose chain of parents leads to `pid`. */
function descendantsOf(pid) {
  const { stdout } = spawnSync("ps", ["-A", "-o", "pid=,ppid="], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const pairs = (stdout ?? "")
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  const found = [pid];
  // The list grows while it is walked: each process adds its children.
  for (const parent of found)
    for (const [child, itsParent] of pairs)
      if (itsParent === parent && !found.includes(child)) found.push(child);
  return found.slice(1);
}

/**
 * Ends a command and what it started. The command stays in the checker's own process group, so
 * that whoever ends that group ends the command too; its children are therefore found by their
 * parents. One whose parent has already ended is not found.
 */
function killTree(child) {
  if (process.platform === "win32") {
    const root = process.env.SystemRoot ?? "C:\\Windows";
    const taskkill = join(root, "System32", "taskkill.exe");
    spawnSync(taskkill, ["/pid", String(child.pid), "/t", "/f"]);
  } else {
    for (const pid of descendantsOf(child.pid)) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // It ended by itself in the meantime.
      }
    }
  }
  child.kill("SIGKILL");
}

/** Ends every command that is running now: the checker itself was told to stop. */
export function killRunning() {
  for (const child of running) killTree(child);
}

function begin({ run, shell }, cwd) {
  const options = {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  };
  if (shell === true) return spawn(run, { ...options, shell: true });
  const [program, ...args] = run;
  return spawn(program, args, options);
}

/**
 * Runs `command` (`{ run, shell }`) in `cwd` for at most `seconds`, or until `signal` is aborted.
 * Resolves, and never rejects, with how it ended: `exited` (with `code`, or null and the name of
 * the signal that ended it), `timeout`, `aborted`, or `not-started` (with `reason`); the seconds
 * it took; and the end of each output.
 */
export function runCommand(command, cwd, seconds, signal) {
  const began = performance.now();
  const took = () => (performance.now() - began) / 1000;
  const output = { stdout: "", stderr: "" };
  const { promise, resolve } = Promise.withResolvers();
  let child;
  try {
    child = begin(command, cwd);
  } catch (error) {
    const reason = error.message;
    resolve({ ended: "not-started", reason, seconds: took(), ...output });
    return promise;
  }

  let end;
  let grace;
  const settle = () => {
    clearTimeout(grace);
    child.stdout?.destroy();
    child.stderr?.destroy();
    resolve({ ...end, ...output });
  };
  /** The first end counts. What the outputs still hold is waited for, but not for long. */
  const endedAs = (fields) => {
    if (end !== undefined) return;
    end = { ...fields, seconds: took() };
    clearTimeout(limit);
    signal?.removeEventListener("abort", abort);
    grace = setTimeout(settle, GRACE_MS);
  };
  const cut = (ended) => {
    endedAs({ ended });
    killTree(child);
  };
  const abort = () => cut("aborted");
  const limit = setTimeout(() => cut("timeout"), seconds * 1000);
  signal?.addEventListener("abort", abort);

  for (const name of ["stdout", "stderr"])
    child[name]?.setEncoding("utf8").on("data", (text) => {
      output[name] = (output[name] + text).slice(-KEPT_CHARACTERS);
    });
  child.on("spawn", () => running.add(child));
  child.on("error", (error) => {
    if (child.pid !== undefined) return;
    endedAs({ ended: "not-started", reason: error.message });
    settle();
  });
  child.on("exit", (code, endedBy) => {
    running.delete(child);
    endedAs({ ended: "exited", code, endedBy });
  });
  child.on("close", () => {
    if (end !== undefined) settle();
  });
  return promise;
}

/** The last line of a text that is not blank, trimmed; empty when there is none. */
export function lastLine(text) {
  return text.trimEnd().split(/\r?\n/).at(-1).trim();
}

/** Why a command that did not exit 0 failed, as the end of a sentence; undefined when it did. */
export function failureOf(result, seconds) {
  if (result.ended === "timeout")
    return `ran past its limit of ${seconds} seconds and was stopped`;
  if (result.ended === "not-started")
    return `could not be started (${result.reason})`;
  if (result.ended !== "exited" || result.code === 0) return undefined;
  const how =
    result.code === null
      ? `was ended by ${result.endedBy}`
      : `exited with code ${result.code}`;
  const said = lastLine(result.stderr) || lastLine(result.stdout);
  // Printed in one line of a terminal: no control characters, and not a whole log.
  const quote = said.replace(/\p{Cc}/gu, " ").slice(0, 300);
  return quote === "" ? how : `${how} (it said: ${quote})`;
}
