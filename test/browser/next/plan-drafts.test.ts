// @module-tag ordinary
/**
 * A draft read, tidied and committed in a real browser, on the real server over a scratch home: a
 * long task on a narrow screen, what an agent changes under a reader, the drag, the commit and its
 * Undo, and the whole way with the keyboard. What was done is read back from the queue. What the
 * page says: `app/src/plans/drafts.test.tsx`; its states and sizes: `sections-tasks.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftedIn } from "../../app/queue-helpers.js";
import { useTemp } from "../../runtime/helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");
const temp = useTemp();

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

type Drafted = Awaited<ReturnType<typeof draftedIn>>;

/** The page of the draft, and the queue behind it. */
async function onDraft(
  body: (page: Page, queue: Drafted, dir: string) => Promise<void>,
  {
    width = 1280,
    before,
  }: {
    readonly width?: number;
    /** What the agent writes before the page is opened. */
    readonly before?: (queue: Drafted, dir: string) => Promise<void>;
  } = {},
) {
  const dir = temp("plan-drafts");
  const queue = await draftedIn(dir, { webRoot: PAGE });
  await before?.(queue, dir);
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (said) => {
      if (said.type() === "error") errors.push(said.text());
    });
    page.on("pageerror", ({ message }) => errors.push(message));
    await page.goto(
      `${queue.r.origin}/${queue.factory}/tasks?tab=drafts&draft=${queue.id}`,
    );
    await row(page, "X-a").waitFor();
    await body(page, queue, dir);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
/** The row of a task, on either tab. */
const row = (page: Page, key: string) =>
  page.locator(`main [data-opens="${key}"]`);
/** The window that is open; a toast has the same role. */
const task = (page: Page) => page.locator("[role=dialog]:not(.kit-toast)");

/** What has the focus, by its name or its words. */
const focused = (page: Page) =>
  page.evaluate<string>(
    "document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? ''",
  );

const main = async (queue: Drafted) =>
  (await queue.read()).lanes.find(({ name }) => name === "Main")?.tasks;

/** What of the window reaches past the side of the screen, and whether the window scrolls sideways. */
const PAST = `[...document.querySelectorAll("[role=dialog] *")]
  .filter((e) => !e.matches(".kit-spoken") && (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1))
  .concat([...document.querySelectorAll(".kit-big-body")].filter((e) => e.scrollWidth > e.clientWidth))
  .map((e) => e.getAttribute("class") || e.tagName)`;

const PARTS = Array.from(
  { length: 12 },
  (_, at) =>
    `## Part ${at + 1}\n\n${"A note opens where it was left. ".repeat(24)}`,
);
const CRITERIA = Array.from(
  { length: 11 },
  (_, at) => `Given note ${at + 1}, when it is opened, then it shows its text`,
);

/** The agent writes a long request, with `lead` in front of it, and eleven criteria. */
async function writeLong(queue: Drafted, dir: string, lead = "") {
  const request = join(dir, "request.md");
  const criteria = join(dir, "criteria.txt");
  writeFileSync(request, `${lead}${PARTS.join("\n\n")}`);
  writeFileSync(criteria, CRITERIA.join("\n"));
  await queue.agent(
    "set",
    "X-a",
    "--request-file",
    request,
    "--criteria",
    criteria,
  );
}

describe("a task of a draft in its window", () => {
  it("AC3, AC4: is read in full at 360 px, and what an agent writes meanwhile moves nothing that is read", async () => {
    expect(PARTS.join("\n\n").length).toBeGreaterThan(8000);
    await onDraft(
      async (page, queue, dir) => {
        await row(page, "X-a").click();
        const last = task(page).getByText("Given note 11,");
        await last.scrollIntoViewIfNeeded();
        expect(await last.isVisible()).toBe(true);
        expect(await page.evaluate(PAST)).toEqual([]);

        const heading = task(page).getByRole("heading", { name: "Part 7" });
        await heading.evaluate((e) => e.scrollIntoView({ block: "center" }));
        const top = async () => (await heading.boundingBox())?.y ?? Number.NaN;
        const before = await top();
        await writeLong(queue, dir, `${"New words in front. ".repeat(60)}\n\n`);
        await task(page).getByText("New words in front.").first().waitFor();
        expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);

        const file = task(page).getByRole("button", { name: /^page\.html/ });
        await file.click();
        await task(page).frameLocator("iframe").getByText("Fast").waitFor();
        await button(page, "Task X-a").click();
        await file.waitFor();
        await expect.poll(() => focused(page)).toMatch(/page\.html/);
      },
      { width: 360, before: writeLong },
    );
  });
});

describe("a draft tidied and committed", () => {
  it("AC6: is dragged, stands in the queue as the dialog listed it, and Undo brings it back", async () => {
    await onDraft(async (page, queue) => {
      const grip = await button(page, "Move Task X-c").boundingBox();
      const first = await row(page, "X-a").boundingBox();
      if (grip === null || first === null) throw new Error("not on the page");
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(first.x + 40, first.y + 20, { steps: 5 });
      await page.mouse.move(first.x + 40, first.y - 4, { steps: 5 });
      await page.mouse.up();
      await expect
        .poll(async () => (await queue.read()).drafts[0]?.tasks)
        .toEqual(["X-c", "X-a", "X-b"]);

      await button(page, "Commit").click();
      const seats = task(page).getByRole("listitem");
      await task(page).getByRole("radio", { name: "Front" }).click();
      await expect
        .poll(() => seats.allInnerTexts())
        .toEqual([
          expect.stringMatching(/^X-2\s+Comes along$/),
          expect.stringMatching(/^Search\s+3$/),
          "X-1",
        ]);
      await button(page, "Commit").last().click();
      await expect.poll(() => page.url()).toContain("tab=plans");
      expect(await main(queue)).toEqual(["X-2", "X-c", "X-a", "X-b", "X-1"]);
      expect((await queue.read()).drafts).toEqual([]);
      await expect.poll(() => focused(page)).toContain("Task X-c");

      // The Undo of the drag may still be there beside it.
      await page
        .getByRole("dialog", { name: "Committed 3 tasks" })
        .getByRole("button", { name: "Undo" })
        .click();
      await expect.poll(() => page.url()).toContain(`draft=${queue.id}`);
      await row(page, "X-c").waitFor();
      expect(await main(queue)).toEqual(["X-1", "X-2"]);
    });
  });

  it("AC8: is moved, read, removed from, brought back and committed with the keyboard", async () => {
    await onDraft(async (page, queue) => {
      const order = async () => (await queue.read()).drafts[0]?.tasks;
      await button(page, "Move Task X-c").focus();
      await page.keyboard.press("Alt+ArrowUp");
      await expect.poll(order).toEqual(["X-a", "X-c", "X-b"]);
      await expect.poll(() => focused(page)).toBe("Move Task X-c");
      await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name: "Move to end" }).waitFor();
      // The menu takes the focus a moment after it is drawn.
      await expect
        .poll(() => page.evaluate("document.activeElement?.role"))
        .toMatch(/^menu/);
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await expect.poll(order).toEqual(["X-a", "X-b", "X-c"]);
      await expect.poll(() => focused(page)).toBe("Move Task X-c");

      await row(page, "X-b").focus();
      await page.keyboard.press("Enter");
      await task(page).waitFor();
      await expect.poll(() => focused(page)).toBe("Contents");
      await page.keyboard.press("Escape");
      await task(page).waitFor({ state: "detached" });
      expect(await focused(page)).toContain("Task X-b");

      await page.keyboard.press("Enter");
      await button(page, "Remove").focus();
      await page.keyboard.press("Enter");
      await task(page).waitFor({ state: "detached" });
      await expect
        .poll(
          async () =>
            (await queue.read()).tasks.find(({ key }) => key === "X-b")
              ?.removed,
        )
        .toBe(true);
      await expect.poll(() => focused(page)).toContain("Task X-b");
      await page.keyboard.press("Enter");
      await button(page, "Restore task").focus();
      await page.keyboard.press("Enter");
      await expect
        .poll(
          async () =>
            (await queue.read()).tasks.find(({ key }) => key === "X-b")
              ?.removed ?? false,
        )
        .toBe(false);
      await page.keyboard.press("Escape");
      await task(page).waitFor({ state: "detached" });

      await button(page, "Commit").focus();
      await page.keyboard.press("Enter");
      await task(page).getByRole("listitem").first().waitFor();
      await button(page, "Commit").last().focus();
      await page.keyboard.press("Enter");
      await expect
        .poll(() => main(queue))
        .toEqual(["X-1", "X-2", "X-a", "X-b", "X-c"]);
    });
  });
});
