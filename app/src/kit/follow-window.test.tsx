/**
 * The window on a list that grows, with made-up heights: a row is 100 high unless a test makes the
 * last one higher, and the window 300. How
 * it looks and scrolls in a real browser: `test/browser/next/task-window.test.ts`.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FollowWindow } from "./follow-window.tsx";

const ROW = 100;
const HIGH = 300;
let reduced = false;
/** How high the last row is. */
let last = ROW;
/** Tells the window that it, or what is in it, has another height. */
let resize = () => {};

const stub = (name: "scrollHeight" | "clientHeight", get: () => number) =>
  vi.spyOn(HTMLElement.prototype, name, "get").mockImplementation(get);

beforeEach(() => {
  reduced = false;
  last = ROW;
  stub("clientHeight", () => HIGH);
  stub(
    "scrollHeight",
    () => (document.querySelectorAll("li").length - 1) * ROW + last,
  );
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const rows = [...document.querySelectorAll("li")];
      const at = rows.findIndex((row) => row === this);
      if (at < 0) return new DOMRect(0, 0, 9, HIGH);
      const high = at === rows.length - 1 ? last : ROW;
      return new DOMRect(0, at * ROW - area().scrollTop, 9, high);
    },
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(told: () => void) {
        resize = () => act(told);
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const rowsOf = (count: number) =>
  Array.from({ length: count }, (_, at) => `row ${at + 1}`);

/** The list with so many rows, whose words say what it was told to show. */
const listOf = (count: number, shows = "now") => (
  <FollowWindow
    label="Timeline"
    rows={rowsOf(count)}
    shows={shows}
    turned={undefined}
  >
    {(shown) => (
      <ol>
        {rowsOf(count).map((row) => (
          <li key={row}>
            {row} {shown}
          </li>
        ))}
      </ol>
    )}
  </FollowWindow>
);

const area = () => screen.getByRole("region", { name: "Timeline" });
const button = () => screen.queryByRole("button");
const scrollTo = (top: number) => {
  area().scrollTop = top;
  fireEvent.scroll(area());
};

test("it opens at the newest row and follows it, without a button", () => {
  const { rerender } = render(listOf(10));
  expect(area().scrollTop).toBe(700);
  scrollTo(700);
  rerender(listOf(13));
  expect(area().scrollTop).toBe(1000);
  expect(button()).toBeNull();
});

test("who scrolled up stays, with what was shown, and the button counts what came", () => {
  const { rerender } = render(listOf(10));
  scrollTo(200);
  expect(button()?.textContent).toBe("Go to the newest");
  rerender(listOf(13, "later"));
  expect(area().scrollTop).toBe(200);
  expect(screen.getByText("row 1 now")).toBeDefined();
  expect(button()?.textContent).toBe("3 new: go to the newest");
  // Back at the end by hand: the count is gone, and what is shown is of now.
  scrollTo(1000);
  expect(button()).toBeNull();
  expect(screen.getByText("row 1 later")).toBeDefined();
});

test.each([
  [false, "smooth"],
  [true, "instant"],
])(
  "the button leads to the newest and gives the focus to the window (less movement: %s)",
  (less, behavior) => {
    reduced = less;
    const went = vi
      .spyOn(HTMLElement.prototype, "scrollTo")
      .mockImplementation(() => undefined);
    render(listOf(10));
    scrollTo(200);
    const there = button();
    if (there === null) throw new Error("no button");
    fireEvent.click(there);
    expect(went).toHaveBeenCalledWith({ top: 700, behavior });
    expect(document.activeElement).toBe(area());
  },
);

test("a newest row higher than the window is shown from its start, and followed from there", () => {
  last = 800;
  const { rerender } = render(listOf(3));
  expect(area().scrollTop).toBe(200);
  // The browser tells of the scroll the window made itself.
  scrollTo(200);
  expect(button()).toBeNull();
  rerender(listOf(4, "later"));
  expect(area().scrollTop).toBe(300);
  scrollTo(300);
  expect(button()).toBeNull();
  expect(screen.getByText("row 1 later")).toBeDefined();
});

test("in a newest row higher than the window, who reads on stays there, and at its end stays at the end", () => {
  last = 800;
  const went = vi
    .spyOn(HTMLElement.prototype, "scrollTo")
    .mockImplementation(() => undefined);
  render(listOf(3));
  scrollTo(400);
  resize();
  expect(area().scrollTop).toBe(400);
  // The button does not lead back to the start of what is being read.
  const there = button();
  if (there === null) throw new Error("no button");
  fireEvent.click(there);
  expect(went).toHaveBeenCalledWith({ top: 700, behavior: "smooth" });
  scrollTo(700);
  expect(button()).toBeNull();
  // What is written in it makes it higher.
  last = 850;
  resize();
  expect(area().scrollTop).toBe(750);
});

test("a press that opened nothing does not end following", async () => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame"] });
  render(listOf(10));
  await act(async () => {
    fireEvent.click(screen.getByText("row 9 now"));
    await Promise.resolve();
  });
  vi.advanceTimersToNextFrame();
  vi.advanceTimersToNextFrame();
  // Later the row grows by itself.
  last = 150;
  resize();
  expect(area().scrollTop).toBe(750);
  expect(button()).toBeNull();
});

test("the keyboard reaches the window", () => {
  render(listOf(10));
  expect(area().tabIndex).toBe(0);
});

test("what a press opened in it is not scrolled away", async () => {
  render(listOf(3));
  expect(button()).toBeNull();
  stub("scrollHeight", () => 900);
  area().scrollTop = 0;
  await act(async () => {
    fireEvent.click(screen.getByText("row 1 now"));
    await Promise.resolve();
  });
  expect(area().scrollTop).toBe(0);
  expect(button()).not.toBeNull();
});

test("a row that is asked for is brought to the start with the focus, also one that came later, and held until a scroll", () => {
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  const asking = (count: number, goTo?: string, shows = "now") => (
    <FollowWindow
      label="Timeline"
      rows={rowsOf(count)}
      shows={{ count, shows }}
      turned={undefined}
      goTo={goTo}
    >
      {(shown) => (
        <ol>
          {rowsOf(shown.count).map((row) => (
            <li key={row} id={row}>
              {row} {shown.shows}
            </li>
          ))}
        </ol>
      )}
    </FollowWindow>
  );
  const { rerender } = render(asking(20));
  scrollTo(200);
  // Who scrolled up does not see row 25, until it is asked for.
  rerender(asking(40, undefined, "later"));
  expect(screen.queryByText("row 25 later")).toBeNull();
  rerender(asking(40, "row 25", "later"));
  expect(area().scrollTop).toBe(2400);
  expect(document.activeElement?.id).toBe("row 25");
  // What stands over it is higher now: as if the row began 50 further down.
  const add = (by: number) => {
    const rows = [...document.querySelectorAll("li")];
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(
      function (this: Element) {
        const at = rows.findIndex((row) => row === this);
        if (at < 0) return new DOMRect(0, 0, 9, HIGH);
        return new DOMRect(0, at * ROW + by - area().scrollTop, 9, ROW);
      },
    );
  };
  add(50);
  resize();
  expect(area().scrollTop).toBe(2450);
  // From a scroll by hand on, what is read is held instead.
  fireEvent.wheel(area());
  scrollTo(1050);
  add(80);
  resize();
  expect(area().scrollTop).toBe(1080);
});

/** The list of which the first rows are put over the others by a press, and taken away by the next. */
function Over(props: { readonly count: number; readonly over: number }) {
  const [open, setOpen] = useState(false);
  return (
    <FollowWindow
      label="Timeline"
      rows={rowsOf(props.count)}
      shows="now"
      turned={open}
    >
      {(_shown, putOver) => (
        <ol>
          {open && rowsOf(props.over).map((row) => <li key={`over ${row}`} />)}
          {rowsOf(props.count).map((row) => (
            <li key={row}>
              <span onClick={() => putOver(() => setOpen(!open))}>{row}</span>
            </li>
          ))}
        </ol>
      )}
    </FollowWindow>
  );
}
const press = (row: string) =>
  act(async () => {
    fireEvent.click(screen.getByText(row));
    await Promise.resolve();
  });
const topOf = (row: string) =>
  screen.getByText(row).closest("li")?.getBoundingClientRect().top;

test("rows under it that are together as high as the window stay where they are, opened and closed", async () => {
  render(<Over count={4} over={7} />);
  const was = topOf("row 4");
  await press("row 1");
  expect(topOf("row 4")).toBe(was);
  await press("row 1");
  expect(topOf("row 4")).toBe(was);
});

test("what is put over a newest row as high as the window leaves it where it is, and it is followed on", async () => {
  last = 400;
  const { rerender } = render(<Over count={10} over={7} />);
  expect(topOf("row 10")).toBe(0);
  await press("row 8");
  expect(document.querySelectorAll("li")).toHaveLength(17);
  expect(topOf("row 10")).toBe(0);
  expect(button()).toBeNull();
  rerender(<Over count={11} over={7} />);
  expect(topOf("row 11")).toBe(0);
  await press("row 9");
  expect(topOf("row 11")).toBe(0);
  expect(button()).toBeNull();
});

test("what is put over a short newest row is in sight from its beginning, and the way back is there", async () => {
  render(<Over count={1} over={7} />);
  await press("row 1");
  expect(document.querySelectorAll("li")).toHaveLength(8);
  expect(area().scrollTop).toBe(0);
  resize();
  expect(area().scrollTop).toBe(0);
  expect(button()).not.toBeNull();
  await press("row 1");
  expect(topOf("row 1")).toBe(0);
  expect(button()).toBeNull();
});

/** The list whose row holds a window of its own, of two rows, in sight wherever it is scrolled. */
const holding = (count: number) => (
  <FollowWindow
    label="Timeline"
    rows={rowsOf(count)}
    shows={count}
    turned={undefined}
  >
    {(shown) => (
      <ol>
        {rowsOf(shown).map((row) => (
          <li key={row}>
            {row}
            {row === "row 4" && (
              <div className="ofs-window">
                <ol>
                  <li>inner</li>
                </ol>
              </div>
            )}
          </li>
        ))}
      </ol>
    )}
  </FollowWindow>
);

test("a window that a row of it holds is read: at the newest too it stays where it is, and what comes is counted", async () => {
  const { rerender } = render(holding(5));
  await press("row 4");
  const was = area().scrollTop;
  expect(button()).toBeNull();
  rerender(holding(7));
  expect(area().scrollTop).toBe(was);
  expect(screen.queryByText("row 7")).toBeNull();
  expect(button()?.textContent).toBe("2 new: go to the newest");
});
