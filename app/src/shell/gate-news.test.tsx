// @module-tag ordinary
/** How long the toast of a gate stays, and what takes it away; its look: `test/browser/next/`. */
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
import { Shell } from "./shell.tsx";

let visible: DocumentVisibilityState;

beforeEach(() => {
  vi.useFakeTimers();
  window.innerWidth = 1280;
  visible = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visible,
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** More than the page takes to read what an event of the stream changed, and to draw it. */
const READ_MS = 400;

const toasts = () => [...document.querySelectorAll<HTMLElement>(".kit-toast")];
const words = () => toasts().map((toast) => toast.textContent);
/** The sidebar's link: the Tasks page, whose code may come at any moment, has a tab of that name. */
const tasksLink = () =>
  within(screen.getByRole("navigation", { name: "storefront" })).getByRole(
    "link",
    { name: /^Tasks/ },
  );
const waiting = () => tasksLink().textContent;

async function open() {
  const server = seededServer("live");
  if (server === undefined) throw new Error("no state live");
  render(<Shell services={server.services} />);
  await pass(1000);
  const opens = async (count = 1) => {
    act(() => server.openGates(count));
    await pass(READ_MS);
  };
  return { ...server, opens };
}

function theToast(): HTMLElement {
  const [toast, ...others] = toasts();
  if (toast === undefined || others.length > 0)
    throw new Error(`${toasts().length} toasts, not one`);
  return toast;
}

async function see(next: DocumentVisibilityState) {
  visible = next;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await pass(0);
}

test("AC1: the toast of a gate goes by itself after six seconds, also while another window is in front", async () => {
  const { opens } = await open();
  fireEvent.blur(window);
  await opens();
  expect(words()).toEqual([expect.stringContaining("A gate is open")]);
  await pass(5000);
  expect(toasts()).toHaveLength(1);
  await pass(1200);
  expect(toasts()).toHaveLength(0);
});

test("AC2: it stays while the pointer is on it, and goes after the pointer has left", async () => {
  const { opens } = await open();
  await opens();
  await pass(2000);
  fireEvent.pointerEnter(theToast());
  await pass(60_000);
  fireEvent.pointerLeave(theToast());
  await pass(2000);
  expect(toasts()).toHaveLength(1);
  await pass(3000);
  expect(toasts()).toHaveLength(0);
});

test("AC2: it stays while the keyboard focus is in it, also behind another window, and goes after the focus has left", async () => {
  const { opens } = await open();
  await opens();
  const link = screen.getByRole("link", { name: "Open the task" });
  const tasks = tasksLink();
  act(() => link.focus());
  await pass(60_000);
  // Another window comes in front: the element loses the focus and is still the focused one.
  fireEvent.blur(link);
  await pass(60_000);
  expect(toasts()).toHaveLength(1);
  act(() => tasks.focus());
  await pass(7000);
  expect(toasts()).toHaveLength(0);
  // It went by itself, and the focus is where the person put it.
  expect(document.activeElement).toBe(tasks);
});

test("AC2: the pointer in the list of toasts, and not on this one, does not hold it", async () => {
  const { opens } = await open();
  await opens();
  fireEvent.mouseEnter(screen.getByRole("region", { name: "Notifications" }));
  await pass(6200);
  expect(toasts()).toHaveLength(0);
});

test("AC3: in a tab that is not visible its time waits for the person", async () => {
  const { opens } = await open();
  await see("hidden");
  await opens();
  await pass(600_000);
  await see("visible");
  expect(toasts()).toHaveLength(1);
  await pass(5000);
  expect(toasts()).toHaveLength(1);
  await pass(1200);
  expect(toasts()).toHaveLength(0);
});

test.each([
  ["its gate is answered", false],
  ["its task ends", true],
])("AC4: it goes at once when %s", async (_, ended) => {
  const { opens, closeGate } = await open();
  await opens();
  fireEvent.pointerEnter(theToast());
  act(() => closeGate(ended));
  await pass(READ_MS);
  expect(toasts()).toHaveLength(0);
});

test("AC4: the toast of several gates goes with the last of them", async () => {
  const { opens, closeGate } = await open();
  await opens(2);
  act(() => closeGate());
  await pass(READ_MS);
  expect(words()).toEqual([expect.stringContaining("2 gates opened")]);
  act(() => closeGate());
  await pass(READ_MS);
  expect(toasts()).toHaveLength(0);
});

test("AC5, AC6: of gates that open one after another only the newest has a toast, with its own six seconds, and the sidebar counts each from its first moment", async () => {
  const { opens, closeGate } = await open();
  // What the page is at every change of it: how many toasts there are, and the count beside them.
  const seen: [toasts: number, words: string, count: string | null][] = [];
  const watch = new MutationObserver(() => {
    const [first] = words();
    seen.push([toasts().length, first ?? "", waiting()]);
  });
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  await opens();
  const element = theToast();
  await pass(3000);
  await opens();
  await pass(3000);
  await opens(3);
  watch.disconnect();
  const shown = seen.filter(([, said]) => said !== "");
  expect(new Set(shown.map(([many]) => many))).toEqual(new Set([1]));
  expect(shown[0]?.[2]).toBe("Tasks, 3 waiting on you");
  const several = shown.find(([, said]) => said.includes("3 gates opened"));
  expect(several?.[2]).toBe("Tasks, 7 waiting on you");
  // The words change in the place that was there, so they are read out once.
  expect(theToast()).toBe(element);
  await pass(5000);
  expect(toasts()).toHaveLength(1);
  await pass(1000);
  expect(toasts()).toHaveLength(0);
  // One that has gone by itself is not missed when its gates are answered.
  act(() => closeGate());
  await pass(READ_MS);
  expect(toasts()).toHaveLength(0);
});
