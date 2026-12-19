import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryStorage } from "../testing/fakes.ts";
import {
  applyTheme,
  browserThemeStore,
  initialTheme,
  THEMES,
  themeFromAddress,
} from "./themes.ts";

// Read as text (the tests do not process CSS), from the package folder vitest runs in.
function readStyles(path: string): string {
  return readFileSync(join("src", "styles", path), "utf8");
}

const components = readStyles("tokens/components.css");
const primitives = readStyles("tokens/primitives.css");
const semantic = readStyles("tokens/semantic.css");
const soft = readStyles("themes/soft.css");
const terminal = readStyles("themes/terminal.css");

const FILES = new Map([
  ["terminal", terminal],
  ["soft", soft],
]);

/** The custom properties a stylesheet sets inside the rule for `selector`'s block(s). */
function declared(css: string): Set<string> {
  return new Set(
    [...css.matchAll(/(--ofs-[a-z0-9-]+)\s*:/g)].map((m) => m[1] ?? ""),
  );
}

const DEFAULTS = declared(`${primitives}${semantic}${components}`);

test("each built-in theme sets every token it claims, on its own root selector", () => {
  for (const theme of THEMES) {
    if (theme.id === "default") {
      expect(theme.claims).toEqual([]);
      continue;
    }
    const css = FILES.get(theme.id) ?? "";
    expect(css).toContain(`:root[data-theme="${theme.id}"]`);
    const sets = declared(css);
    for (const token of theme.claims) {
      expect(sets.has(token), `${theme.id} sets ${token}`).toBe(true);
    }
  }
});

test("a theme sets only tokens the default layers define", () => {
  for (const [id, css] of FILES) {
    for (const token of declared(css)) {
      expect(DEFAULTS.has(token), `${id}: ${token} is a token`).toBe(true);
    }
  }
});

test("the two built-in themes are far apart: square and heavy against round and soft", () => {
  expect(terminal).toMatch(/--ofs-radius-md:\s*0;/);
  expect(terminal).toMatch(/--ofs-border-width:\s*2px;/);
  expect(terminal).toMatch(/--ofs-font-body:\s*var\(--ofs-font-monospace\);/);
  expect(soft).toMatch(/--ofs-radius-md:\s*16px;/);
  expect(soft).toMatch(/--ofs-card-border-color:\s*transparent;/);
});

test("the address chooses first, then the stored choice, then the default", () => {
  const storage = new MemoryStorage();
  const store = browserThemeStore(storage);
  expect(initialTheme("", store)).toBe("default");
  store.write("soft");
  expect(initialTheme("", store)).toBe("soft");
  expect(initialTheme("?theme=terminal", store)).toBe("terminal");
  expect(initialTheme("?theme=nonsense", store)).toBe("soft");
  expect(themeFromAddress("?x=1")).toBeNull();
});

test("storage that refuses neither throws nor chooses", () => {
  const storage = new MemoryStorage();
  storage.refuse = true;
  const store = browserThemeStore(storage);
  store.write("soft");
  expect(store.read()).toBeNull();
  expect(initialTheme("", store)).toBe("default");
});

test("the theme is an attribute on the root element, the default one included", () => {
  const root = document.createElement("html");
  applyTheme(root, "terminal");
  expect(root.getAttribute("data-theme")).toBe("terminal");
  applyTheme(root, "default");
  expect(root.getAttribute("data-theme")).toBe("default");
});
