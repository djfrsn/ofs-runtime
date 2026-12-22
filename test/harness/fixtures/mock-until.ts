/**
 * `@until <file>` of the scripted agent in `mock-agent.ts`: the turn is held by a test in another
 * process. The agent writes `<file>.asked` when the turn reaches it, and goes on once `<file>`
 * exists. The file is looked for at a short interval: two processes share nothing else.
 */
import { existsSync, writeFileSync } from "node:fs";

/** Resolves once `file` exists. */
export function fileWritten(file: string): Promise<void> {
  return new Promise((resolve) => {
    const look = setInterval(() => {
      if (!existsSync(file)) return;
      clearInterval(look);
      resolve();
    }, 5);
  });
}

/** Holds the turn at each `@until` line of its prompt. */
export async function heldUntil(lines: readonly string[]): Promise<void> {
  for (const line of lines) {
    if (!line.startsWith("@until ")) continue;
    const file = line.slice("@until ".length);
    writeFileSync(`${file}.asked`, "");
    await fileWritten(file);
  }
}
