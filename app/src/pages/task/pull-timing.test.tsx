/**
 * When the page of a task reads its pull request again: as often as the server says, only while the
 * page is seen, and at once when it is seen again. All of it on a clock of the test.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Ask } from "../../data/reads.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { PullOfState } from "./pull-card.testing.tsx";
import { PullLive } from "./pull-live.tsx";

let seen: DocumentVisibilityState = "visible";

beforeEach(() => {
  seen = "visible";
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => seen);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const look = (state: DocumentVisibilityState) =>
  act(async () => {
    seen = state;
    window.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
  });

/**
 * Opens the page, or the card of its pull request alone, and gives the count of its reads of the
 * forge since; `down` makes them fail.
 */
async function open(state: string, says?: Ask, card = false) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const forge = { reads: 0, down: false, says: says ?? server.services.ask };
  const ask: typeof server.services.ask = (path, ...rest) => {
    if (!path.includes("/pull-requests"))
      return server.services.ask(path, ...rest);
    forge.reads += 1;
    return forge.down
      ? Promise.resolve(new Response("{}", { status: 500 }))
      : forge.says(path, ...rest);
  };
  const services = { ...server.services, ask };
  render(
    card ? <PullOfState services={services} /> : <Shell services={services} />,
  );
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass(500);
  const line = screen.queryByRole("button", { name: "CI checks" });
  if (line !== null) fireEvent.click(line);
  expect(forge.reads).toBeGreaterThan(0);
  forge.reads = 0;
  return forge;
}

const openCard = (state: string) => open(state, undefined, true);

const checks = () =>
  document.querySelector(".ofs-pull-checks")?.textContent ?? "";

const main = () => screen.getByRole("main").textContent;

const firstTime = () =>
  document.querySelector(".ofs-pull-check-time")?.textContent;

test("a part of the page that is opened reads nothing of its own", async () => {
  const forge = await open("delivered");
  const tab = screen.getByRole("tab", { name: /^Artifacts/ });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  await pass(1000);
  expect(tab.getAttribute("aria-selected")).toBe("true");
  expect(forge.reads).toBe(0);
});

test("while a check is under way it is read again every 12 seconds", async () => {
  const forge = await open("delivered");
  await pass(11_000);
  expect(forge.reads).toBe(0);
  await pass(1000);
  expect(forge.reads).toBe(1);
  await pass(12_000);
  expect(forge.reads).toBe(2);
});

test("a reading from minutes ago is on the page at once, and the new one takes its place when it came", async () => {
  const forge = await openCard("checks-kept");
  expect(checks()).toContain("read 5m ago");
  const time = firstTime();
  await pass(1000);
  // Asked again four times a second, of the control room's own server.
  expect(forge.reads).toBe(4);
  expect(firstTime()).toBe(time);
  const fresh = seededServer("task/delivered");
  if (fresh === undefined) throw new Error("no state delivered");
  forge.says = fresh.services.ask;
  await pass(500);
  expect(checks()).toContain("read 4s ago");
  expect(checks()).not.toContain("5m ago");
  expect(
    document.querySelector(".ofs-pull-check[data-look=live]"),
  ).not.toBeNull();
  forge.reads = 0;
  await pass(11_000);
  expect(forge.reads).toBe(0);
});

const unfoldFiles = () =>
  fireEvent.click(screen.getByRole("button", { name: "Files changed" }));

test("the files are said to be read until the forge has answered, and are never the commits' for a moment", async () => {
  const forge = await open("changes-files");
  unfoldFiles();
  expect(main()).toContain("against its target");
  cleanup();
  const logged = seededServer("task/pull-logged");
  if (logged === undefined) throw new Error("no state pull-logged");
  const later = await open("changes-files", logged.services.ask);
  expect(main()).toContain("Reading what the pull request changes.");
  later.says = forge.says;
  await pass(250);
  unfoldFiles();
  expect(main()).toContain("against its target");
});

test("an open one whose checks have ended is read again each minute", async () => {
  const forge = await open("checks-passed");
  await pass(59_000);
  expect(forge.reads).toBe(0);
  await pass(1000);
  expect(forge.reads).toBe(1);
});

test("a merged one whose checks have ended is not read again", async () => {
  const forge = await open("pull-merged");
  await pass(600_000);
  expect(forge.reads).toBe(0);
});

test("a hidden tab reads nothing, and reads at once when it is seen again", async () => {
  const forge = await open("delivered");
  await look("hidden");
  await pass(120_000);
  expect(forge.reads).toBe(0);
  await look("visible");
  expect(forge.reads).toBe(1);
});

test("a merged one is not read again when its tab is seen again", async () => {
  const forge = await open("pull-merged");
  await look("hidden");
  await pass(120_000);
  await look("visible");
  await pass(1000);
  expect(forge.reads).toBe(0);
});

test("a running check's time counts on each second, and a screen reader is not told", async () => {
  await openCard("delivered");
  expect(firstTime()).toBe("2m 14s");
  await pass(3000);
  expect(firstTime()).toBe("2m 17s");
  const time = document.querySelector(".ofs-pull-check-time");
  expect(time?.closest("[role=status], [aria-live]")).toBeNull();
  expect(screen.getAllByRole("status").map((one) => one.textContent)).toContain(
    "2/3 checks passed",
  );
});

test("when the control room's server stops answering, what was read stays and says so", async () => {
  const forge = await openCard("delivered");
  forge.down = true;
  await pass(14_000);
  expect(checks()).toContain("the control room's server did not answer");
  expect(checks()).toContain("2/3 checks passed");
  forge.down = false;
  await pass(12_000);
  expect(checks()).not.toContain("did not answer");
});

test("a card that is drawn long after the answer came says the age of the reading, not its own", () => {
  const readAt = "2026-01-15T10:41:56.000Z";
  render(
    <PullLive
      pull={{ number: 132, state: "open" }}
      live={{
        answered: {
          now: Date.parse("2026-01-15T10:42:00.000Z"),
          here: Date.now() - 180_000,
        },
        pull: {
          url: "https://github.com/example-org/storefront/pull/132",
          number: 132,
          reading: {
            readAt,
            title: "",
            body: "",
            state: "open",
            commit: "7c2e9a1f00aa12",
            standing: "current",
            checks: [],
            unread: 0,
          },
        },
      }}
    />,
  );
  expect(checks()).toContain("read 3m ago");
});
