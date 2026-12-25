/** Which view the tasks are shown in: what the browser remembers, and what an address asks for. */
import { expect, test } from "vitest";
import {
  rememberedFinished,
  rememberedView,
  rememberFinished,
  rememberView,
  viewIn,
  withView,
} from "./view.ts";

/** A storage that keeps what it is given, and one the browser refuses. */
function keeping() {
  const kept = new Map<string, string>();
  return () => ({
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
}
const refused = () => {
  throw new Error("blocked");
};

test("what was chosen is remembered; before that it is the list, without the finished tasks", () => {
  const open = keeping();
  expect([rememberedView(open), rememberedFinished(open)]).toEqual([
    "list",
    false,
  ]);
  expect(rememberView(open, "board")).toBe(true);
  expect(rememberFinished(open, true)).toBe(true);
  expect([rememberedView(open), rememberedFinished(open)]).toEqual([
    "board",
    true,
  ]);
});

test("a browser that blocks storage remembers nothing, and says so", () => {
  expect(rememberView(refused, "board")).toBe(false);
  expect(rememberFinished(refused, true)).toBe(false);
  expect(rememberedView(refused)).toBe("list");
  expect(rememberedFinished(refused)).toBe(false);
});

test("a word that is no view, kept or in an address, is none", () => {
  const open = keeping();
  open().setItem("ofs-app-tasks-view", "calendar");
  expect(rememberedView(open)).toBe("list");
  expect(viewIn("?view=calendar")).toBeUndefined();
  expect(viewIn("?status=held&view=board")).toBe("board");
});

test("a view is put in an address and taken out of it, and the filters stay", () => {
  expect(withView("?status=held", "board")).toBe("?status=held&view=board");
  expect(withView("?view=list&q=a", "board")).toBe("?q=a&view=board");
  expect(withView("?view=board", undefined)).toBe("");
});
