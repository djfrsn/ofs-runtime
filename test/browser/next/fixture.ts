/**
 * What a browser test does to the fixture home beside the page: finds a task by its role, appends
 * an event to a task's log, and holds the runtime's lock for the length of a step.
 */
import { rootRunId } from "../../../src/exec/ids.js";
import { Store } from "../../../src/exec/store.js";
import { MachineState } from "../../../src/runtime/machine.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import type { Setup } from "../helpers.js";

/** The id of the fixture's task of a role ("waiting", "failed", …). */
export function taskId(s: Setup, name: string): string {
  const id = s.manifest.tasks[name];
  if (id === undefined) throw new Error(`the fixture has no task ${name}`);
  return id;
}

/**
 * Appends a recorded error to a task's log, the way the runtime writes one, so the server's feed
 * sees a new event. Its message is the text a test then looks for on the page.
 */
export function appendError(s: Setup, task: string, message: string): void {
  const entry = s.home.factories().find((f) => f.name === "storefront");
  if (entry === undefined) throw new Error("the fixture has no storefront");
  const writer = Store.open(
    { name: entry.name, root: entry.path },
    { env: s.env },
  );
  try {
    writer.append(
      task,
      [{ type: "error", payload: { during: "a browser test", message } }],
      { runId: rootRunId(task) },
    );
  } finally {
    writer.close();
  }
}

/** Runs a step while a runtime process (`ofs start`) holds the machine's lock. */
export async function whileRuntimeRuns(
  s: Setup,
  step: () => Promise<void>,
): Promise<void> {
  const machine = MachineState.open(s.env, { now: () => FIXTURE_NOW });
  const lock = machine.acquireRuntimeLock();
  try {
    await step();
  } finally {
    lock.held?.release();
    machine.close();
  }
}
