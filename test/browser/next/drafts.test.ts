/**
 * What a person typed and did not send, over a real reload in a real browser: in New task over the
 * fixture home, in the message box and the note of a gate on a task's page over the made-up server,
 * and in the kit's own fields. Every test ends by checking that every request was a GET
 * (`shell-support.ts`): a draft is the browser's alone.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { fill } from "./new-task-states.js";
import { servedShell } from "./shell-support.js";
import { servedSections } from "./support.js";

const { on, factory } = servedShell();
const onSection = servedSections();

const PREFIX = "ofs-app-draft:";
const names = (page: Page) =>
  page.evaluate<string[]>("Object.keys(localStorage).sort()");
const drafts = async (page: Page) =>
  (await names(page)).filter((name) => name.startsWith(PREFIX));

describe("what is typed and not sent, after a reload", () => {
  it("New task has every field again, and the request has the focus with the caret after its words", async () => {
    const id = factory("storefront");
    await on(`/${id}/new-task`, async (page) => {
      const field = (label: string) =>
        page.getByRole("main").getByLabel(label, { exact: true });
      await field("Request").waitFor();
      const focused = () =>
        page.evaluate<string>("document.activeElement.labels?.[0]?.innerText");
      expect(await focused()).toBe("Request");
      const typed = {
        Request: "Fix the login\non a phone",
        Ticket: "X-login",
        Name: "Login",
        Criteria: "1. It opens",
      };
      for (const [label, text] of Object.entries(typed))
        await fill(page, label, text);
      // At once: what waited to be written is written as the page goes.
      await page.reload();
      for (const [label, text] of Object.entries(typed))
        await expect.poll(() => field(label).inputValue()).toBe(text);
      expect(await focused()).toBe("Request");
      await page.keyboard.type("!");
      expect(await field("Request").inputValue()).toBe(`${typed.Request}!`);
      const own = await drafts(page);
      expect(own).toHaveLength(4);
      for (const name of own)
        expect(name.startsWith(`${PREFIX}new-task:${id}:`)).toBe(true);
      // Emptied by hand, a field keeps nothing.
      for (const label of ["Ticket", "Name", "Criteria", "Request"])
        await fill(page, label, "");
      expect(await drafts(page)).toEqual([]);
    });
  });

  it.each([
    ["running-person", /^Message to/, ":t-run1:say:implement-worker"],
    ["waiting", /^Note to/, ":g-ship1:note"],
  ])("a task in the state %s has its words again", async (state, name, end) => {
    await on(`/workbench/shell?state=task/${state}`, async (page) => {
      const field = page.getByRole("textbox", { name });
      await field.waitFor();
      await field.fill("half a sentence");
      await page.reload();
      await field.waitFor();
      expect(await field.inputValue()).toBe("half a sentence");
      const own = await drafts(page);
      expect(own).toHaveLength(1);
      expect(own[0]).toMatch(new RegExp(`${end}$`));
    });
  });

  it.each(["field", "composer"])(
    "the state of the section %s that keeps its draft does, and no other",
    async (section) => {
      await onSection(section, async (page) => {
        const fields = page
          .getByRole("group", { name: /, keeps its draft$/ })
          .getByRole("textbox");
        const other = page
          .getByRole("group", { name: /, empty$/ })
          .getByRole("textbox")
          .first();
        await fields.first().waitFor();
        const count = await fields.count();
        for (let at = 0; at < count; at += 1)
          await fields.nth(at).fill(`words ${at}`);
        await other.fill("not kept");
        await page.reload();
        await fields.first().waitFor();
        for (let at = 0; at < count; at += 1)
          expect(await fields.nth(at).inputValue()).toBe(`words ${at}`);
        expect(await other.inputValue()).toBe("");
      });
    },
  );
});
