/**
 * What a person typed in New task and did not send, over a real reload in a real browser over the
 * fixture home. The test ends by checking that every request was a GET (`shell-support.ts`): a
 * draft is the browser's alone. Which fields keep a draft, and when it goes, is in
 * `app/src/kit/draft.test.tsx` and the pages' own tests.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { fill } from "./new-task-states.js";
import { servedShell } from "./shell-support.js";

const { on, factory } = servedShell();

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
      expect(own).toHaveLength(Object.keys(typed).length);
      for (const name of own)
        expect(name.startsWith(`${PREFIX}new-task:${id}:`)).toBe(true);
      // Emptied by hand, a field keeps nothing.
      for (const label of ["Ticket", "Name", "Criteria", "Request"])
        await fill(page, label, "");
      expect(await drafts(page)).toEqual([]);
    });
  });
});
