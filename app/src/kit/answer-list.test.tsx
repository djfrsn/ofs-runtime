import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import {
  AnswerList,
  type AnswerRow,
  cutNote,
  sinceText,
} from "./answer-list.tsx";

const NOW = "2026-03-08T15:00:00.000Z";

const row = (more: Partial<AnswerRow> = {}): AnswerRow => ({
  id: "g-1",
  to: { kind: "inside", path: "/storefront/tasks/t-1" },
  text: "gift-message",
  title: "gift-message · SHOP-7 · t-1",
  gate: "ship",
  answer: "approve",
  question: "Ship this change?",
  who: { kind: "person", name: "alex", how: "in a terminal" },
  at: "2026-03-08T14:00:00.000Z",
  waited: "12m",
  ...more,
});

const draw = (rows: readonly AnswerRow[]) =>
  render(
    <AnswerList label="Answered gates" rows={rows} now={NOW} foot="1 of 1" />,
  );

test("a row leads to its task, and says the gate, the answer, who gave it and how long ago", () => {
  draw([row()]);
  const item = screen.getByRole("listitem");
  const link = within(item).getByRole("link", { name: "gift-message" });
  expect(link.getAttribute("href")).toBe("/storefront/tasks/t-1");
  expect(link.getAttribute("title")).toBe("gift-message · SHOP-7 · t-1");
  expect(item.textContent).toContain("Gate ship");
  expect(item.textContent).toContain("Answer: Approve");
  expect(item.textContent).toContain("alex · in a terminal");
  const time = item.querySelector("time");
  expect(time?.textContent).toBe("1h ago, after it waited 12m");
  expect(time?.getAttribute("title")).toContain("waited 12m");
  expect(item.querySelector('[data-kind="person"]')?.textContent).toBe("A");
});

test("who is no person has no initial, and an answer nobody recorded says so", () => {
  draw([
    row({ who: { kind: "other", name: "triage-bot", how: "delegate" } }),
    row({ id: "g-2", who: { kind: "none", how: "not recorded" }, at: null }),
  ]);
  const [bot, none] = screen.getAllByRole("listitem");
  expect(bot?.querySelector('[data-kind="other"] svg')).not.toBeNull();
  expect(bot?.textContent).toContain("triage-bot · delegate");
  expect(none?.querySelector('[data-kind="none"]')?.textContent).toBe("");
  expect(none?.querySelector(".ofs-answers-time")?.textContent).toBe(
    "not recorded",
  );
});

test("the words of an answer are text, whatever they hold", () => {
  const note = '<img src=x onerror="alert(1)"> **bold** <script>x</script>';
  const { container } = draw([row({ note })]);
  expect(container.querySelector("blockquote")?.textContent).toBe(`“${note}”`);
  expect(container.querySelector("img, script, strong")).toBeNull();
});

test("long words are cut, and a button shows all of them and cuts them again", () => {
  const note = "word ".repeat(200).trim();
  const { container } = draw([row({ note })]);
  const shown = () => container.querySelector("blockquote")?.textContent ?? "";
  expect(shown().length).toBeLessThan(300);
  expect(shown().endsWith("…”")).toBe(true);
  const button = screen.getByRole("button", { name: /Show all of it/ });
  expect(button.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(button);
  expect(shown()).toBe(`“${note}”`);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /Show less/ }));
  expect(shown().length).toBeLessThan(300);
});

test("short words have no button, and many lines are cut at a line", () => {
  expect(cutNote("Go on.")).toBeUndefined();
  expect(cutNote("1\n2\n3\n4")).toBeUndefined();
  expect(cutNote("1\n2\n3\n4\n5")).toBe("1\n2\n3\n4");
  expect(cutNote("x".repeat(400))).toHaveLength(280);
  draw([row({ note: "Go on." })]);
  expect(screen.queryByRole("button")).toBeNull();
});

test("how long ago is a count for a week, and then the day", () => {
  const now = "2026-03-08T15:00:00.000Z";
  expect(sinceText("2026-03-08T14:59:30.000Z", now)).toBe("just now");
  expect(sinceText("2026-03-08T09:00:00.000Z", now)).toBe("6h ago");
  expect(sinceText("2026-03-07T12:00:00.000Z", now)).toBe("Yesterday");
  expect(sinceText("2026-03-02T16:00:00.000Z", now)).toBe("5d ago");
  expect(sinceText("2026-02-20T12:00:00.000Z", now)).toBe("Feb 20");
  expect(sinceText("2025-11-24T12:00:00.000Z", now)).toBe("Nov 24, 2025");
});

test("an answer that sent the task on or back says so, and one of which that is not known says neither", () => {
  draw([
    row({ sent: "on" }),
    row({ id: "g-2", answer: "reject", sent: "back" }),
    row({ id: "g-3" }),
  ]);
  const given = screen
    .getAllByRole("listitem")
    .map((item) => item.querySelector(".ofs-answers-given"));
  expect(given.map((pill) => pill?.getAttribute("data-sent"))).toEqual([
    "on",
    "back",
    null,
  ]);
  expect(given.map((pill) => pill?.textContent)).toEqual([
    "Answer: Approve, which sent the task on",
    "Answer: Reject, which sent the task back",
    "Answer: Approve",
  ]);
  expect(given.map((pill) => pill?.querySelectorAll("svg").length)).toEqual([
    1, 1, 0,
  ]);
});
