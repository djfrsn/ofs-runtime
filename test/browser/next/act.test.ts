/**
 * Answering a gate by clicks, in a real browser on the real server over a scratch home with one
 * task at its gate: the answer of a person, an answer with a note, an answer the server refuses,
 * and a server that only reads. What was written is read from the task's log. These are the only
 * browser tests whose page sends anything but a GET, and each says which.
 */
import { join } from "node:path";
import type { Page } from "playwright";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ANSWER_PATH, START_PATH } from "../../../src/app/act.js";
import {
  answers,
  atShipGate,
  type Gated,
  PERSON,
  room,
} from "../../app/act-helpers.js";
import { cli, fakeDrivers } from "../../runtime/helpers.js";
import { REWORK, waiting } from "../../runtime/rework-helpers.js";
import { SHOTS } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");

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
  /** What the browser logged as an error. */
  errors: string[];
}

/** The page of the task at its gate, on a control room started in `started`. */
async function atGate(
  g: Gated,
  body: (opened: Opened) => Promise<void>,
  started: NodeJS.ProcessEnv = PERSON,
  readOnly = false,
): Promise<void> {
  const r = await room(g.home, started, { webRoot: PAGE, readOnly });
  const context = await browser.newContext({
    viewport: { width: 1332, height: 1100 },
  });
  try {
    const page = await context.newPage();
    const changing: string[] = [];
    const errors: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        changing.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(`${r.origin}/#/task/${g.taskId}`);
    await page.getByRole("region", { name: /^Human gate: ship/ }).waitFor();
    await body({ page, changing, errors });
  } finally {
    await context.close();
  }
}

const gate = (page: Page) =>
  page.getByRole("region", { name: /^Human gate: ship/ });
const answer = (page: Page) =>
  gate(page).getByRole("button", { name: /^Answer/ });
const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-act-${name}.png`) });

describe("a gate answered from the page", () => {
  it("a click answers it as the person who started the control room, and the page shows it answered", async () => {
    const g = await atShipGate("click-person");
    await atGate(g, async ({ page, changing, errors }) => {
      expect(await gate(page).innerText()).not.toMatch(/Read only|ofs answer/);
      await shot(page, "open");
      await answer(page).click();
      // The gate is a row of what happened once the task was read again; no form is left.
      await gate(page).waitFor({ state: "detached" });
      await expect
        .poll(() => page.locator("main").innerText())
        .toMatch(/ship\s+approve\s+by sam/);
      await shot(page, "answered");
      expect(changing).toEqual([`POST ${ANSWER_PATH}`]);
      expect(errors).toEqual([]);
    });
    expect(await answers(g)).toEqual([
      expect.objectContaining({
        gateId: g.gateId,
        choice: "approve",
        by: "human",
        channel: "control-room",
        interactive: false,
        actor: { kind: "person", name: "sam", via: "control-room" },
      }),
    ]);
  });

  it("an answer that sends the task back to work goes with its note, as the person's exact words", async () => {
    // A gate whose answer `rework` leads back to the stage before it.
    const w = await waiting();
    const g = { ...w, factory: "review-test" };
    await atGate(g, async ({ page, changing }) => {
      await gate(page).getByRole("radio", { name: "rework" }).check({
        force: true,
      });
      await gate(page)
        .getByRole("textbox", { name: /^Note to/ })
        .fill(REWORK);
      await answer(page).click();
      await gate(page).waitFor({ state: "detached" });
      await expect
        .poll(() => page.locator("main").innerText())
        .toMatch(/ship\s+rework\s+by sam/);
      expect(changing).toEqual([`POST ${ANSWER_PATH}`]);
    });
    expect(await answers(g)).toEqual([
      expect.objectContaining({
        choice: "rework",
        text: REWORK,
        channel: "control-room",
        actor: { kind: "person", name: "sam", via: "control-room" },
      }),
    ]);
    // A runner takes the task back to the stage the answer names, with the note.
    const on = await w.run(["resume", w.taskId], PERSON);
    expect(on.code, on.err).toBe(0);
    expect(w.prompts("implement")).toHaveLength(2);
    expect(w.prompts("implement")[1]).toContain(REWORK);
  });

  it("an answer the server refuses shows its reason, and nothing more is written", async () => {
    const g = await atShipGate("click-refused");
    await atGate(g, async ({ page, changing, errors }) => {
      // The page follows no stream for this test: it does not hear of the other answer.
      await page.route("**/api/live*", (route) => route.abort());
      await page.reload();
      await gate(page).waitFor();
      // Somebody answers in a terminal while the page shows the form.
      const other = await cli(["answer", g.gateId, "reject"], {
        home: g.home,
        env: PERSON,
        driverFactory: fakeDrivers().factory,
      });
      expect(other.code, other.err).toBe(0);
      await answer(page).click();
      // The server's reason is said where it stays, and the page shows who did answer.
      await page
        .getByText(`gate ${g.gateId} was already answered`)
        .first()
        .waitFor();
      await gate(page).waitFor({ state: "detached" });
      await expect
        .poll(() => page.locator("main").innerText())
        .toMatch(/ship\s+reject\s+by sam/);
      await shot(page, "refused");
      expect(changing).toEqual([`POST ${ANSWER_PATH}`]);
      // The browser logs the refusal, and the stream that was cut; the page logs nothing.
      expect(errors.filter((text) => !/409|ERR_FAILED/.test(text))).toEqual([]);
    });
    const written = await answers(g);
    expect(written.map((one) => [one["choice"], one["channel"]])).toEqual([
      ["reject", "cli"],
    ]);
  });

  it("a control room that only reads has the form switched off, with the reason and the command", async () => {
    const g = await atShipGate("click-read-only");
    await atGate(
      g,
      async ({ page, changing }) => {
        const form = gate(page);
        await form.getByText("Read only").waitFor();
        expect(await answer(page).getAttribute("aria-disabled")).toBe("true");
        await answer(page).click({ force: true });
        expect(await form.locator(".kit-command-text").innerText()).toBe(
          `ofs answer ${g.gateId} approve`,
        );
        expect(await form.innerText()).toContain("--read-only");
        await shot(page, "read-only");
        expect(changing).toEqual([]);
      },
      PERSON,
      true,
    );
    expect(await answers(g)).toEqual([]);
  });
});

describe("a task started from the page", () => {
  it("a click on Start task queues it as the person, with its key and criteria, and the page goes to it", async () => {
    const g = await atShipGate("click-start");
    const r = await room(g.home, PERSON, { webRoot: PAGE });
    const context = await browser.newContext({
      viewport: { width: 1332, height: 1100 },
    });
    try {
      const page = await context.newPage();
      const changing: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET")
          changing.push(
            `${request.method()} ${new URL(request.url()).pathname}`,
          );
      });
      const factory = g.taskId;
      await page.goto(`${r.origin}/`);
      await page.getByRole("link", { name: "New task" }).first().click();
      await page.getByLabel("Request").fill("Make the greeting kinder");
      await page.getByLabel("Ticket").fill("X-kinder");
      await page
        .getByLabel("Criteria")
        .fill("1. It names the reader\n2. No test is removed");
      await shot(page, "start-typed");
      await page.getByRole("button", { name: "Start task" }).click();
      await page.waitForURL(/\/tasks\/t-/);
      const started = new URL(page.url()).pathname.split("/").at(-1) ?? "";
      expect(started).not.toBe(factory);
      await expect
        .poll(() => page.locator("main").innerText())
        .toMatch(/Make the greeting kinder/);
      await shot(page, "start-queued");
      expect(changing).toEqual([`POST ${START_PATH}`]);
      const log = await cli(["log", started, "--json"], { home: g.home });
      const created = JSON.parse(log.out.split("\n")[0] ?? "{}");
      expect(created.payload).toMatchObject({
        request: "Make the greeting kinder",
        ticket: "X-kinder",
        criteria: [
          { id: "AC1", text: "It names the reader" },
          { id: "AC2", text: "No test is removed" },
        ],
        actor: { kind: "person", name: "sam", via: "control-room" },
      });
      // Queued and no further: the server ran nothing of it.
      expect(
        log.out
          .trim()
          .split("\n")
          .some((l) => l.includes('"stage.')),
      ).toBe(false);
    } finally {
      await context.close();
    }
  });
});
