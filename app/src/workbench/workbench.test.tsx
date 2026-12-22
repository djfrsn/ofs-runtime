/** What the workbench draws and does, without a browser; its look and axe: `test/browser/next/`. */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";
import { COLOUR_TOKENS } from "../../../src/app/server/colour-tokens.ts";
import { asHex } from "./colours.tsx";
import { SECTIONS } from "./sections.tsx";
import { Workbench } from "./workbench.tsx";

function open() {
  onTestFinished(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-mode");
  });
  render(<Workbench openStorage={() => window.localStorage} />);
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
  expect(counts).toEqual([15, 6, 5, 4, 7, 6]);
});

test.each(SECTIONS)(
  "the section of $title is drawn alone, its link marked, and React reports nothing",
  ({ id, title }) => {
    const reported = vi.spyOn(console, "error").mockReturnValue();
    onTestFinished(() => reported.mockRestore());
    render(<Workbench openStorage={() => window.localStorage} section={id} />);
    const section = screen.getByRole("region", { name: title });
    expect(section.querySelectorAll(".bench-state").length).toBeGreaterThan(1);
    expect(screen.queryByRole("region", { name: "Colours" })).toBeNull();
    const link = document.querySelector('[aria-current="page"]');
    expect(link?.getAttribute("href")).toBe(`/workbench?section=${id}`);
    expect(reported.mock.calls).toEqual([]);
  },
);

test("a section that does not exist is said so", () => {
  render(<Workbench openStorage={() => window.localStorage} section="none" />);
  expect(screen.getByText(/There is no section “none”/)).toBeTruthy();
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
