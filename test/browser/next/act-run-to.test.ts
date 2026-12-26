/**
 * How far a task runs, said with an answer by clicks, in a real browser on the real server over a
 * scratch home with one task at its gate: a person's target goes with the answer, the task stops
 * where it was sent and asks there, and a delegate is shown the choice off. What was written is
 * read from the task's log.
 */
import { join } from "node:path";
import type { Page } from "playwright";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ANSWER_PATH } from "../../../src/app/act.js";
import {
  AGENT,
  answers,
  atShipGate,
  declare,
  type Gated,
  PERSON,
  room,
} from "../../app/act-helpers.js";
import { cli, fakeDrivers } from "../../runtime/helpers.js";
import { SHOTS } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

const gate = (page: Page, name = "ship") =>
  page.getByRole("region", { name: new RegExp(`^Human gate: ${name}`) });
const choice = (page: Page, name = "ship") =>
  gate(page, name).getByRole("group", { name: "Then run until" });
const targets = (page: Page, name = "ship") =>
  choice(page, name)
    .getByRole("radio")
    .evaluateAll((all) =>
      all.map((one) => [
        one.querySelector(".ofs-run-target-label")?.textContent,
        one.getAttribute("aria-checked"),
        one.getAttribute("aria-disabled"),
      ]),
    );
/** Opens the row of how far the answer that goes on sends the task. */
const openChoice = (page: Page, name = "ship") =>
  gate(page, name).getByRole("button", { name: "Run until" }).first().click();
const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-run-to-${name}.png`) });

/** The page of the task at its gate, on a control room started in `started`. */
async function atGate(
  g: Gated,
  started: NodeJS.ProcessEnv,
  body: (page: Page, changing: string[]) => Promise<void>,
): Promise<void> {
  const r = await room(g.home, started, { webRoot: PAGE });
  const context = await browser.newContext({
    viewport: { width: 1332, height: 1300 },
  });
  try {
    const page = await context.newPage();
    const changing: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        changing.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    await page.goto(`${r.origin}/#/task/${g.taskId}`);
    await gate(page).waitFor();
    await body(page, changing);
  } finally {
    await context.close();
  }
}

describe("how far a task runs, said from the page", () => {
  it("a person's target goes with the answer, and the task stops where it was sent and asks there", async () => {
    const g = await atShipGate("click-run-to");
    await atGate(g, PERSON, async (page, changing) => {
      // The factory has no checkpoint and delivers nothing: the next stage is all there is to name.
      await openChoice(page);
      expect(await targets(page)).toEqual([
        ["Next gate", "true", null],
        ["Next stage", "false", null],
      ]);
      expect(await choice(page).innerText()).toContain(
        "1 stage runs. The task runs to its end.",
      );
      await shot(page, "open");
      await choice(page)
        .getByRole("radio", { name: /^Next stage/ })
        .click();
      expect(await choice(page).innerText()).toContain(
        "The task stops when the stage Report has ended.",
      );
      await shot(page, "chosen");
      await gate(page)
        .getByRole("button", { name: /^Approve/ })
        .click();
      await gate(page).waitFor({ state: "detached" });
      expect(changing).toEqual([`POST ${ANSWER_PATH}`]);
      expect(await answers(g)).toEqual([
        expect.objectContaining({ choice: "approve", to: "next" }),
      ]);
      // A runner takes the task on: it ends its next stage and stops there.
      const on = await cli(["resume", g.taskId], {
        home: g.home,
        env: PERSON,
        driverFactory: fakeDrivers().factory,
      });
      expect(on.code, on.err).toBe(0);
      await gate(page, "run-to").waitFor();
      await openChoice(page, "run-to");
      // No stage is ahead any more: the answer that goes on can name none, and says why.
      expect(await targets(page, "run-to")).toEqual([
        ["Next gate", "true", null],
        ["Next stage", "false", "true"],
      ]);
      expect(await choice(page, "run-to").innerText()).toContain(
        "The task runs to its end.",
      );
      await shot(page, "stopped");
    });
  });

  it("a delegate is shown what its answer does, with the choice off and why, and its answer carries no target", async () => {
    const g = await atShipGate("click-run-to-delegate");
    declare(g.home, {
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", answers: ["approve"] }],
      },
    });
    await atGate(g, AGENT, async (page) => {
      await openChoice(page);
      expect(await targets(page)).toEqual([
        ["Next gate", "true", null],
        ["Next stage", "false", "true"],
      ]);
      const said = await choice(page).innerText();
      expect(said).toContain("Only a person says how far a task runs.");
      expect(said).toContain(`ofs answer ${g.gateId} approve --to next`);
      await choice(page)
        .getByRole("radio", { name: /^Next stage/ })
        .click({ force: true });
      await shot(page, "delegate");
      await gate(page)
        .getByRole("button", { name: /^Approve/ })
        .click();
      await gate(page).waitFor({ state: "detached" });
    });
    const [written] = await answers(g);
    expect(written).toMatchObject({ choice: "approve", by: "delegate" });
    expect(written).not.toHaveProperty("to");
  });
});
