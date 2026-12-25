/** The keyboard shortcuts of the frame, over its made-up server; in a real browser: `test/browser/next/shortcuts.test.ts`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "./seed.ts";
import type { Services } from "./services.ts";
import { Shell } from "./shell.tsx";

const SHOP = "/storefront-00000001";
const DOCS = "/docs-site-00000002";
const TRAIN = "/release-train-00000003";

beforeEach(() => {
  vi.useFakeTimers();
  window.innerWidth = 1280;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The shell over the made-up server of a state: at the Tasks page of its first factory, for most. */
async function open(state = "live", other: Partial<Services> = {}) {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  const services = { ...server.services, ...other };
  render(<Shell services={services} />);
  await pass();
  return services;
}

const AGENTS = { Mac: "Macintosh; Intel Mac OS X", Linux: "X11; Linux x86_64" };

const system = (name: keyof typeof AGENTS) =>
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(AGENTS[name]);

/** Presses keys at an element; true when the page took them from the browser. */
async function press(keys: KeyboardEventInit, on: Element = document.body) {
  const left = fireEvent.keyDown(on, keys);
  await pass();
  return !left;
}

const at = ({ addresses }: Services) => addresses.current();
const list = () => screen.queryByRole("dialog", { name: "Keyboard shortcuts" });
const digit = (n: number) => ({ key: String(n), code: `Digit${n}` });

/** A field in the page area, as a page would have it, with the focus. */
function field(markup: "input" | "textarea", type = "") {
  const made = document.createElement(markup);
  if (type !== "") made.setAttribute("type", type);
  screen.getByRole("main").append(made);
  made.focus();
  return made;
}

test.each([
  ["d", { key: "d" }, `${SHOP}/dashboard`],
  ["1", digit(1), `${SHOP}/tasks`],
  ["2", digit(2), `${DOCS}/tasks`],
  ["3", digit(3), `${TRAIN}/tasks`],
  ["s", { key: "s" }, `${SHOP}/settings`],
  ["b", { key: "b" }, `${SHOP}/blueprint`],
  ["i", { key: "i" }, `${SHOP}/inbox`],
  // Caps Lock gives a capital letter.
  ["B", { key: "B" }, `${SHOP}/blueprint`],
  // A layout whose digits need Shift gives another character from the same key.
  ["é", { key: "é", code: "Digit2" }, `${DOCS}/tasks`],
])("Command or Control with %s opens its page", async (_, keys, address) => {
  const pressedWith = async (held: KeyboardEventInit) => {
    const services = await open();
    act(() => services.addresses.replace(`${SHOP}/metrics`));
    await pass();
    expect(await press({ ...keys, ...held })).toBe(true);
    expect(at(services)).toBe(address);
    cleanup();
  };
  await pressedWith({ metaKey: true });
  await pressedWith({ ctrlKey: true });
});

test("the ninth factory has the last number, in the order of the sidebar", async () => {
  const services = await open("many-factories");
  await press({ ...digit(9), metaKey: true });
  expect(at(services)).toMatch(/^\/factory-9-\d+\/tasks$/);
});

test("n opens New task, / goes to the search of the page, and ? opens the list", async () => {
  const services = await open("dashboard");
  // The page has no search: the key is the browser's.
  expect(await press({ key: "/" })).toBe(false);
  const search = field("input", "search");
  search.blur();
  expect(await press({ key: "/" })).toBe(true);
  expect(document.activeElement).toBe(search);
  search.blur();
  expect(await press({ key: "?", shiftKey: true })).toBe(true);
  fireEvent.keyDown(list() ?? document.body, { key: "Escape" });
  await pass();
  expect(list()).toBeNull();
  expect(await press({ key: "n" })).toBe(true);
  expect(at(services)).toBe(`${SHOP}/new-task`);
});

test("Command with a bracket goes back and forward one page, also while the key is held", async () => {
  const services = await open();
  await press({ key: "b", metaKey: true });
  await press({ key: "s", metaKey: true });
  expect(await press({ key: "[", metaKey: true })).toBe(true);
  expect(at(services)).toBe(`${SHOP}/blueprint`);
  // Taken from the browser, which would go back once more.
  expect(await press({ key: "[", metaKey: true, repeat: true })).toBe(true);
  expect(at(services)).toBe(`${SHOP}/blueprint`);
  expect(await press({ key: "]", ctrlKey: true })).toBe(true);
  expect(at(services)).toBe(`${SHOP}/settings`);
});

test.each([
  ["d", { key: "d", code: "KeyD" }],
  ["2", digit(2)],
  ["s", { key: "s", code: "KeyS" }],
  ["b", { key: "b", code: "KeyB" }],
  ["i", { key: "i", code: "KeyI" }],
])(
  "Command or Control with %s, held down, moves once and its repeats do not reach the browser",
  async (_, keys) => {
    const held = async (command: KeyboardEventInit) => {
      const services = await open();
      expect(await press({ ...keys, ...command })).toBe(true);
      const entry = services.addresses.entry();
      const repeat = { ...keys, ...command, repeat: true };
      expect(await press(repeat)).toBe(true);
      expect(await press(repeat)).toBe(true);
      expect(services.addresses.entry()).toBe(entry);
      cleanup();
    };
    await held({ metaKey: true });
    await held({ ctrlKey: true });
  },
);

test("the repeats of a press that was not taken are the browser's, also after one that was", async () => {
  await open();
  const save = { key: "s", code: "KeyS", metaKey: true };
  expect(await press(save)).toBe(true);
  const other = { key: "k", code: "KeyK", metaKey: true };
  expect(await press(other)).toBe(false);
  expect(await press({ ...other, repeat: true })).toBe(false);
  // The same key again, now with Shift: another press, which no shortcut takes.
  expect(await press({ ...save, shiftKey: true })).toBe(false);
  expect(await press({ ...save, shiftKey: true, repeat: true })).toBe(false);
});

test("the repeats of / are not written in the search it leads to", async () => {
  await open("dashboard");
  const search = field("input", "search");
  search.blur();
  const slash = { key: "/", code: "Slash" };
  expect(await press(slash)).toBe(true);
  expect(await press({ ...slash, repeat: true }, search)).toBe(true);
  expect(await press(slash, search)).toBe(false);
});

test.each([
  ["d", { key: "d", metaKey: true }, `${SHOP}/dashboard`],
  ["2", { ...digit(2), metaKey: true }, `${DOCS}/tasks`],
  ["s", { key: "s", metaKey: true }, `${SHOP}/settings`],
  ["b with Control", { key: "b", ctrlKey: true }, `${SHOP}/blueprint`],
  ["n", { key: "n" }, `${SHOP}/new-task`],
])("a toast is no dialog: %s works beside it", async (_, keys, address) => {
  const services = await open("gate-opens");
  expect(document.querySelector(".kit-toast[role=dialog]")).toBeTruthy();
  expect(await press(keys)).toBe(true);
  expect(at(services)).toBe(address);
});

test("a shortcut to the page that is shown makes no entry of the history", async () => {
  const services = await open();
  const entry = services.addresses.entry();
  expect(await press({ ...digit(1), metaKey: true })).toBe(true);
  expect(services.addresses.entry()).toBe(entry);
});

test.each([
  ["a number with no factory", { ...digit(4), metaKey: true }],
  [
    "a key held since before the page heard it",
    { key: "b", metaKey: true, repeat: true },
  ],
  ["Shift beside it", { key: "B", metaKey: true, shiftKey: true }],
  ["Alt beside it", { key: "b", ctrlKey: true, altKey: true }],
  ["both Command and Control", { key: "b", ctrlKey: true, metaKey: true }],
  ["a capital N", { key: "N", shiftKey: true }],
  ["a letter of no shortcut", { key: "k", metaKey: true }],
  ["a number alone", digit(2)],
  ["a letter alone", { key: "d" }],
  ["a number of the number pad", { key: "2", code: "Numpad2", metaKey: true }],
])("%s does nothing and is left to the browser", async (_, keys) => {
  const services = await open();
  expect(await press(keys)).toBe(false);
  expect(at(services)).toBe(`${SHOP}/tasks`);
});

test("nothing happens while a dialog is open", async () => {
  const services = await open();
  await press({ key: "?" });
  const dialog = list() ?? undefined;
  expect(dialog).toBeDefined();
  expect(await press({ key: "b", metaKey: true }, dialog)).toBe(false);
  expect(await press({ key: "[", metaKey: true }, dialog)).toBe(false);
  expect(await press({ key: "n" }, dialog)).toBe(false);
  expect(at(services)).toBe(`${SHOP}/tasks`);
});

test.each(["input", "textarea"] as const)(
  "while a person types in a field (%s) the single keys are written, and Command works",
  async (markup) => {
    system("Mac");
    const services = await open();
    const typed = field(markup);
    expect(await press({ key: "n" }, typed)).toBe(false);
    expect(await press({ key: "/" }, typed)).toBe(false);
    expect(await press({ key: "?", shiftKey: true }, typed)).toBe(false);
    // They move and delete in a text on a Mac.
    expect(await press({ key: "b", ctrlKey: true }, typed)).toBe(false);
    expect(await press({ key: "d", ctrlKey: true }, typed)).toBe(false);
    expect(await press({ key: "[", ctrlKey: true }, typed)).toBe(false);
    expect(list()).toBeNull();
    expect(at(services)).toBe(`${SHOP}/tasks`);
    expect(await press({ ...digit(2), ctrlKey: true }, typed)).toBe(true);
    expect(at(services)).toBe(`${DOCS}/tasks`);
    expect(await press({ key: "b", metaKey: true }, typed)).toBe(true);
    expect(at(services)).toBe(`${DOCS}/blueprint`);
  },
);

test("Control with a letter works in a field where it is no Mac, and at a box to tick on one", async () => {
  system("Linux");
  const services = await open();
  expect(await press({ key: "b", ctrlKey: true }, field("input"))).toBe(true);
  expect(at(services)).toBe(`${SHOP}/blueprint`);
  system("Mac");
  const box = field("input", "checkbox");
  expect(await press({ key: "s", ctrlKey: true }, box)).toBe(true);
  expect(at(services)).toBe(`${SHOP}/settings`);
});

test("a single key in a menu, which goes to a choice by its letters, is the menu's", async () => {
  const services = await open();
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  document.body.append(menu);
  expect(await press({ key: "n" }, menu)).toBe(false);
  expect(at(services)).toBe(`${SHOP}/tasks`);
  menu.remove();
});

const take = (event: Event) => event.preventDefault();

test("a key the page has taken for itself is the page's", async () => {
  const services = await open();
  document.addEventListener("keydown", take);
  await press({ key: "n" });
  document.removeEventListener("keydown", take);
  expect(at(services)).toBe(`${SHOP}/tasks`);
});

test("on a page of no factory the one shown last in this browser is open, and else the first", async () => {
  const services = await open("dashboard");
  await press({ key: "b", metaKey: true });
  expect(at(services)).toBe(`${SHOP}/blueprint`);
  await press({ ...digit(2), metaKey: true });
  await press({ key: "d", metaKey: true });
  expect(at(services)).toBe(`${DOCS}/dashboard`);
  await press({ key: "s", metaKey: true });
  expect(at(services)).toBe(`${DOCS}/settings`);
  cleanup();
  // Opened again in the same browser, at the Dashboard.
  const again = await open("dashboard", { openStorage: services.openStorage });
  await press({ key: "s", metaKey: true });
  expect(at(again)).toBe(`${DOCS}/settings`);
  // Another tab shows a factory while this one is at the Dashboard.
  await press({ key: "d", metaKey: true });
  const written = { key: "ofs-app-factory", newValue: TRAIN.slice(1) };
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", written));
  });
  await press({ key: "s", metaKey: true });
  expect(at(again)).toBe(`${TRAIN}/settings`);
});

test("without a factory no key leads anywhere", async () => {
  const services = await open("no-factory");
  const before = at(services);
  expect(await press({ key: "d", metaKey: true })).toBe(false);
  expect(await press({ ...digit(1), metaKey: true })).toBe(false);
  expect(await press({ key: "b", metaKey: true })).toBe(false);
  expect(await press({ key: "n" })).toBe(false);
  expect(at(services)).toBe(before);
});

/** The links of the sidebar that say a shortcut: the tooltip, and what a screen reader is given. */
const said = () =>
  within(screen.getByRole("complementary", { name: "Sidebar" }))
    .getAllByRole("link")
    .filter((link) => link.hasAttribute("aria-keyshortcuts"))
    .map((link) => [link.title, link.getAttribute("aria-keyshortcuts")]);

test.each([
  ["Mac", "⌘"],
  ["Linux", "Ctrl+"],
] as const)(
  "on %s the sidebar and the list write %s",
  async (name, command) => {
    system(name);
    await open();
    expect(said()).toEqual([
      [`Dashboard (${command}D)`, "Meta+D Control+D"],
      ["New task (n)", "N"],
      [`Tasks (${command}1)`, "Meta+1 Control+1"],
      [`Blueprint (${command}B)`, "Meta+B Control+B"],
      [`Factory settings (${command}S)`, "Meta+S Control+S"],
    ]);
    // Of a factory that is not open only the Tasks page has keys.
    fireEvent.click(screen.getByRole("button", { name: /^docs-site/ }));
    expect(said().map(([title]) => title)).toEqual([
      `Dashboard (${command}D)`,
      `Tasks (${command}2)`,
    ]);
    await press({ key: "?" });
    const keys = [...(list()?.querySelectorAll("dt") ?? [])];
    expect(keys.map((one) => one.textContent)).toEqual([
      `${command}D`,
      `${command}1 to ${command}9`,
      `${command}S`,
      `${command}B`,
      `${command}I`,
      `${command}[`,
      `${command}]`,
      "n",
      "/",
      "?",
    ]);
  },
);

test("in the rail the tooltip of a factory says its number", async () => {
  system("Mac");
  await open("rail");
  fireEvent.focus(screen.getByRole("link", { name: "docs-site" }));
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe(
    "docs-site, Can't run here (⌘2)",
  );
});
