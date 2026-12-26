/**
 * A message and the note of an answer without a browser: what is folded and opened, and which of
 * the two is open while it is the newest row. How many lines are in sight, and the look:
 * `test/browser/next/task-messages.test.ts`.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { cardOf } from "./card.testing.ts";
import { firstWords } from "./first-words.ts";
import { Message } from "./message.tsx";
import { GateLine } from "./stage-list.tsx";

afterEach(() => vi.restoreAllMocks());

const message = (newest = true) => (
  <Message
    text="Keep it."
    from="sam"
    to="builder"
    stand="arrived"
    state="delivered 1m ago"
    more=", during the turn"
    newest={newest}
  >
    Keep <a href="https://example.com">it</a>.
  </Message>
);

/** The words are higher than the place they have. */
const long = () =>
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(400);

test("only a message with more than its place shows has a button, which opens the rest and folds it again", () => {
  const { unmount } = render(message());
  expect(screen.queryByRole("button")).toBeNull();
  unmount();
  long();
  const { container } = render(message());
  const words = container.querySelector(".ofs-message-words");
  const all = screen.getByRole("button", { name: "Show all" });
  expect(all.getAttribute("aria-expanded")).toBe("false");
  expect(all.getAttribute("aria-controls")).toBe(words?.id);
  fireEvent.click(all);
  expect(words?.hasAttribute("data-whole")).toBe(true);
  const less = screen.getByRole("button", { name: "Show less" });
  expect(less.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(less);
  expect(words?.hasAttribute("data-whole")).toBe(false);
});

test("a link past the fold opens the message when the keyboard comes to it", () => {
  long();
  render(message());
  fireEvent.focus(screen.getByRole("link"));
  screen.getByRole("button", { name: "Show less" });
});

test("a message closes to one line when something newer comes", () => {
  const { rerender } = render(message());
  expect(screen.queryByRole("link")).not.toBeNull();
  rerender(message(false));
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByRole("button").textContent).toBe(
    "sam →to builder Keep it. delivered 1m ago",
  );
});

const answer = (newest: boolean) => (
  <GateLine
    name="ship"
    answer="approve"
    facts={[{ label: "By", value: "sam" }]}
    newest={newest}
    note="Keep **it** small."
  >
    <em>the note</em>
  </GateLine>
);

const row = () => screen.getByRole("button", { name: /^ship approve/ });

test("the note of an answer is open while its row is the newest, and its first words after that", () => {
  const { rerender } = render(answer(true));
  expect(row().getAttribute("aria-expanded")).toBe("true");
  expect(row().textContent).not.toContain("Keep it small.");
  screen.getByText("the note");
  // Closed and opened by hand, it still closes when something newer comes.
  fireEvent.click(row());
  expect(screen.queryByText("the note")).toBeNull();
  fireEvent.click(row());
  rerender(answer(false));
  expect(row().getAttribute("aria-expanded")).toBe("false");
  expect(cardOf(row())).toEqual({ By: "sam", Note: "Keep it small." });
  expect(screen.queryByText("the note")).toBeNull();
  fireEvent.click(row());
  screen.getByText("the note");
});

test("an answer with nothing to open to is a row that does not open", () => {
  render(
    <GateLine
      name="ship"
      answer="approve"
      facts={[{ label: "By", value: "sam" }]}
      newest
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
});

test("the first words of a text are its words on one line, without the marks of Markdown", () => {
  expect(
    firstWords(
      "# Plan\n\n> - Keep **it** [here](https://example.com)\n1. Use `a_b`\n\n```ts\nrun()\n```\n",
    ),
  ).toBe("Plan Keep it here Use a_b run()");
  expect(firstWords("2 * 3 - 1")).toBe("2 * 3 - 1");
  expect(firstWords("word ".repeat(500))).toHaveLength(200);
});
