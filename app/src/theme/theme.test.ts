/** What the root element says of the mode and the theme; that colours follow is a browser's test. */
import { beforeEach, expect, test } from "vitest";
import { chooseMode, rememberedMode, showMode } from "./mode.ts";
import { showTheme } from "./theme.ts";

let root: Element;
beforeEach(() => {
  root = document.createElement("html");
});

class Kept {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

const blocked = () => {
  throw new Error("storage is blocked");
};

test("the chosen mode is on the root and is remembered; the system's is no attribute", () => {
  const kept = new Kept();
  const open = () => kept;
  expect(rememberedMode(open)).toBe("system");
  chooseMode(root, "dark", open);
  expect(root.getAttribute("data-mode")).toBe("dark");
  expect(rememberedMode(open)).toBe("dark");
  chooseMode(root, "system", open);
  expect(root.hasAttribute("data-mode")).toBe(false);
  expect(rememberedMode(open)).toBe("system");
});

test("a word that is no mode, and storage that is blocked, leave the system's mode", () => {
  const kept = new Kept();
  chooseMode(root, "light", () => kept);
  for (const key of kept.items.keys()) kept.items.set(key, "sepia");
  expect(rememberedMode(() => kept)).toBe("system");
  expect(rememberedMode(blocked)).toBe("system");
  chooseMode(root, "dark", blocked);
  expect(root.getAttribute("data-mode")).toBe("dark");
  showMode(root, "light");
  expect(root.getAttribute("data-mode")).toBe("light");
});

test.each([
  ["the person's own", '{"themes":[],"default":"custom"}', "custom"],
  ["the page's own", '{"themes":[],"default":"default"}', "default"],
  ["an id this page does not have", '{"default":"terminal"}', "default"],
  ["no JSON", "<html>", "default"],
])("the theme the server names: %s", async (_, body, theme) => {
  const asked: string[] = [];
  await showTheme(root, async (path) => {
    asked.push(path);
    return new Response(body);
  });
  expect(asked).toEqual(["/api/themes"]);
  expect(root.getAttribute("data-theme")).toBe(theme);
});

test("the page's own theme when the server does not answer", async () => {
  await showTheme(root, () => Promise.reject(new Error("no server")));
  expect(root.getAttribute("data-theme")).toBe("default");
});
