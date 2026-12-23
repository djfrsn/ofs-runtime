/**
 * Starting, draining and stopping the runner by clicks, in a real browser on the real server over
 * a scratch home with one queued task whose turn the mock agent holds: a runner the page starts is
 * a real process that takes the task up, and the page says what the server says of it. Then the
 * runner that serves the page itself, which takes the page with it: the page says so before.
 * Nothing waits for a time; each step waits for words on the page, a file the agent writes, or a
 * process to exit.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RUNNER_ACT_PATH } from "../../../src/app/act.js";
import { AGENT, PERSON, room } from "../../app/act-helpers.js";
import {
  endBeforeRemoval,
  exited,
  heldTask,
  runnerOn,
  runnerSays,
  Terminal,
} from "../../app/act-runner-helpers.js";
import { fileWritten } from "../../harness/fixtures/mock-until.js";
import { alive } from "../../harness/helpers.js";
import { http } from "../../ui/helpers.js";
import { SHOTS } from "../helpers.js";

/** The package as built (`npm run test:browser` builds first): its page and its command. */
const DIST = join(import.meta.dirname, "../../../dist");
const PAGE = join(DIST, "app/page");
const CLI = join(DIST, "cli/main.js");

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

interface Opened {
  page: Page;
  /** Every request of the page that was not a GET: its method and path. */
  changing: string[];
}

/** The Dashboard of the control room at `origin`. */
async function atDashboard(
  origin: string,
  body: (opened: Opened) => Promise<void>,
): Promise<void> {
  const overview: { factories: { id: string }[] } = JSON.parse(
    (await http(Number(new URL(origin).port), "/api/overview")).body,
  );
  const context = await browser.newContext({
    viewport: { width: 1332, height: 900 },
  });
  try {
    const page = await context.newPage();
    const changing: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        changing.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    await page.goto(`${origin}/${overview.factories[0]?.id}/dashboard`);
    await page
      .getByRole("main")
      .getByText(/^Runner/)
      .first()
      .waitFor();
    await body({ page, changing });
  } finally {
    await context.close();
  }
}

const main = (page: Page) => page.getByRole("main");
const says = (page: Page, words: string | RegExp) =>
  main(page).getByText(words).first().waitFor();
const press = (page: Page, name: string) =>
  main(page).getByRole("button", { name, exact: true }).click();
const answer = (page: Page, name: string) =>
  page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-runner-act-${name}.png`) });

describe("the runner, by clicks on the Dashboard", () => {
  it("a person starts it, it takes up the queued task, is drained after its step, started again and stopped at once", async () => {
    const held = await heldTask();
    const r = await room(held.home, PERSON, {
      webRoot: PAGE,
      runner: { entry: CLI },
    });
    await atDashboard(r.origin, async ({ page, changing }) => {
      await says(page, "Runner not running");
      await shot(page, "none");
      await press(page, "Start runner");
      await says(page, "Runner running");
      const first = (await runnerOn(r.port)).pid ?? 0;
      endBeforeRemoval(first);
      expect(alive(first)).toBe(true);
      // The task that was queued is picked up: its agent's turn has begun, and the page says so.
      await fileWritten(`${held.go}.asked`);
      await says(page, /1 of \d+ slots in use/);
      await shot(page, "running");

      await press(page, "Stop runner");
      const asked = page.getByRole("dialog", { name: "Stop the runner?" });
      await asked.getByText(/runs 1 task now\./).waitFor();
      expect(await asked.innerText()).toContain(`process ${first}, started`);
      expect(await asked.innerText()).not.toContain("served by that runner");
      await shot(page, "asked");
      await answer(page, "Stop after running steps");
      // It still runs its step: the page says that it is stopping, and that it is alive.
      await main(page)
        .getByRole("button", { name: "Stopping after steps" })
        .waitFor();
      expect(await main(page).innerText()).toContain("Runner running");
      expect(alive(first)).toBe(true);
      await shot(page, "draining");
      writeFileSync(held.go, "");
      await says(page, "Runner not running");
      await exited(first);

      await press(page, "Start runner");
      await says(page, "Runner running");
      const second = (await runnerOn(r.port)).pid ?? 0;
      endBeforeRemoval(second);
      expect(second).not.toBe(first);
      await press(page, "Stop runner");
      await answer(page, "Stop at once");
      await says(page, "Runner not running");
      await exited(second);
      expect(changing).toEqual(
        ["start", "drain", "start", "stop"].map(
          (act) => `POST ${RUNNER_ACT_PATH}/${act}`,
        ),
      );
    });
  });

  it("a delegate gets the commands to copy, and its clicks send nothing", async () => {
    const held = await heldTask();
    const r = await room(held.home, AGENT, {
      webRoot: PAGE,
      runner: { entry: CLI },
    });
    await atDashboard(r.origin, async ({ page, changing }) => {
      await press(page, "Start runner");
      const shown = page.getByRole("dialog", { name: "Start the runner" });
      await shown.getByText("ofs start", { exact: true }).waitFor();
      expect(await shown.innerText()).toContain(
        "acts as the delegate foreman-bot",
      );
      await shot(page, "delegate");
      expect(changing).toEqual([]);
    });
    expect(await runnerOn(r.port)).toMatchObject({ alive: false });
  });

  it("the runner that serves the page is stopped only after the page said that it goes with it, and the page then says that its server is gone", async () => {
    const held = await heldTask();
    const start = new Terminal(CLI, held.home, [
      "start",
      "--serve",
      "--port",
      "0",
    ]);
    const [, origin = ""] = await start.said(
      /control room: (http:\/\/127\.0\.0\.1:\d+)\//,
    );
    const port = Number(new URL(origin).port);
    await fileWritten(`${held.go}.asked`);
    await runnerSays(port, (runner) => runner.serves);
    await atDashboard(origin, async ({ page, changing }) => {
      await says(page, "Runner running");
      await press(page, "Stop runner");
      const asked = page.getByRole("dialog", { name: "Stop the runner?" });
      await asked
        .getByText(/This control room is served by that runner/)
        .waitFor();
      // It has faded in before it is pictured.
      await expect
        .poll(() =>
          page.evaluate<string>(
            "getComputedStyle(document.querySelector('.kit-dialog')).opacity",
          ),
        )
        .toBe("1");
      await shot(page, "serves");
      expect(changing).toEqual([]);
      expect(start.running).toBe(true);
      await answer(page, "Stop after running steps");
      await main(page)
        .getByRole("button", { name: "Stopping after steps" })
        .waitFor();
      // The page is served while the step runs.
      expect((await runnerOn(port)).stopping).toBe("after-steps");
      writeFileSync(held.go, "");
      expect(await start.exited, start.out).toBe(0);
      // The server went with its runner: the page stays, and says that nothing answers.
      await page
        .getByRole("banner")
        .getByText(/^Paused since/)
        .waitFor();
      // What it said when the runner was asked is still there to read.
      await page
        .getByRole("region", { name: "Notifications" })
        .getByText("This page stops with the runner")
        .waitFor();
      await shot(page, "gone");
      expect(changing).toEqual([`POST ${RUNNER_ACT_PATH}/drain`]);
    });
  });
});
