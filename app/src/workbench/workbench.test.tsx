/** What the workbench draws and does, without a browser; its look and axe: `test/browser/next/`. */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";
import { COLOUR_TOKENS } from "../../../src/app/server/colour-tokens.ts";
import { asHex } from "./colours.tsx";
import { inOrder, SECTIONS } from "./sections.ts";
import { Workbench } from "./workbench.tsx";

function open(section: string | null = null) {
  onTestFinished(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-mode");
  });
  render(
    <Workbench openStorage={() => window.localStorage} section={section} />,
  );
}

const tokensIn = (region: string) =>
  [
    ...screen
      .getByRole("region", { name: region })
      .querySelectorAll("[data-token]"),
  ].map((element) => element.getAttribute("data-token"));

/** How a colour is used on each surface it is drawn on. */
const usesOf = (token: string) =>
  [...document.querySelectorAll(`[data-token="${token}"] .bench-surface`)].map(
    (element) => element.getAttribute("data-use"),
  );

/** The style of the box that a motion token moves. */
const runner = (token: string) =>
  document
    .querySelector(`[data-token="${token}"] .bench-runner`)
    ?.getAttribute("style");

test("every colour is drawn once, on the surfaces the pair list allows", () => {
  // React reports a key used twice, as for a colour that is both text and a mark on a surface.
  const reported = vi.spyOn(console, "error").mockReturnValue();
  onTestFinished(() => reported.mockRestore());
  open();
  expect(reported.mock.calls).toEqual([]);
  expect(tokensIn("Colours")).toEqual([...COLOUR_TOKENS]);
  expect(new Set(usesOf("ink-400"))).toEqual(new Set(["text"]));
  expect(new Set(usesOf("ink-300"))).toEqual(new Set(["mark"]));
  expect(usesOf("line-hairline")).toEqual(["mark"]);
  expect(usesOf("surface-card")).toEqual([]);
});

test("each other group is drawn", () => {
  open();
  const counts = ["Type", "Space", "Radius", "Shadow", "Size", "Motion"].map(
    (region) => tokensIn(region).length,
  );
  expect(counts).toEqual([26, 6, 6, 6, 8, 6]);
});

/** The addresses the navigation marks as this page. */
/** A section of a test, with a place in the list or without one. */
const made = (id: string, order?: number) => ({
  id,
  title: id,
  states: [],
  ...(order !== undefined && { order }),
});

test("the sections stand by their order and then by their id, and no two share an id", () => {
  const sorted = inOrder([
    made("b"),
    made("z", 20),
    made("a"),
    made("y", 20),
    made("m", 10),
  ]);
  expect(sorted.map(({ id }) => id)).toEqual(["m", "y", "z", "a", "b"]);
  const ids = SECTIONS.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  // The first of the list and the last with a place of its own, and between the frame and the
  // parts after it the pages that are built, together, by their ids.
  expect(ids[0]).toBe("button");
  expect(ids.indexOf("inspector")).toBeGreaterThan(ids.indexOf("state-tabs"));
  const pages = ids.slice(ids.indexOf("shell") + 1, ids.indexOf("state-tabs"));
  expect(pages).toEqual(pages.toSorted());
  expect(pages).toContain("dashboard");
});

const marked = () =>
  within(screen.getByRole("navigation", { name: "Sections" }))
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.getAttribute("href"));

/** The states drawn on a surface, each a labelled group. */
const drawnOn = (surface: string) => [
  ...document.querySelectorAll(`[data-surface="${surface}"] > .bench-state`),
];

test.each(SECTIONS)(
  "$title is drawn alone in each of its states, its link marked, and React reports nothing",
  async ({ id, title, states, on = ["window", "card"] }) => {
    // React reports two parts of one key, and an attribute it does not know.
    const reported = vi.spyOn(console, "error").mockReturnValue();
    onTestFinished(() => reported.mockRestore());
    // The test DOM lays nothing out, and a list in view of no height draws no rows.
    for (const side of ["clientHeight", "offsetHeight"] as const) {
      const height = vi
        .spyOn(HTMLElement.prototype, side, "get")
        .mockReturnValue(360);
      onTestFinished(() => height.mockRestore());
    }
    // Nor does it load the tokens, and a list whose rows have no height draws every one of them.
    const { style } = document.documentElement;
    style.setProperty("--ofs-size-row", "36px");
    style.setProperty("--ofs-size-long-row", "48px");
    style.setProperty("--ofs-size-long-row-two", "58px");
    onTestFinished(() => document.documentElement.removeAttribute("style"));
    open(id);
    expect(reported.mock.calls).toEqual([]);
    expect(screen.getByRole("region", { name: title })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Colours" })).toBeNull();
    expect(marked()).toEqual([`/workbench?section=${id}`]);
    const names = states.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect(document.querySelectorAll("[data-surface]")).toHaveLength(on.length);
    for (const surface of on) {
      const drawn = drawnOn(surface);
      expect(drawn.map((one) => one.getAttribute("aria-label"))).toEqual(
        states
          .filter(({ only = surface }) => only === surface)
          .map(({ name }) => name),
      );
    }
    // Only a state with nothing to draw, or an icon's, may be without words. A toast comes after
    // the page.
    const bare = () =>
      on
        .flatMap(drawnOn)
        .filter((one) => one.lastElementChild?.textContent === "")
        .map((one) => one.getAttribute("aria-label") ?? "")
        .filter((name) => !/empty$|^No text$|^icon/i.test(name));
    await expect.poll(bare).toEqual([]);
  },
);

/** What stands beside each mark of a state. */
const markWords = () =>
  [...document.querySelectorAll(".bench-component .kit-mark")].map((mark) =>
    mark.parentElement?.textContent?.trim(),
  );

// A state is never its colour alone.
test.each([
  "key-value",
  "stat",
  "table",
  "timeline",
  "chart",
  "filter",
  "pill",
  "toast",
  "data-state",
  "button",
])("%s: every mark of a state stands beside its word", async (section) => {
  // As above: a list in view of no height draws no rows.
  for (const side of ["clientHeight", "offsetHeight"] as const) {
    const height = vi
      .spyOn(HTMLElement.prototype, side, "get")
      .mockReturnValue(360);
    onTestFinished(() => height.mockRestore());
  }
  const { style } = document.documentElement;
  style.setProperty("--ofs-size-row", "36px");
  onTestFinished(() => document.documentElement.removeAttribute("style"));
  open(section);
  await expect.poll(() => markWords().length).toBeGreaterThan(0);
  expect(markWords().filter((word) => !word)).toEqual([]);
});

test("a section that does not exist is said so", () => {
  open("none");
  expect(screen.getByText(/There is no section “none”/)).toBeTruthy();
  expect(marked()).toEqual([]);
});

test("the mode is chosen here", () => {
  open();
  const modes = screen.getByRole("group", { name: "Mode" });
  const dark = within(modes).getByRole("button", { name: "dark" });
  fireEvent.click(dark);
  expect(dark.getAttribute("aria-pressed")).toBe("true");
  expect(document.documentElement.getAttribute("data-mode")).toBe("dark");
});

test("a click plays a motion token, and a second one ends the pulse", () => {
  open();
  expect(runner("duration-panel")).toContain("none");
  fireEvent.click(screen.getByRole("button", { name: "Play duration-panel" }));
  expect(runner("duration-panel")).toContain("--ofs-duration-panel");
  const pulse = screen.getByRole("button", { name: "Play animation-pulse" });
  fireEvent.click(pulse);
  expect(runner("animation-pulse")).toContain("--ofs-animation-pulse");
  fireEvent.click(pulse);
  expect(runner("animation-pulse")).toContain("none");
});

test("a computed colour is shown as #rrggbb", () => {
  expect(asHex("rgb(28, 104, 247)")).toBe("#1c68f7");
  expect(asHex("rgba(0, 0, 0, 0.5)")).toBe("rgba(0, 0, 0, 0.5)");
});
