/**
 * Answering a gate from its card in the Inbox by clicks, in a real browser on the real server over
 * a scratch home with one task at its gate: as the person who started the control room, as a
 * delegate the machine's config lets answer with one of the gate's answers, and on a server that
 * only reads. What was written is read from the task's log, and each test says what the page sent.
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

/** The Inbox of the factory of `g`, on a control room started in `started`. */
async function atInbox(
  g: Gated,
  body: (opened: Opened) => Promise<void>,
  started: NodeJS.ProcessEnv = PERSON,
  readOnly = false,
): Promise<void> {
  const r = await room(g.home, started, { webRoot: PAGE, readOnly });
  const overview: { factories: { id: string }[] } = JSON.parse(
    (await r.get("/api/overview")).body,
  );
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
    await page.goto(`${r.origin}/${overview.factories[0]?.id}/inbox`);
    await cards(page).first().waitFor();
    await body({ page, changing, errors });
  } finally {
    await context.close();
  }
}

const cards = (page: Page) =>
  page.getByRole("list", { name: "What waits on you" }).getByRole("listitem");
const form = (page: Page) =>
  page.getByRole("group", { name: /^Answer the gate ship/ });
const show = (page: Page) =>
  cards(page)
    .first()
    .getByRole("button", { name: /^Answer/ })
    .first()
    .click();
const answer = (page: Page) =>
  form(page).getByRole("button", { name: /^Answer/ });
const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-inbox-act-${name}.png`) });

describe("a gate answered from its card in the Inbox", () => {
  it("a person's click answers it with the note; the card leaves and the count changes with no reload", async () => {
    const g = await atShipGate("inbox-person");
    await atInbox(g, async ({ page, changing, errors }) => {
      expect(await page.getByRole("tab", { name: /Open/ }).innerText()).toMatch(
        /1/,
      );
      await show(page);
      expect(await form(page).innerText()).not.toMatch(/Read only|ofs answer/);
      await form(page).getByRole("radio", { name: "reject" }).check({
        force: true,
      });
      await form(page).getByRole("textbox", { name: "Note" }).fill("not yet");
      await shot(page, "form");
      // The pointer stays on the card, where rows otherwise hold still.
      await answer(page).click();
      await page.getByText("Nothing waiting on you").waitFor();
      await expect
        .poll(() => page.getByRole("tab", { name: /Open/ }).innerText())
        // A count of none is not drawn.
        .not.toMatch(/1/);
      await shot(page, "answered");
      expect(new URL(page.url()).search).toBe("");
      expect(changing).toEqual([`POST ${ANSWER_PATH}`]);
      expect(errors).toEqual([]);
      // It is in the history, as a person's answer given in the control room.
      await page.getByRole("tab", { name: /Answered/ }).click();
      await expect
        .poll(() => page.locator("main").innerText())
        .toMatch(/sam\s*·\s*in the control room/);
    });
    expect(await answers(g)).toEqual([
      expect.objectContaining({
        gateId: g.gateId,
        choice: "reject",
        text: "not yet",
        by: "human",
        channel: "control-room",
        interactive: false,
        actor: { kind: "person", name: "sam", via: "control-room" },
      }),
    ]);
  });

  it("a delegate sees only the answer the config allows it, and its click is recorded as the delegate's", async () => {
    const g = await atShipGate("inbox-delegate");
    declare(g.home, {
      "foreman-bot": {
        gates: [{ factory: g.factory, gate: "ship", answers: ["approve"] }],
      },
    });
    await atInbox(
      g,
      async ({ page, changing }) => {
        await show(page);
        await form(page).getByText("As foreman-bot, a delegate").waitFor();
        expect(
          await form(page)
            .getByRole("radio", { name: /^reject/ })
            .isDisabled(),
        ).toBe(true);
        await shot(page, "delegate");
        await answer(page).click();
        await page.getByText("Nothing waiting on you").waitFor();
        expect(changing).toEqual([`POST ${ANSWER_PATH}`]);
      },
      AGENT,
    );
    expect(await answers(g)).toEqual([
      expect.objectContaining({
        choice: "approve",
        by: "delegate",
        channel: "control-room",
        actor: expect.objectContaining({
          kind: "delegate",
          name: "foreman-bot",
          via: "control-room",
        }),
      }),
    ]);
  });

  it("a control room that only reads shows the form switched off, with the command, and sends nothing", async () => {
    const g = await atShipGate("inbox-readonly");
    await atInbox(
      g,
      async ({ page, changing }) => {
        await show(page);
        await form(page).getByText("Read only").waitFor();
        await form(page).getByRole("radio", { name: "reject" }).check({
          force: true,
        });
        await answer(page).click({ force: true });
        expect(await form(page).innerText()).toContain(
          `ofs answer ${g.gateId} reject`,
        );
        expect(await form(page).innerText()).toContain("--read-only");
        await shot(page, "read-only");
        expect(changing).toEqual([]);
      },
      PERSON,
      true,
    );
    expect(await answers(g)).toEqual([]);
  });
});
