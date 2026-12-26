/**
 * What the turns of the small model share, which writes the title of a task (`title.ts`) and sorts
 * complaints (`sort-complaints.ts`): one short turn beside the tasks' work, in an empty folder.
 */
import { mkdirSync, rmSync } from "node:fs";
import { LimitedDriver } from "../exec/limited-driver.js";
import { HarnessError } from "../harness/errors.js";
import { MemorySessionTable } from "../harness/session-table.js";
import type { AgentDriver, EffectiveWorker } from "../model/types.js";
import type { FactoryRuntime } from "./factory-runtime.js";

/** An error that may be of the model asked for: the account does not have it, or the agent refused it. */
export const mayBeOfTheModel = (error: unknown): boolean =>
  error instanceof HarnessError &&
  (error.code === "config" || error.code === "protocol");

/** The workers whose agents may do work nobody attends: not every one (`attended.ts`). */
export function unattendedWorkers({
  effective,
  roles,
}: Pick<FactoryRuntime, "effective" | "roles">): Record<
  string,
  EffectiveWorker
> {
  const unattended = roles?.().unattended;
  if (unattended === undefined) return effective.workers;
  return Object.fromEntries(
    Object.entries(unattended.workers).filter(([, { harness }]) =>
      unattended.mayRun(harness.type),
    ),
  );
}

/** Runs `work` with a driver of its own in the empty folder `cwd`; both are gone when it ends. */
export async function inEmptyFolder(
  { store }: Pick<FactoryRuntime, "store">,
  createDriver: (sessions: MemorySessionTable) => AgentDriver,
  cwd: string,
  work: (driver: LimitedDriver) => Promise<void>,
): Promise<void> {
  // A process that died may have left it.
  rmSync(cwd, { recursive: true, force: true });
  mkdirSync(cwd, { recursive: true });
  // Its own driver: the sessions are of no use to a task, and the process ends with the work.
  const driver = new LimitedDriver(
    createDriver(new MemorySessionTable()),
    store,
  );
  try {
    await work(driver);
  } finally {
    await driver.close();
    // On Windows a folder stays in use for a moment after its process ended.
    rmSync(cwd, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
}
