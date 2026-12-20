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

// React has no error boundary here, so one throw in a view empties the whole page.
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
// One pixel is allowed, as in test/browser/app/access.test.ts.
export const noSidewaysScroll = always(() => page.current.sideways <= 1);
export const feedComesBack = always(
  now(() => !page.current.live).implies(
    eventually(() => page.current.live).within(10, "seconds"),
  ),
);
// The marked navigation entry is the view in the address.
const navFollows = () => {
  const { path, activeNav } = page.current;
  if (path === "/kit" || activeNav === null)
    return path === "/kit" || page.current.blank;
  const want =
    path === "/"
      ? "#/"
      : path.startsWith("/task")
        ? "#/tasks"
        : `#/${path.split("/")[1]}`;
  return activeNav === want;
};
export const navMatchesAddress = always(
  now(() => !navFollows()).implies(eventually(navFollows).within(2, "seconds")),
);
// "(N)" counts open gates and failed tasks, so it is never less than the badge on Inbox.
export const titleCountsTheGates = always(
  now(() => page.current.navCount > 0).implies(
    eventually(
      () =>
        parseInt(/^\((\d+)\)/.exec(page.current.title)?.[1] ?? "0", 10) >=
        page.current.navCount,
    ).within(2, "seconds"),
  ),
);

// The default actions never operate a <select>, and type only into text, email, number and
// textarea fields; the page's filters are <select> and <input type="search">.
const choose = registerCustomAction(
  "choose",
  async (document, _window, at: number, option: number) => {
    const selects = [...document.querySelectorAll<HTMLSelectElement>("select")];
    const select = selects[at % Math.max(1, selects.length)];
    if (!select || select.options.length === 0) return;
    select.value = select.options[option % select.options.length]!.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  },
);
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
const controls = extract((state) => ({
  selects: state.document.querySelectorAll("select").length,
  search: state.document.querySelector('input[type="search"]') !== null,
}));
const filters = actions(() => [
  ...Array.from({ length: controls.current.selects }, (_, at) =>
    [0, 1, 2, 3].map((o) => choose(at, o)),
  ).flat(),
  ...(controls.current.search
    ? ["", "t-", "%", "<b>", "\\", "gate"].map((t) => search(t))
    : []),
]);
// The filters have a low weight: exported beside the defaults, they took 47% of the steps.
export const everything = weighted([
  [10, defaultActions],
  [1, filters],
]);
