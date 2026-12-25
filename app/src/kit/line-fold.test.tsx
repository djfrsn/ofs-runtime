/** A list in one line: what opens it, what does not, and that closing a long one leaves its reader in place. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { FoldEnd, LineFold } from "./line-fold.tsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const opener = () => screen.getByRole("button", { name: "Notes" });
const isOpen = () => opener().getAttribute("aria-expanded") === "true";

const notes = (props: { open?: boolean; waits?: boolean } = {}) => (
  <LineFold
    title="Notes"
    says={
      <>
        <span>2 of them</span>
        <FoldEnd>
          <a href="#elsewhere">elsewhere</a>
        </FoldEnd>
      </>
    }
    {...props}
  >
    <p>The first note.</p>
  </LineFold>
);

test("closed, it is a line that says what is in it, and holds nothing else", () => {
  render(notes());
  expect(isOpen()).toBe(false);
  expect(screen.queryByText("The first note.")).toBeNull();
  const said = opener().getAttribute("aria-describedby") ?? "";
  expect(document.getElementById(said)?.textContent).toContain("2 of them");
});

test("a press anywhere on the line opens it and closes it again", () => {
  render(notes());
  fireEvent.click(screen.getByText("2 of them"));
  expect(isOpen()).toBe(true);
  expect(screen.getByText("The first note.")).toBeDefined();
  fireEvent.click(opener());
  expect(isOpen()).toBe(false);
});

test("a link on the line leads where it says and opens nothing", () => {
  render(notes());
  fireEvent.click(screen.getByText("elsewhere"));
  expect(isOpen()).toBe(false);
});

test("what is not known yet does not open", () => {
  render(notes({ waits: true }));
  fireEvent.click(opener());
  expect(isOpen()).toBe(false);
  expect(opener().getAttribute("aria-disabled")).toBe("true");
});

test("a short list has no second way to close it", () => {
  render(notes({ open: true }));
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

test("a long list closes from its end, and what is under it stays where it was", () => {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(900);
  const { container } = render(
    <div style={{ overflowY: "auto" }}>{notes({ open: true })}</div>,
  );
  const scroller = container.firstElementChild;
  if (!(scroller instanceof HTMLElement)) throw new Error("no scroller");
  vi.spyOn(scroller, "scrollHeight", "get").mockReturnValue(2000);
  vi.spyOn(scroller, "clientHeight", "get").mockReturnValue(500);
  const scrollBy = vi.spyOn(scroller, "scrollBy").mockReturnValue();
  // The fold ends 900 lower while it is open.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, 100, isOpen() ? 1000 : 100),
  );
  fireEvent.click(
    screen.getByRole("button", { name: /^Close Notes, from its end/ }),
  );
  expect(isOpen()).toBe(false);
  expect(scrollBy).toHaveBeenCalledWith({ top: -900, behavior: "instant" });
  expect(document.activeElement).toBe(opener());
});
