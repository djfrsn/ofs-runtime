/** What the root element says of the mode and the theme; that colours follow is a browser's test. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, test } from "vitest";
import { chooseMode, MODES, rememberedMode, showMode } from "./mode.ts";
import {
  chooseTheme,
  rememberedTheme,
  servedThemes,
  showTheme,
  THEME_IDS,
  themeToShow,
} from "./theme.ts";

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

const served = (body: string) => async () => new Response(body);
const WITH_CUSTOM =
  '{"themes":[{"id":"default","label":"Default"},{"id":"custom","label":"Teal"}],"default":"custom"}';
const OWN_ONLY =
  '{"themes":[{"id":"default","label":"Default"}],"default":"default"}';

test.each([
  ["the person's own", '{"themes":[],"default":"custom"}', "custom"],
  ["the page's own", '{"themes":[],"default":"default"}', "default"],
  ["an id this page does not have", '{"default":"terminal"}', "default"],
  ["no JSON", "<html>", "default"],
])("the theme the server names: %s", async (_, body, theme) => {
  const asked: string[] = [];
  await showTheme(
    root,
    async (path) => {
      asked.push(path);
      return new Response(body);
    },
    () => new Kept(),
  );
  expect(asked).toEqual(["/api/themes"]);
  expect(root.getAttribute("data-theme")).toBe(theme);
});

test("the page's own theme when the server does not answer, and where storage is blocked", async () => {
  await showTheme(root, () => Promise.reject(new Error("no server")), blocked);
  expect(root.getAttribute("data-theme")).toBe("default");
  chooseTheme(root, "custom", blocked);
  expect(root.getAttribute("data-theme")).toBe("custom");
  expect(rememberedTheme(blocked)).toBeUndefined();
});

test("the server's themes: the name of the person's own, when it has one", async () => {
  expect(await servedThemes(served(WITH_CUSTOM))).toEqual({
    custom: "Teal",
    default: "custom",
  });
  expect(await servedThemes(served(OWN_ONLY))).toEqual({
    custom: undefined,
    default: "default",
  });
  expect(await servedThemes(served('{"default":"custom"}'))).toEqual({
    custom: "Custom",
    default: "custom",
  });
});

test("the theme the reader chose wins over the server's, while the server has it", async () => {
  const kept = new Kept();
  const open = () => kept;
  expect(rememberedTheme(open)).toBeUndefined();
  // Nothing chosen: the server's, which is not remembered as a choice.
  await showTheme(root, served(WITH_CUSTOM), open);
  expect(root.getAttribute("data-theme")).toBe("custom");
  expect(rememberedTheme(open)).toBeUndefined();
  chooseTheme(root, "default", open);
  expect(root.getAttribute("data-theme")).toBe("default");
  await showTheme(root, served(WITH_CUSTOM), open);
  expect(root.getAttribute("data-theme")).toBe("default");
  chooseTheme(root, "custom", open);
  await showTheme(root, served(WITH_CUSTOM), open);
  expect(root.getAttribute("data-theme")).toBe("custom");
  // A server started without the file has no such theme any more: its own, and the choice stays.
  await showTheme(root, served(OWN_ONLY), open);
  expect(root.getAttribute("data-theme")).toBe("default");
  expect(rememberedTheme(open)).toBe("custom");
  expect(themeToShow({ custom: undefined, default: "default" }, "custom")).toBe(
    "default",
  );
});

test("a built-in theme the reader chose is shown whatever the server starts with", async () => {
  const kept = new Kept();
  const open = () => kept;
  chooseTheme(root, "nord", open);
  expect(root.getAttribute("data-theme")).toBe("nord");
  const fresh = document.createElement("html");
  await showTheme(fresh, served(JSON.stringify({ default: "custom" })), open);
  expect(fresh.getAttribute("data-theme")).toBe("nord");
  expect(THEME_IDS.at(0)).toBe("default");
  expect(THEME_IDS.at(-1)).toBe("custom");
  expect(new Set(THEME_IDS).size).toBe(THEME_IDS.length);
});

/** The root as `public/first-paint.js` leaves it over what a browser keeps. */
function firstPaint(items: Record<string, string> | "blocked") {
  const attributes = new Map<string, string>();
  const storage = {
    getItem(key: string): string | null {
      if (items === "blocked") throw new Error("storage is blocked");
      return items[key] ?? null;
    },
  };
  runInNewContext(readFileSync(join("public", "first-paint.js"), "utf8"), {
    document: {
      documentElement: {
        setAttribute: (name: string, value: string) =>
          attributes.set(name, value),
      },
    },
    localStorage: storage,
  });
  return Object.fromEntries(attributes);
}

describe("before the first frame, the script of index.html", () => {
  test.each(MODES)(
    "puts the mode %s on the root as the page's code does",
    (mode) => {
      const kept = new Kept();
      chooseMode(root, mode, () => kept);
      expect(firstPaint(Object.fromEntries(kept.items))).toEqual(
        mode === "system" ? {} : { "data-mode": mode },
      );
    },
  );

  test.each(THEME_IDS)("puts the chosen theme %s on the root", (theme) => {
    const kept = new Kept();
    chooseTheme(root, theme, () => kept);
    expect(firstPaint(Object.fromEntries(kept.items))).toEqual({
      "data-theme": theme,
    });
  });

  test("puts the theme that was shown last where none was chosen, and the choice over it", async () => {
    const kept = new Kept();
    await showTheme(root, served(WITH_CUSTOM), () => kept);
    expect(firstPaint(Object.fromEntries(kept.items))).toEqual({
      "data-theme": "custom",
    });
    chooseTheme(root, "default", () => kept);
    await showTheme(root, served(WITH_CUSTOM), () => kept);
    expect(firstPaint(Object.fromEntries(kept.items))).toEqual({
      "data-theme": "default",
    });
  });

  test("leaves the root alone over words it does not know and where storage is blocked", () => {
    expect(
      firstPaint({
        "ofs-app-mode": "sepia",
        "ofs-app-theme": "terminal",
        "ofs-app-theme-shown": "soft",
      }),
    ).toEqual({});
    expect(firstPaint("blocked")).toEqual({});
  });

  test("is loaded by index.html before the page's own code", () => {
    const html = readFileSync("index.html", "utf8");
    const first = html.indexOf('<script src="/first-paint.js"></script>');
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(html.indexOf("</head>"));
    expect(first).toBeLessThan(html.indexOf('type="module"'));
  });
});
