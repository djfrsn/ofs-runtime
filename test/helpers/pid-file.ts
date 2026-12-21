/**
 * A script a test has the runtime run as a command, which says that it runs by writing its
 * process id to a file and then never ends; and the wait for that file. The file is looked for at
 * a short interval: nothing else tells a test that a command the runtime started is running.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Writes the script into `dir` and returns the command that runs it and the file it writes.
 * `onlyIf`, a JavaScript expression, makes it hang only when that holds and end at once otherwise.
 */
export function hangingScript(dir: string, onlyIf = "true") {
  const pidFile = join(dir, "pid");
  const script = join(dir, "hang.mjs");
  writeFileSync(
    script,
    [
      'import { readFileSync, writeFileSync } from "node:fs";',
      `if (${onlyIf}) {`,
      `  writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));`,
      "  setInterval(() => undefined, 1000);",
      "}",
    ].join("\n"),
  );
  return { command: `"${process.execPath}" "${script}"`, pidFile };
}

/** Resolves with the process id the script wrote, once the file holds it. */
export function pidWritten(pidFile: string): Promise<number> {
  return new Promise((resolve) => {
    const look = setInterval(() => {
      let text = "";
      try {
        text = readFileSync(pidFile, "utf8");
      } catch {
        return; // not written yet
      }
      if (text === "") return;
      clearInterval(look);
      resolve(Number(text));
    }, 5);
  });
}

/**
 * Whether the process is gone within `withinMs`. A process that was killed is gone a moment
 * after the call that killed it returns: one whose parent died first is taken over and reaped by
 * the system, and until then its id still answers. So "it was killed" is asked with a deadline,
 * not at the instant the runtime's call returns.
 */
export async function gone(pid: number, withinMs = 5000): Promise<boolean> {
  const deadline = Date.now() + withinMs;
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
