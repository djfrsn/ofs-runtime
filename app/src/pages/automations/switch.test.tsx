/** The switch on the page of an automation, in the frame over its made-up server. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AutomationSwitchBody } from "../../../../src/app/act-automation-file.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { SHOP } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`automations/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./automations.tsx"));
  await pass();
  return server;
}

/** The page is hidden from who does not see while a dialog is over it. */
const toggle = () =>
  screen.getByRole("switch", { name: /^(On|Off): /, hidden: true });
const label = () => toggle().closest(".kit-choice")?.textContent;
const flip = async () => {
  fireEvent.click(toggle());
  await pass();
};
const press = async (name: string) => {
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name }),
  );
  await pass();
};
const toasts = () =>
  screen.getByRole("region", { name: "Notifications" }).textContent;

test("switching on shows the line that is written, writes it once it is confirmed, and shows what the file says then", async () => {
  const server = await open("one-switched");
  expect(toggle()).toHaveProperty("checked", false);
  expect(toggle().getAttribute("aria-label")).toBe("Off: stale-branches");
  expect(label()).toBe("Off");
  await flip();
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("Switch stale-branches on?");
  expect(dialog.textContent).toContain(
    "automations/stale-branches/automation.md",
  );
  expect(dialog.textContent).toContain("enabled: true");
  // Nothing is written, and nothing drawn as written, before that.
  expect(server.sent).toEqual([]);
  expect(toggle()).toHaveProperty("checked", false);
  await press("Switch on");
  const [[path, body] = [], ...more] = server.sent;
  expect(path).toBe("/api/act/automation/switch");
  expect(AutomationSwitchBody.parse(body)).toEqual({
    factory: SHOP.id,
    automation: "stale-branches",
    on: true,
  });
  expect(more).toEqual([]);
  // By its name: the notification is a dialog too.
  expect(screen.queryByRole("dialog", { name: /^Switch/ })).toBe(null);
  expect(toggle()).toHaveProperty("checked", true);
  expect(toggle().getAttribute("aria-label")).toBe("On: stale-branches");
  expect(label()).toBe("On");
  expect(toasts()).toContain("stale-branches is switched on");
});

/** A server whose file says already what is asked for. */
const send = () => Promise.resolve(Response.json({ changed: false }));

test("a file that said so already is not called written", async () => {
  const server = seededServer("automations/one-switched");
  if (server === undefined) throw new Error("no state one-switched");
  render(<Shell services={{ ...server.services, send }} />);
  await act(() => import("./automations.tsx"));
  await pass();
  await flip();
  await press("Switch on");
  expect(toasts()).toContain("automation.md said so already");
  expect(toasts()).not.toContain("Commit");
});

test("Cancel writes nothing, and a refusal says why and leaves the switch as the file has it", async () => {
  const server = await open("one-switch-refused");
  await flip();
  await press("Cancel");
  expect(server.sent).toEqual([]);
  await flip();
  await press("Switch on");
  expect(server.sent).toHaveLength(1);
  expect(toasts()).toContain("stale-branches was not switched on");
  expect(toasts()).toContain("is read from the branch main");
  expect(toggle()).toHaveProperty("checked", false);
});

test.each([
  ["one-delegate", "acts as the delegate foreman-bot, and only a person"],
  ["one-read-only", "was started with --read-only"],
])(
  "%s: the switch says why it cannot, and sends nothing (AC6)",
  async (state, why) => {
    const server = await open(state);
    await flip();
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain(why);
    expect(within(dialog).queryByRole("button", { name: /^Switch/ })).toBe(
      null,
    );
    expect(server.sent).toEqual([]);
  },
);
