/**
 * The new page's event feed: an event appended while a task's page is open shows within 2 s
 * without a reload; when the stream stops the header says since when it is not live and that it
 * retries, and it is live again by itself when a server is back. Ported from `ui.test.ts` ("live").
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReadHome } from "../../../src/runtime/read.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import type { UiServer } from "../../../src/ui/server/server.js";
import type { Setup } from "../helpers.js";
import { expectClean, open, setupApp } from "./support.js";
import {
  appendError,
  fixtureServer,
  onPage,
  taskId,
  watchedOn,
} from "./support-tasks.js";

let s: Setup;

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

const LIVE = "event feed: live";

describe("live", () => {
  it("an event appended while the page is open appears within 2 s, without a reload", async () => {
    await onPage(s, async (w) => {
      const id = taskId(s, "queued");
      await open(s, w, `#/task/${id}`, "Task created");
      await w.page.getByText(LIVE, { exact: true }).waitFor();
      await w.page.evaluate("window.__marker = 1");
      const start = Date.now();
      appendError(s, id, "appended while the page was open");
      await w.page
        .getByText("appended while the page was open")
        .first()
        .waitFor({ timeout: 5000 });
      const ms = Date.now() - start;
      console.log(`live append shown after ${ms} ms`);
      expect(ms).toBeLessThan(2000);
      // The same document: the page was not reloaded.
      expect(await w.page.evaluate<number>("window.__marker")).toBe(1);
    });
  });

  it('says "not live since" when the stream stops, and retries', async () => {
    const home = new ReadHome({ env: s.env, now: () => FIXTURE_NOW });
    const server = await fixtureServer(home, 0);
    let again: UiServer | undefined;
    const w = await watchedOn(s, server);
    try {
      await w.page.goto(`http://127.0.0.1:${server.port}/#/`);
      const badge = w.page.getByRole("banner").getByRole("status");
      await w.page.getByText(LIVE, { exact: true }).waitFor();
      // Clean while the server is up; once it is gone, the browser logs each refused retry.
      await expectClean(w);
      await server.close();
      await expect
        .poll(async () => (await badge.textContent()) ?? "", {
          timeout: 10_000,
        })
        .toMatch(/^event feed: not live since \d\d:\d\d:\d\d · retrying$/);
      // A server back on the same port: the page reconnects by itself.
      again = await fixtureServer(home, server.port);
      await w.page
        .getByText(LIVE, { exact: true })
        .waitFor({ timeout: 10_000 });
      expect(w.outside, "requests to another origin").toEqual([]);
      expect(w.dialogs, "dialogs").toEqual([]);
      expect(await w.csp(), "CSP violations").toEqual([]);
      // The only errors are the refused connections of the retries.
      expect(
        w.consoleErrors.filter(
          (e) => !/ERR_CONNECTION_REFUSED|Failed to load resource/.test(e),
        ),
      ).toEqual([]);
    } finally {
      await w.context.close();
      await again?.close();
      home.close();
    }
  });
});
