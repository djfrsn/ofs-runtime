/**
 * What the tests of the overview, the tasks, the task page, the inbox, the keyboard, the live
 * feed and the empty home need beside the shared setup: the fixture's ids by role, a strict page
 * that is checked and closed after each test, an event appended to a task's log, a runtime process
 * held for the length of a step, and a server of the new page over a home of a test's own.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "playwright";
import { expect } from "vitest";
import { rootRunId } from "../../../src/exec/ids.js";
import { Store } from "../../../src/exec/store.js";
import { MachineState } from "../../../src/runtime/machine.js";
import type { ReadHome } from "../../../src/runtime/read.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import { startUiServer, type UiServer } from "../../../src/ui/server/server.js";
import { watchedPage, type Setup, type Watched } from "../helpers.js";
import { expectClean, mainText, open } from "./support.js";

/** The new page as built (`helpers.ts` keeps its own copy of this path to itself). */
const APP_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../dist/ui/app",
);

function role(map: Record<string, string>, name: string, what: string) {
  const id = map[name];
  if (id === undefined) throw new Error(`the fixture has no ${what} ${name}`);
  return id;
}

/** The id of the fixture's task of a role ("waiting", "failed", …). */
export function taskId(s: Setup, name: string): string {
  return role(s.manifest.tasks, name, "task");
}

/** The id of the fixture's gate of a role ("waitingShip", …). */
export function gateId(s: Setup, name: string): string {
  return role(s.manifest.gates, name, "gate");
}

/**
 * Runs a test on a strict page and ends it as every test ends: nothing left the origin, nothing
 * was logged as an error, no dialog opened and no policy broke. The page is closed either way.
 */
export async function onPage(
  s: Setup,
  body: (w: Watched) => Promise<void>,
  options: { clipboard?: boolean } = {},
): Promise<void> {
  const w = await watchedPage(s, options);
  try {
    await body(w);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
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

/** A server of the new page over a home of the test's own, on the real clock. */
export async function appServer(home: ReadHome): Promise<UiServer> {
  return startUiServer({ home, port: 0, webRoot: APP_ROOT });
}

/** A server of the new page on the fixture's clock, on a given port (0: a free one). */
export async function fixtureServer(
  home: ReadHome,
  port: number,
): Promise<UiServer> {
  return startUiServer({
    home,
    port,
    webRoot: APP_ROOT,
    now: () => FIXTURE_NOW,
    offsetMinutes: () => 0,
  });
}

/** A strict page against another server than the setup's own (its origin is the allowed one). */
export async function watchedOn(s: Setup, server: UiServer): Promise<Watched> {
  return watchedPage({ ...s, base: `http://127.0.0.1:${server.port}` });
}

/**
 * Opens a task's page and waits until its whole log is read and drawn: the header shows before
 * the timeline does, so text of the header alone does not say the timeline is there.
 */
export async function openTask(
  s: Setup,
  w: Watched,
  id: string,
  ready: string,
): Promise<void> {
  await open(s, w, `#/task/${id}`, ready);
  await expect
    .poll(
      async () => {
        const text = await mainText(w);
        return (
          !text.includes("read from the log once it has loaded") &&
          !/Loaded \d+ of \d+ events?…/.test(text)
        );
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

/** The text of an element, or "" when it has none. */
export async function textOf(locator: Locator): Promise<string> {
  return (await locator.textContent()) ?? "";
}

/** The element that holds the focus, as the accessibility tree names it. */
export function focused(page: Page): Locator {
  return page.locator(":focus");
}
