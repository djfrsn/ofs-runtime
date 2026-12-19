import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "./app.tsx";
import { fakeServices, json, memoryThemeStore } from "./testing/fakes.ts";
import type { ThemeId } from "./theme/themes.ts";

const COUNT = { now: "2026-03-08T12:00:00Z", open: 3, failed: 1, needsYou: 4 };

function renderApp(hash = "#/", theme: ThemeId = "default") {
  window.location.hash = hash;
  const answers = new Map([
    ["/api/inbox/count", json(COUNT)],
    ["/api/overview", json({ error: "not in this test" }, 500)],
  ]);
  const fakes = fakeServices(answers);
  const store = memoryThemeStore();
  render(
    <App services={fakes.services} initialTheme={theme} themeStore={store} />,
  );
  return { ...fakes, store };
}

function badge(): HTMLElement {
  return screen.getByText(/^event feed:/);
}

function go(hash: string): void {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
}

test("the page has one main region, the product's name and the eight views' navigation", () => {
  renderApp();
  expect(screen.getAllByRole("main")).toHaveLength(1);
  expect(
    screen.getByRole("link", { name: "ofs control room: overview" }),
  ).toBeTruthy();
  const nav = screen.getByRole("navigation", { name: "Views" });
  const labels = within(nav)
    .getAllByRole("link")
    .map((link) => link.getAttribute("title"));
  expect(labels).toEqual([
    "Overview",
    "Tasks",
    "Inbox",
    "Map",
    "Numbers",
    "Measure",
    "Improve",
  ]);
  expect(screen.getByText("read-only")).toBeTruthy();
  expect(screen.getByText(/^event feed:/)).toBeTruthy();
});

test("the inbox's count says what it counts, and the title carries what needs a person", async () => {
  renderApp();
  await screen.findByTitle("3 open gates");
  expect(screen.getByTitle("3 open gates").textContent).toBe("3 open gates");
  await waitFor(() =>
    expect(document.title).toBe("(4) Overview · ofs control room"),
  );
});

test("a view not built yet says so plainly, under the right navigation entry", () => {
  renderApp("#/task/t-1");
  expect(
    screen.getByRole("heading", { level: 1, name: "Task: not built yet" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "Tasks" }).getAttribute("aria-current"),
  ).toBe("page");
  go("#/numbers?range=30d");
  expect(
    screen.getByRole("heading", { level: 1, name: "Numbers: not built yet" }),
  ).toBeTruthy();
});

test("an address that is no view says so and links to the overview", () => {
  renderApp("#/nowhere");
  expect(
    screen.getByRole("heading", { level: 1, name: "No such page" }),
  ).toBeTruthy();
  expect(
    screen.getByText(
      "This address is not a view of the control room: #/nowhere",
    ),
  ).toBeTruthy();
});

test("the theme switcher sets the root's data-theme and stores the choice", () => {
  const { store } = renderApp("#/", "terminal");
  expect(document.documentElement.getAttribute("data-theme")).toBe("terminal");
  const select = screen.getByRole("combobox", { name: "Theme" });
  fireEvent.change(select, { target: { value: "soft" } });
  expect(document.documentElement.getAttribute("data-theme")).toBe("soft");
  expect(store.written).toEqual(["soft"]);
  fireEvent.change(select, { target: { value: "nonsense" } });
  expect(store.written).toEqual(["soft"]);
});

test("the feed badge names the event feed, live or not", () => {
  const { source } = renderApp();
  expect(badge().textContent).toMatch(
    /^event feed: not live since \d\d:\d\d:\d\d · retrying$/,
  );
  act(() => source.connection().onHello());
  expect(badge().textContent).toBe("event feed: live");
});

test("the skip link moves focus to the view", () => {
  renderApp();
  fireEvent.click(screen.getByText("Skip to content"));
  expect(document.activeElement).toBe(screen.getByRole("main"));
});

test("the kit page shows every component, with markup in samples as text", () => {
  renderApp("#/kit");
  const container = document.body;
  expect(screen.getByRole("heading", { level: 1, name: "Kit" })).toBeTruthy();
  expect(screen.getByRole("radiogroup", { name: "Range" })).toBeTruthy();
  expect(screen.getAllByRole("table")).toHaveLength(2);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("<img src=x> is shown as text")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pressed 0 times" }));
  expect(screen.getByRole("button", { name: "Pressed 1 times" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  fireEvent.click(screen.getByRole("radio", { name: "All" }));
  expect(
    screen.getByRole("radio", { name: "All" }).getAttribute("aria-checked"),
  ).toBe("true");
});
