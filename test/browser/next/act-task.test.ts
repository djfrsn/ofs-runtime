/**
 * A person's commands for a task given by clicks, in a real browser on the real server over a
 * scratch home: moving a task to the present files, cancelling one, retrying and resolving a
 * failed one, retrying a cancelled one, a message to a worker, a server that only reads, and a
 * failed task retried from the Dashboard. What was written is read from the task's log.
 */
import { join } from "node:path";
import type { Page } from "playwright";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TASK_ACT_PATH } from "../../../src/app/act.js";
import { AGENT, declare, PERSON, room } from "../../app/act-helpers.js";
import { scratchTask, type Scratch } from "../../app/act-task-helpers.js";
import { logOf } from "../../review/helpers.js";
import { cli } from "../../runtime/helpers.js";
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
  errors: string[];
}

/** The page of the task, on a control room a person started. */
async function onTask(
  s: Scratch,
  body: (opened: Opened) => Promise<void>,
  readOnly = false,
  started: NodeJS.ProcessEnv = PERSON,
): Promise<void> {
  const r = await room(s.home, started, { webRoot: PAGE, readOnly });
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
    await page.goto(`${r.origin}/#/task/${s.taskId}`);
    await page.locator("main h1").waitFor();
    await body({ page, changing, errors });
  } finally {
    await context.close();
  }
}

/** A picture once what was coming in has come: a dialog, a card and a toast each fade in. */
async function shot(page: Page, name: string) {
  await page.evaluate(
    "Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))).then(() => true)",
  );
  await page.screenshot({ path: join(SHOTS, `next-act-task-${name}.png`) });
}
const main = (page: Page) => page.locator("main").innerText();
const logged = async (s: Scratch, type: string) =>
  (await logOf(s.home, s.taskId))
    .filter((event) => event.type === type)
    .map((event) => event.payload);
const SAM = { kind: "person", name: "sam", via: "control-room" };
const MOVE = "Continue on the new definition";
/** The one in the head: the card of the changed files has another. */
const cancelIn = (page: Page) =>
  page.locator("main header").getByRole("button", { name: "Cancel task" });

/** The tab beside the task that is open, once the page has loaded, which a new window does first. */
const besideIs = (page: Page, name: string) =>
  page.getByRole("tab", { name, selected: true }).waitFor();

describe("the name of a task and the tab beside it, by clicks", () => {
  it("a new name is in the title, the top bar, the sidebar and the list of tasks without a reload; Escape leaves it", async () => {
    const s = await scratchTask("click-rename", "gate");
    await onTask(s, async ({ page, changing, errors }) => {
      const title = page.locator("main h1");
      const pencil = page.getByRole("button", { name: "Rename the task" });
      // The page is drawn: until then its title is the task's id.
      await pencil.waitFor();
      const before = await title.innerText();
      const field = page.getByRole("textbox", { name: "Title" });
      // A reload would take this mark away.
      await page.evaluate("window.notLoadedAgain = true");

      await pencil.click();
      await field.fill("Never saved");
      await page.keyboard.press("Escape");
      await field.waitFor({ state: "detached" });
      expect(await title.innerText()).toBe(before);
      expect(changing).toEqual([]);

      await pencil.click();
      await field.fill("Fix the sign-in");
      await page.keyboard.press("Enter");
      await field.waitFor({ state: "detached" });
      expect(await title.innerText()).toBe("Fix the sign-in");
      const crumbs = page.getByRole("navigation", { name: "Where you are" });
      expect(await crumbs.innerText()).toContain("Fix the sign-in");
      const sidebar = page.locator(".shell-sidebar");
      expect(await sidebar.innerText()).toContain("Fix the sign-in");
      await shot(page, "renamed");
      await page.locator(".ofs-record-page-back").click();
      await expect.poll(() => main(page)).toContain("Fix the sign-in");
      expect(await page.evaluate("window.notLoadedAgain")).toBe(true);
      expect(changing).toEqual([`POST ${TASK_ACT_PATH}/rename`]);
      expect(errors).toEqual([]);
    });
    expect(await logged(s, "task.renamed")).toEqual([
      expect.objectContaining({
        name: "Fix the sign-in",
        channel: "control-room",
        actor: SAM,
      }),
    ]);
  });

  it("a reload, a copied address and the way back keep the tab beside the task", async () => {
    const s = await scratchTask("click-side", "gate");
    await onTask(s, async ({ page }) => {
      await besideIs(page, "Metadata");
      const bare = page.url();
      await page.getByRole("tab", { name: "Artifacts" }).click();
      await besideIs(page, "Artifacts");
      const copied = page.url();
      expect(copied).toBe(`${bare}?side=artifacts`);
      await page.reload();
      await besideIs(page, "Artifacts");
      await page.getByRole("tab", { name: "Metadata" }).click();
      await besideIs(page, "Metadata");
      expect(page.url()).toBe(bare);
      await page.goBack();
      await besideIs(page, "Artifacts");
      const other = await page.context().newPage();
      await other.goto(copied);
      await besideIs(other, "Artifacts");
    });
  });
});

describe("a person's commands for a task, by clicks", () => {
  it("a task on older files moves to the present ones by one click, as the person who started the control room", async () => {
    const s = await scratchTask("click-accept", "older");
    await onTask(s, async ({ page, changing, errors }) => {
      const go = page.getByRole("button", { name: MOVE });
      await go.waitFor();
      expect(await main(page)).not.toContain("ofs accept");
      await shot(page, "older");
      await go.click();
      await go.waitFor({ state: "detached" });
      // The button goes with the click; the request goes once the session's token is there.
      await expect
        .poll(() => changing)
        .toEqual([`POST ${TASK_ACT_PATH}/accept`]);
      expect(errors).toEqual([]);
      await shot(page, "accepted");
    });
    expect(await logged(s, "factory.accepted")).toEqual([
      expect.objectContaining({ channel: "control-room", actor: SAM }),
    ]);
  });

  it("cancelling asks first, and the task is cancelled only after the second click", async () => {
    const s = await scratchTask("click-cancel", "older");
    await onTask(s, async ({ page, changing }) => {
      await cancelIn(page).click();
      const asked = page.getByRole("dialog", { name: "Cancel this task?" });
      await asked.waitFor();
      await shot(page, "cancel-asked");
      expect(changing).toEqual([]);
      await asked.getByRole("button", { name: "Cancel task" }).click();
      await expect.poll(() => main(page)).toContain("Cancelled");
      expect(changing).toEqual([`POST ${TASK_ACT_PATH}/cancel`]);
      await shot(page, "cancelled");
    });
    expect(await logged(s, "task.cancelled")).toEqual([
      expect.objectContaining({ channel: "control-room", actor: SAM }),
    ]);
  });

  it("a task that waits at its gate is cancelled from the head of its page, after being asked", async () => {
    const s = await scratchTask("click-cancel-gate", "gate");
    await onTask(s, async ({ page, changing, errors }) => {
      const cancel = cancelIn(page);
      await cancel.waitFor();
      await shot(page, "head-cancel");
      await cancel.click();
      const asked = page.getByRole("dialog", { name: "Cancel this task?" });
      await asked.waitFor();
      expect(changing).toEqual([]);
      await asked.getByRole("button", { name: "Cancel task" }).click();
      await expect.poll(() => main(page)).toContain("Cancelled");
      await cancel.waitFor({ state: "detached" });
      expect(changing).toEqual([`POST ${TASK_ACT_PATH}/cancel`]);
      expect(errors).toEqual([]);
    });
    expect(await logged(s, "task.cancelled")).toEqual([
      expect.objectContaining({ channel: "control-room", actor: SAM }),
    ]);
  });

  it("a delegate the config lets accept moves a task to the present files by a click, and has the command where it may not cancel", async () => {
    const s = await scratchTask("click-delegate", "older");
    declare(s.home, { "foreman-bot": { accept: [{ factory: s.factory }] } });
    await onTask(
      s,
      async ({ page, changing }) => {
        await cancelIn(page).click();
        await expect
          .poll(() => page.locator("body").innerText())
          .toContain(`ofs cancel ${s.taskId}`);
        expect(changing).toEqual([]);
        await page.keyboard.press("Escape");
        const go = page.getByRole("button", { name: MOVE });
        await go.click();
        await go.waitFor({ state: "detached" });
        // The button goes with the click; the request goes once the session's token is there.
        await expect
          .poll(() => changing)
          .toEqual([`POST ${TASK_ACT_PATH}/accept`]);
      },
      false,
      AGENT,
    );
    expect(await logged(s, "factory.accepted")).toEqual([
      expect.objectContaining({
        by: "delegate",
        delegate: "foreman-bot",
        actor: { kind: "delegate", name: "foreman-bot", via: "control-room" },
      }),
    ]);
  });

  it("a delegate the config gives cancel writes its reason first, and the task is cancelled as the delegate", async () => {
    const s = await scratchTask("click-delegate-cancel", "older");
    declare(s.home, {
      "foreman-bot": {
        commands: [{ factory: s.factory, commands: ["cancel"] }],
      },
    });
    await onTask(
      s,
      async ({ page, changing, errors }) => {
        await cancelIn(page).click();
        const asked = page.getByRole("dialog", { name: "Cancel this task?" });
        const cancel = asked.getByRole("button", { name: "Cancel task" });
        expect(await cancel.getAttribute("aria-disabled")).toBe("true");
        await shot(page, "delegate-reason-missing");
        expect(changing).toEqual([]);
        await asked
          .getByRole("textbox", { name: "Reason (required)" })
          .fill("superseded");
        await shot(page, "delegate-reason");
        await cancel.click();
        await expect.poll(() => main(page)).toContain("Cancelled");
        expect(changing).toEqual([`POST ${TASK_ACT_PATH}/cancel`]);
        expect(errors).toEqual([]);
      },
      false,
      AGENT,
    );
    expect(await logged(s, "task.cancelled")).toEqual([
      expect.objectContaining({
        by: "delegate",
        delegate: "foreman-bot",
        reason: "superseded",
        channel: "control-room",
      }),
    ]);
  });
});

describe("a message to a worker, written on the page", () => {
  it("Enter sends what was typed, line break included, and the page shows it waiting; Shift+Enter only breaks the line", async () => {
    const s = await scratchTask("click-say", "older");
    await onTask(s, async ({ page, changing, errors }) => {
      // The task has a turn of the foreman ahead. It is chosen in the menu, which leads to the words.
      await page.getByRole("button", { name: "To Implementer" }).click();
      await page.getByRole("menuitemradio", { name: /^Foreman/ }).click();
      const box = page.getByRole("textbox", { name: "Message to Foreman" });
      const send = page.getByRole("button", { name: "Send the message" });
      expect(await send.getAttribute("aria-disabled")).toBe("true");
      await box.click();
      await page.keyboard.type("Keep the old flag.");
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("It is used by the docs.");
      expect(changing).toEqual([]);
      await shot(page, "say-written");
      await page.keyboard.press("Enter");
      const sent = page.locator(".ofs-message[data-stand='waits']");
      await sent.waitFor();
      await expect.poll(() => box.inputValue()).toBe("");
      expect(changing).toEqual([`POST ${TASK_ACT_PATH}/say`]);
      expect(await sent.innerText()).toMatch(/sam\s*→\s*to\s*Foreman/);
      expect(errors).toEqual([]);
      await shot(page, "say-queued");
      // The stage of the implementer is over and no way leads back to it: the page says so.
      await page.getByRole("button", { name: "To Foreman" }).click();
      await page.getByRole("menuitemradio", { name: /^Implementer/ }).click();
      await page.getByRole("textbox", { name: "to Implementer" }).fill("B");
      await page.keyboard.press("Enter");
      await page.getByText("no turn of Implementer is ahead").waitFor();
    });
    expect(await logged(s, "message.sent")).toEqual([
      expect.objectContaining({
        to: "foreman",
        text: "Keep the old flag.\nIt is used by the docs.",
        by: "human",
        channel: "control-room",
        actor: SAM,
      }),
      expect.objectContaining({ to: "implementer", text: "B" }),
    ]);
  });

  it("a task that ended while the words were written refuses them: they stay, with the server's reason", async () => {
    const s = await scratchTask("click-say-late", "older");
    await onTask(s, async ({ page }) => {
      const box = page.getByRole("textbox", { name: "Message to Implementer" });
      await box.fill("One more thing.");
      // The page is told nothing of it: it still shows a task that goes on.
      await page.route("**/api/task/**", (route) => route.abort());
      const ended = await cli(["cancel", s.taskId], {
        home: s.home,
        env: PERSON,
      });
      expect(ended.code, ended.err).toBe(0);
      await page.getByRole("button", { name: "Send the message" }).click();
      const refused = page.getByRole("alert");
      // It is said once the page has tried to read the task again.
      await refused.waitFor();
      expect(await refused.innerText()).toContain(
        "only a task that has not ended takes a message",
      );
      expect(await box.inputValue()).toBe("One more thing.");
      await shot(page, "say-refused");
    });
    expect(await logged(s, "message.sent")).toEqual([]);
  });
});

/** From the page of the task to the Dashboard of its factory. */
async function toDashboard(page: Page) {
  const { origin, pathname } = new URL(page.url());
  await page.goto(`${origin}/${pathname.split("/")[1]}/dashboard`);
  // The scratch home has one factory: the part has this name once the server has answered, and the
  // name for several until then.
  await page
    .getByRole("region", { name: "Factory card", exact: true })
    .waitFor();
}

describe("a failed task, and a server that only reads", () => {
  it("a failed task is marked resolved with a note after being asked, and another is retried with one click", async () => {
    const s = await scratchTask("click-resolve", "failed");
    await onTask(s, async ({ page, changing, errors }) => {
      await page.getByRole("button", { name: "Mark resolved" }).click();
      const form = page.getByRole("region", { name: "Mark resolved" });
      await form
        .getByRole("textbox", { name: /^Note/ })
        .fill("done by hand, on main");
      await shot(page, "resolve-form");
      await form.getByRole("button", { name: "Mark resolved" }).click();
      const asked = page.getByRole("dialog", {
        name: "Mark this task resolved?",
      });
      await asked.waitFor();
      expect(changing).toEqual([]);
      await asked.getByRole("button", { name: "Mark resolved" }).click();
      await expect.poll(() => main(page)).toContain("Finished by hand");
      await form.waitFor({ state: "detached" });
      expect(changing).toEqual([`POST ${TASK_ACT_PATH}/resolve`]);
      expect(errors).toEqual([]);
      await shot(page, "resolved");
    });
    expect(await logged(s, "task.resolved")).toEqual([
      expect.objectContaining({
        note: "done by hand, on main",
        channel: "control-room",
        actor: SAM,
      }),
    ]);

    const again = await scratchTask("click-retry", "failed");
    await onTask(again, async ({ page, changing }) => {
      const retry = page.getByRole("button", { name: /^Retry/ });
      await retry.click();
      await retry.waitFor({ state: "detached" });
      // The button goes with the click; the request goes once the session's token is there.
      await expect
        .poll(() => changing)
        .toEqual([`POST ${TASK_ACT_PATH}/retry`]);
      // No runner is alive on the scratch home: the page says what starts one.
      await expect
        .poll(() => page.locator("body").innerText())
        .toContain("No runner is alive");
      await shot(page, "retried");
    });
    expect(await logged(again, "task.retried")).toEqual([
      expect.objectContaining({ channel: "control-room", actor: SAM }),
    ]);
  });

  it("a cancelled task is retried by one click, and waits at its gate again", async () => {
    const s = await scratchTask("click-retry-cancelled", "cancelled");
    await onTask(s, async ({ page, changing, errors }) => {
      const notice = page.getByRole("region", { name: "Task cancelled" });
      const retry = notice.getByRole("button", { name: /^Retry from/ });
      await retry.waitFor();
      await shot(page, "cancelled-retry");
      await retry.click();
      await retry.waitFor({ state: "detached" });
      await expect
        .poll(() => changing)
        .toEqual([`POST ${TASK_ACT_PATH}/retry`]);
      await expect
        .poll(() => main(page))
        .not.toContain("Cancelled during Implement");
      await cancelIn(page).waitFor();
      expect(errors).toEqual([]);
      await shot(page, "cancelled-retried");
    });
    expect(await logged(s, "task.retried")).toEqual([
      expect.objectContaining({ channel: "control-room", actor: SAM }),
    ]);
  });

  it("a failed task is retried from its row of the Dashboard, and the row goes under the pointer", async () => {
    const s = await scratchTask("click-retry-row", "failed");
    await onTask(s, async ({ page, changing, errors }) => {
      await toDashboard(page);
      const retry = page.getByRole("button", { name: /^Retry/ });
      await retry.waitFor();
      await shot(page, "row-retry");
      // The second click of a double click gives no second command.
      await retry.dblclick();
      await page.getByText("Nothing waiting on you").waitFor();
      expect(changing).toEqual([`POST ${TASK_ACT_PATH}/retry`]);
      expect(errors).toEqual([]);
      await shot(page, "row-retried");
    });
    expect(await logged(s, "task.retried")).toEqual([
      expect.objectContaining({ channel: "control-room", actor: SAM }),
    ]);
  });

  it("a card whose only failed task was marked resolved counts none, as the list its count leads to", async () => {
    const s = await scratchTask("click-counts", "failed");
    await onTask(s, async ({ page, errors }) => {
      await toDashboard(page);
      const count = (of: string) => page.getByRole("link", { name: of });
      await count("Failed 1").waitFor();
      const done = await cli(["resolve", s.taskId, "--note", "by hand"], {
        home: s.home,
        env: PERSON,
      });
      expect(done.code, done.err).toBe(0);
      await count("Failed 0").click();
      await page.getByText("No task has failed").waitFor();
      expect(new URL(page.url()).search).toBe("?status=failed");
      await page.goBack();
      await count("Completed · 7 days 1").click();
      await page.getByText("Finished by hand").first().waitFor();
      expect(errors).toEqual([]);
    });
  });

  it("a server that only reads shows the command, and sends nothing", async () => {
    const s = await scratchTask("click-read-only", "older");
    await onTask(
      s,
      async ({ page, changing }) => {
        await page.getByRole("button", { name: MOVE }).click();
        await expect
          .poll(() => page.locator("body").innerText())
          .toContain(`ofs accept ${s.taskId}`);
        expect(await page.locator("body").innerText()).toContain("--read-only");
        await shot(page, "read-only");
        expect(changing).toEqual([]);
      },
      true,
    );
    expect(await logged(s, "factory.accepted")).toEqual([]);
  });
});
