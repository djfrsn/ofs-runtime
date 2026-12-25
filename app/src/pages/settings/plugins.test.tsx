/** Settings, Integrations, Plugins: what it says of the plugins of a factory, over a made-up server. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PLUGINS } from "../../contributions/seed.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import {
  countsOf,
  elsewhereWords,
  factsOf,
  inText,
  missingWords,
  recordsWords,
  skippedWords,
  stateOf,
} from "./plugin-words.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function open(state: string) {
  const server = seededServer(`settings/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./settings.tsx"));
  await act(() => import("../../contributions/slots.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  return server;
}

const NEEDS_NOTHING = { missing: [] };

const section = () =>
  within(screen.getByRole("main")).getByRole("region", { name: "Plugins" });

const byId = (id: string) => {
  const found = PLUGINS.find((plugin) => plugin.id === id);
  if (found?.enabled === undefined) throw new Error(`${id} is not enabled`);
  return { plugin: found, enabled: found.enabled };
};

test("each enabled plugin has a card with its state, and what can be done with it", async () => {
  const server = await open("integrations-plugins");
  const cards = within(section()).getByRole("list", {
    name: "Plugins enabled for this factory",
  });
  const names = within(cards)
    .getAllByRole("heading", { level: 3 })
    .map((heading) => heading.textContent);
  expect(names).toEqual([
    "Broken view",
    "Checks",
    "Late",
    "Asks for more",
    "New here",
    "Slow sync",
    "Needs a token",
  ]);
  const words = cards.textContent ?? "";
  for (const word of [
    "Up to date",
    "Behind · retrying",
    "Not started",
    "Never synced",
    "Paused",
  ])
    expect(words).toContain(word);
  // Skipped events are a warning of the plugin they were left out for, not a failure.
  expect(words).toContain(
    "2 events were left out because the runtime could not publish them: the last a task.completed, 30m ago (a newer runtime wrote it). The plugin did not fail.",
  );
  expect(words).toContain("ofs plugin doctor example.slow");
  const off = (name: RegExp) =>
    within(cards)
      .getAllByRole("button", { name })
      .map((button) => button.getAttribute("aria-disabled"));
  // Syncing at once is not built; disabling is, and enabling again where that puts it right.
  expect(off(/^Sync now/)).toEqual(Array.from({ length: 7 }, () => "true"));
  expect(off(/^Disable on this factory/)).toEqual(
    Array.from({ length: 7 }, () => null),
  );
  expect(off(/^Enable again/)).toEqual([null, null]);
  expect(server.sent).toEqual([]);
});

test("a plugin that lacks something says that it is not started, what it needs, and the command", async () => {
  await open("integrations-plugins");
  const card = within(section())
    .getByRole("heading", { level: 3, name: "Needs a token" })
    .closest("li");
  const words = card?.textContent ?? "";
  expect(words).toContain("Not started");
  expect(words).toContain(
    "It is not started until it has a valid value for the credential token.",
  );
  expect(words).toContain(
    "ofs plugin set example.token token --from-env <variable>",
  );
  expect(words).not.toContain("Up to date");
  expect(words).not.toContain("With the next event");
  expect(
    missingWords({
      missing: [
        { kind: "setting", name: "site", command: "" },
        { kind: "credential", name: "token", command: "" },
      ],
    }),
  ).toBe("the setting site and the credential token");
});

test("under the cards: what the plugins add, those not enabled here, and records kept of one that is gone", async () => {
  await open("integrations-plugins");
  const words = section().textContent ?? "";
  expect(words).toContain("What plugins add for this factory");
  expect(words).toContain("Health of the checks");
  expect(words).toContain("Quiet (example.quiet 0.1.0)");
  expect(words).toContain("Installed, enabled for 1 other factory");
  expect(words).toContain("Linked, not enabled");
  expect(words).toContain("example.gone");
  expect(words).toContain("4 records kept");
  expect(words).toContain("ofs plugin uninstall <id> --purge");
  expect(words).toContain("Could not be read: example.unread");
  expect(words).toContain("ofs plugin disable <id> --factory storefront");
});

test("a factory without a plugin says so, and one whose plugins cannot be read says that", async () => {
  await open("integrations-no-plugin");
  expect(section().textContent).toContain(
    "No plugin is enabled for this factory.",
  );
  expect(section().textContent).not.toContain("What plugins add");
  cleanup();
  await open("integrations");
  expect(section().textContent).toContain(
    "The plugins of this machine could not be read",
  );
  expect(section().textContent).toContain("ofs plugin install <path>");
});

test("the words of a delivery: its state, its four facts, and when it is tried next", () => {
  const now = minutesAgo(0);
  expect(stateOf(NEEDS_NOTHING, byId("example.checks").enabled).word).toBe(
    "Up to date",
  );
  expect(stateOf(NEEDS_NOTHING, byId("example.more").enabled).state).toBe(
    "warn",
  );
  expect(
    factsOf(NEEDS_NOTHING, byId("example.late").enabled, now).map(
      ({ value }) => value,
    ),
  ).toEqual(["2h ago", "Not recorded", "2 failed deliveries", "In 11m"]);
  expect(
    factsOf(NEEDS_NOTHING, byId("example.slow").enabled, now).map(
      ({ value }) => value,
    ),
  ).toEqual(["Yesterday", "2h ago", "5 failed deliveries", "Paused"]);
  expect(
    factsOf(NEEDS_NOTHING, byId("example.new").enabled, now).map(
      ({ value }) => value,
    ),
  ).toEqual(["Never", "Never", "Up to date", "With the next event"]);
  expect(inText(minutesAgo(1), now)).toBe("Now");
  expect(inText(minutesAgo(-90), now)).toBe("In 2h");
  expect(inText(minutesAgo(-60 * 72), now)).toBe("In 3d");
});

test("counts say of what, in one or in many", () => {
  const { plugin, enabled } = byId("example.broken");
  expect(countsOf(plugin, enabled).map(({ of }) => of)).toEqual([
    "view",
    "kinds of event",
    "events delivered",
  ]);
  expect(recordsWords(1)).toBe("1 record kept");
  expect(elsewhereWords({ ...plugin, elsewhere: 2 })).toBe(
    "Installed, enabled for 2 other factories",
  );
  const { delivery } = byId("example.checks").enabled;
  const one = { count: 1, last: { type: "x", at: minutesAgo(0) } };
  expect(skippedWords({ ...delivery, skipped: one }, minutesAgo(0))).toBe(
    "1 event was left out because the runtime could not publish it: the last a x, just now. The plugin did not fail.",
  );
  expect(
    skippedWords(byId("example.late").enabled.delivery, ""),
  ).toBeUndefined();
});
