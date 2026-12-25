/** What a task is called in a list: its title, its ticket, and the whole of what is cut. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { titledOf, titleLine } from "../data/title.ts";
import { MatchRows } from "./match-rows.tsx";
import { STANDS_IN, type Titled, TitleLink } from "./title.tsx";

const draw = (of: Titled) => {
  render(<TitleLink of={of} href="/tasks/t-1" className="made-up" />);
  return screen.getByRole("link");
};

/** The test DOM lays nothing out: a text is given the width it takes, and its place's. */
const wide = (text: number, place: number) => {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(text);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(place);
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("a title has its ticket after it, and one without a ticket has nothing in its place", () => {
  const link = draw({ text: "Round prices", ticket: "SHOP-7" });
  expect(link.textContent).toBe("Round prices SHOP-7");
  expect(link.querySelector("code")?.textContent).toBe("SHOP-7");
  cleanup();
  const bare = draw({ text: "Round prices" });
  expect(bare.textContent).toBe("Round prices");
  expect(bare.querySelector("code")).toBeNull();
});

test("what stands in for a title is marked, and its link is described as that at the focus and not in its text", async () => {
  const link = draw({ text: "After a restart the", standIn: true });
  expect(link.querySelector("[data-stand-in]")).not.toBeNull();
  expect(link.textContent).toBe("After a restart the");
  act(() => link.focus());
  const tip = await screen.findByRole("tooltip");
  expect(tip.textContent).toBe(`After a restart the\n${STANDS_IN}`);
  expect(link.getAttribute("aria-describedby")).toBe(tip.id);
  cleanup();
  expect(
    draw({ text: "Round prices" }).querySelector("[data-stand-in]"),
  ).toBeNull();
});

test("a title that is cut is whole while the focus is on it, until Escape", async () => {
  wide(400, 200);
  const link = draw({ text: "Round prices the same way", ticket: "SHOP-7" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  act(() => link.focus());
  const tip = await screen.findByRole("tooltip");
  expect(tip.textContent).toBe("Round prices the same way");
  fireEvent.keyDown(document.body, { key: "Escape" });
  await expect.poll(() => screen.queryByRole("tooltip")).toBeNull();
});

test("the narrow card of a task that looks finished has the whole of a cut title at the focus", async () => {
  wide(400, 200);
  const text = "Round prices the same way";
  render(
    <MatchRows
      title="Looks finished"
      now="2026-01-15T12:00:00.000Z"
      narrow
      items={[
        {
          id: "t-1",
          to: { kind: "inside", path: "/tasks/t-1" },
          text,
          code: "7c03e9a",
          on: "main",
          percent: 98,
          at: "2026-01-12T12:00:00.000Z",
        },
      ]}
    />,
  );
  act(() => screen.getByRole("link").focus());
  expect((await screen.findByRole("tooltip")).textContent).toBe(text);
});

test("a title that is all there says nothing twice", async () => {
  wide(200, 200);
  const link = draw({ text: "Round prices" });
  act(() => link.focus());
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(screen.queryByRole("tooltip")).toBeNull();
});

test("a task is called by its title, else by the start of its request, else by its id", () => {
  const task = { id: "t-1", ticket: "SHOP-7", title: "Prices differ." };
  expect(titledOf({ ...task, name: "Round prices" })).toEqual({
    text: "Round prices",
    ticket: "SHOP-7",
  });
  expect(titledOf({ ...task, name: "Prices differ", standIn: true })).toEqual({
    text: "Prices differ",
    ticket: "SHOP-7",
    standIn: true,
  });
  expect(titledOf(task)).toEqual({
    text: "Prices differ.",
    ticket: "SHOP-7",
    standIn: true,
  });
  expect(titledOf({ id: "t-1" })).toEqual({ text: "t-1" });
  expect(titleLine(titledOf({ ...task, name: "Round prices" }))).toBe(
    "Round prices · SHOP-7",
  );
  expect(titleLine({ text: "Round prices" })).toBe("Round prices");
  expect(titleLine(titledOf(task))).toBe(
    "Prices differ. · no title yet · SHOP-7",
  );
});
