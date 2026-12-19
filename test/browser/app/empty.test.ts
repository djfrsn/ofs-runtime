/**
 * The new page over a home with nothing in it: each view says how to begin, with the commands.
 * Ported from `ui.test.ts` ("an empty home").
 */
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReadHome } from "../../../src/runtime/read.js";
import type { Setup } from "../helpers.js";
import { expectClean, mainText, setupApp } from "./support.js";
import { appServer, watchedOn } from "./support-tasks.js";

let s: Setup;

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

describe("an empty home", () => {
  it("says how to begin, with the commands", async () => {
    // A home of its own beside the fixture, inside this run's folder, which `close` removes.
    const home = new ReadHome({
      env: { ...process.env, OFS_HOME: join(dirname(s.dir), "empty", "home") },
    });
    const server = await appServer(home);
    const w = await watchedOn(s, server);
    const base = `http://127.0.0.1:${server.port}`;
    try {
      await w.page.goto(`${base}/#/`);
      await w.page
        .getByRole("heading", {
          name: "No factory is registered on this machine",
        })
        .waitFor();
      const text = await mainText(w);
      expect(text).toContain("ofs register");
      expect(text).toContain("ofs run");
      // Each command can be copied.
      expect(
        await w.page
          .getByRole("button", { name: "Copy: ofs register <path-to-factory>" })
          .count(),
      ).toBe(1);
      await w.page.goto(`${base}/#/tasks`);
      await w.page.getByRole("heading", { name: "No task yet" }).waitFor();
      expect(await mainText(w)).toContain("ofs run");
      await w.page.goto(`${base}/#/inbox`);
      await w.page
        .getByText("No gate has ever opened on this machine")
        .waitFor();
      // Nothing has been measured: the view says what to do, with both commands.
      await w.page.goto(`${base}/#/measure`);
      await w.page.getByText("Nothing has been measured yet").waitFor();
      const measure = await mainText(w);
      expect(measure).toContain("ofs score <task>");
      expect(measure).toContain("ofs bench <suite>");
      await expectClean(w);
    } finally {
      await w.context.close();
      await server.close();
      home.close();
    }
  });
});
