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
