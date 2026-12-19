/**
 * Shared setup of the browser tests of the new page (`ui/`, built into `dist/ui/app`): the same
 * fixture home, server and strict page as the old page's tests, over the new page's folder.
 */
import { expect } from "vitest";
import { setup, type Setup, type Watched } from "../helpers.js";

/** The fixture home served with the new page; `themeFile` is a person's own theme (`--theme`). */
export async function setupApp(
  options: { themeFile?: string } = {},
): Promise<Setup> {
  return setup({ page: "app", ...options });
}

/** Opens a hash route on a strict page and waits until text of the view is on the page. */
export async function open(
  s: Setup,
  w: Watched,
  route: string,
  ready: string,
): Promise<void> {
  await w.page.goto(`${s.base}/${route}`);
  await w.page
    .getByText(ready, { exact: false })
    .first()
    .waitFor({ timeout: 20_000 });
}

/**
 * The text of the view, off-screen parts included (the task timeline skips rendering groups that
 * are off screen, and `innerText` leaves those out).
 */
export async function mainText(w: Watched): Promise<string> {
  return (await w.page.locator("main").textContent()) ?? "";
}

/** Nothing left the origin, nothing was logged as an error, no dialog opened, no policy broke. */
export async function expectClean(w: Watched): Promise<void> {
  expect(w.outside, "requests to another origin").toEqual([]);
  expect(w.consoleErrors, "console errors").toEqual([]);
  expect(w.dialogs, "dialogs").toEqual([]);
  expect(await w.csp(), "CSP violations").toEqual([]);
}
