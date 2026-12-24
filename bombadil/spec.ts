/**
 * What must always hold on the control room's page, for Bombadil 0.9.0 (README.md in this folder).
 * Bombadil itself provides the modules imported from `@antithesishq/bombadil`: nothing is installed.
 * Every export is either a property or an action generator.
 */
import { always, eventually, now } from "@antithesishq/bombadil";
import {
  actions,
  extract,
  registerCustomAction,
  weighted,
} from "@antithesishq/bombadil/browser";
import { probe } from "./probe.ts";
import { defaultActions } from "@antithesishq/bombadil/browser/defaults";
export {
  noConsoleErrors,
  noHttpErrorCodes,
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults";

const page = extract((state) => probe(state.document, state.window));

// The title is drawn with every page, so an empty page area is a throw that took the frame with it.
export const neverStaysBlank = always(
  now(() => page.current.blank).implies(
    eventually(() => !page.current.blank).within(5, "seconds"),
  ),
);
export const loadingEnds = always(
  now(() => page.current.loading).implies(
    eventually(() => !page.current.loading).within(5, "seconds"),
  ),
);
export const noErrorBox = always(() => page.current.errors.length === 0);
// One pixel is allowed, as in test/browser/next/phone-width.test.ts.
export const noSidewaysScroll = always(() => page.current.sideways <= 1);
export const feedComesBack = always(
  now(() => !page.current.live).implies(
    eventually(() => page.current.live).within(10, "seconds"),
  ),
);
// The marked entry of the sidebar is the page in the address. None is marked while the factory's
// pages are folded away, or where the address names no page.
const UNDER = new Map([
  ["inbox", "tasks"],
  ["all-tasks", "dashboard"],
]);
const navFollows = () => {
  const { path, activeNav } = page.current;
  if (activeNav === null) return true;
  const [factory, name = "dashboard", ...rest] = path.split("/").slice(1);
  const want = name === "views" ? ["views", ...rest] : [UNDER.get(name) ?? name];
  return activeNav === `/${[factory, ...want].join("/")}`;
};
export const navMatchesAddress = always(
  now(() => !navFollows()).implies(eventually(navFollows).within(2, "seconds")),
);
// "(N)" counts the open gates of every factory: the sum of what the sidebar says at their heads.
export const titleCountsTheGates = always(
  now(() => page.current.navCount > 0).implies(
    eventually(
      () =>
        parseInt(/^\((\d+)\+?\)/.exec(page.current.title)?.[1] ?? "0", 10) >=
        Math.min(99, page.current.navCount),
    ).within(2, "seconds"),
  ),
);

// The default actions type only into text, email, number and textarea fields; a list of the page
// is searched in an <input type="search">.
const search = registerCustomAction(
  "search",
  async (document, _window, text: string) => {
    const input = document.querySelector<HTMLInputElement>(
      'input[type="search"]',
    );
    if (!input) return;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  },
);
const searchable = extract(
  (state) => state.document.querySelector('input[type="search"]') !== null,
);
const searches = actions(() =>
  searchable.current
    ? ["", "t-", "%", "<b>", "\\", "gate"].map((t) => search(t))
    : [],
);
// Searches have a low weight, so that most steps are the defaults.
export const everything = weighted([
  [10, defaultActions],
  [1, searches],
]);
