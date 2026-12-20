/**
 * Helpers for the tests of the queue of heavy commands. The commands these build are run by the
 * runtime through this machine's shell (`/bin/sh`, `cmd.exe`), so they are `node <script>` and
 * nothing else: a check written for `sh` would not run on the Windows job.
 *
 * Nothing here sleeps for a fixed time and then asserts: a command either writes its order to one
 * file (so overlap is visible in the file, whatever the machine's load), or waits for the other
 * command's marker (so the test only passes when the two really ran at the same time).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Store } from "../../src/exec/store.js";
import { sleep } from "../../src/runtime/sleep.js";

/** The script both kinds of command run, written once per test into a folder of its own. */
const SCRIPT = `/**
 * Records that this command ran, and — in \`pair\` mode — waits until the other command has
 * started too, so a test can tell whether the two ran at the same time.
 */
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, name, mode, peer] = process.argv.slice(2);
const order = join(dir, "order.log");
appendFileSync(order, \`start \${name}\\n\`);
writeFileSync(join(dir, \`\${name}.started\`), "");
if (mode === "pair") {
  // A generous bound, not a measurement: it ends below the test's own budget, so a run in which
  // the two never overlap says "timeout <name>" in the order file instead of hanging.
  const until = Date.now() + 60_000;
  const idle = new Int32Array(new SharedArrayBuffer(4));
  while (!existsSync(join(dir, \`\${peer}.started\`))) {
    if (Date.now() > until) {
      appendFileSync(order, \`timeout \${name}\\n\`);
      process.exit(1);
    }
    Atomics.wait(idle, 0, 0, 20);
  }
}
appendFileSync(order, \`end \${name}\\n\`);
`;

/** Commands that record their order, and the file they record it in. */
export interface Rendezvous {
  dir: string;
  /** A command that records its start and its end and returns at once. */
  solo(name: string): string;
  /** A command that records its start and waits for `peer`'s, then records its end. */
  pair(name: string, peer: string): string;
  /** The lines written so far: `start a`, `end a`, … */
  order(): string[];
}

/** Writes the script into `dir` and returns the commands that run it. */
export function rendezvous(dir: string): Rendezvous {
  mkdirSync(dir, { recursive: true });
  const script = join(dir, "record.mjs");
  writeFileSync(script, SCRIPT);
  writeFileSync(join(dir, "order.log"), "");
  const run = (name: string, mode: string, peer: string) =>
    `node "${script}" "${dir}" ${name} ${mode} ${peer}`;
  return {
    dir,
    solo: (name) => run(name, "solo", "none"),
    pair: (name, peer) => run(name, "pair", peer),
    order: () =>
      readFileSync(join(dir, "order.log"), "utf8")
        .split("\n")
        .filter((line) => line !== ""),
  };
}

/**
 * Waits until `ready` holds, looking again every few milliseconds. Not a sleep of a fixed length:
 * a slower machine only waits longer, and the bound is there so a broken test fails instead of
 * hanging for the whole suite.
 */
export async function until(
  ready: () => boolean,
  what: string,
  limitMs = 60_000,
): Promise<void> {
  const end = Date.now() + limitMs;
  while (!ready()) {
    if (Date.now() > end) throw new Error(`${what} did not happen`);
    await sleep(5).done;
  }
}

/** Waits until the task's log holds an event of `type`. */
export function untilEvent(
  store: Store,
  taskId: string,
  type: "slot.waiting" | "slot.taken",
): Promise<void> {
  return until(
    () => store.eventsOf(taskId, [type]).length > 0,
    `${taskId} logged ${type}`,
  );
}
