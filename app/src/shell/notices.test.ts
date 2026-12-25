/** Notices through the browser's own `Notification`, which is played here; the page's use of them: `pages/settings/changes.test.tsx`. */
import { afterEach, expect, test, vi } from "vitest";
import { browserNotices, keepNotices, noticesKept } from "./notices.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a notice is shown with its tag, and a press brings the window to the front and goes there", async () => {
  const made: Played[] = [];
  class Played extends EventTarget {
    static readonly permission = "default";
    static readonly requestPermission = async () => "granted";
    readonly said: unknown[];
    readonly close = vi.fn();
    constructor(...said: unknown[]) {
      super();
      this.said = said;
      made.push(this);
    }
  }
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("Notification", Played);
  const front = vi.spyOn(window, "focus").mockImplementation(() => {});
  const notices = browserNotices(window);
  expect(notices.allowed()).toBe("default");
  expect(await notices.ask()).toBe("granted");
  const open = vi.fn();
  notices.show({ title: "A gate is open", body: "In shop", tag: "g-1", open });
  expect(made.map(({ said }) => said)).toEqual([
    ["A gate is open", { body: "In shop", tag: "g-1" }],
  ]);
  expect(open).not.toHaveBeenCalled();
  made[0]?.dispatchEvent(new Event("click"));
  expect(front).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledOnce();
  expect(made[0]?.close).toHaveBeenCalledOnce();
});

test("a page the browser does not trust has none, and one that cannot show any goes on", async () => {
  vi.stubGlobal("isSecureContext", false);
  const without = browserNotices(window);
  expect(without.allowed()).toBe("none");
  expect(await without.ask()).toBe("none");
  vi.stubGlobal("Notification", function refuses() {
    throw new TypeError("only a service worker shows one here");
  });
  const notice = { title: "x", body: "", tag: "x", open: () => {} };
  expect(() => without.show(notice)).not.toThrow();
});

const blocked = () => {
  throw new Error("storage is blocked");
};

test("a browser that keeps nothing has them off", () => {
  expect(noticesKept(blocked)).toBe(false);
  expect(keepNotices(blocked, true)).toBe(false);
});
