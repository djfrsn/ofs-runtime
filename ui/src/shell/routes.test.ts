import { expect, test } from "vitest";
import {
  currentRoute,
  navGroup,
  onAddressChange,
  parseRoute,
  replaceAddress,
  type Route,
  viewTitle,
} from "./routes.ts";

test("a view writes its query in place, without a history entry and without telling itself", () => {
  window.location.hash = "#/numbers";
  const length = window.history.length;
  const seen: Route[] = [];
  const stop = onAddressChange((route) => seen.push(route));

  expect(replaceAddress("numbers", "#/numbers?range=30d")).toBe(true);
  expect(window.location.hash).toBe("#/numbers?range=30d");
  expect(window.history.length).toBe(length);
  expect(currentRoute().query.get("range")).toBe("30d");
  expect(replaceAddress("numbers", "#/numbers?range=30d")).toBe(false);
  expect(seen).toEqual([]);

  window.dispatchEvent(new HashChangeEvent("hashchange"));
  expect(seen.map((route) => route.path)).toEqual(["/numbers?range=30d"]);
  expect(seen[0]?.view).toBe("numbers");

  stop();
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  expect(seen).toHaveLength(1);
});

test("a late write never puts back the address of a view the person has left", () => {
  // The Map's data arrives after the person went to Tasks; the hashchange has not run yet.
  window.location.hash = "#/factory/f-1";
  window.location.hash = "#/tasks";
  expect(replaceAddress("factory", "#/factory/f-1?stage=build")).toBe(false);
  expect(window.location.hash).toBe("#/tasks");

  // Or to another factory's map: the old factory's address is not written over it.
  window.location.hash = "#/factory/f-2";
  expect(replaceAddress("factory", "#/factory/f-1?stage=build")).toBe(false);
  expect(window.location.hash).toBe("#/factory/f-2");

  // Its own factory, or the Map with no factory named yet, is written.
  expect(replaceAddress("factory", "#/factory/f-2?stage=plan")).toBe(true);
  expect(window.location.hash).toBe("#/factory/f-2?stage=plan");
  window.location.hash = "#/factory";
  expect(replaceAddress("factory", "#/factory/f-1")).toBe(true);
  expect(window.location.hash).toBe("#/factory/f-1");
});

test("the current page's addresses keep their meaning", () => {
  expect(parseRoute("").view).toBe("overview");
  expect(parseRoute("#/").view).toBe("overview");
  expect(parseRoute("#/tasks?factory=f-1&status=failed").view).toBe("tasks");
  expect(
    parseRoute("#/tasks?factory=f-1&status=failed").query.get("status"),
  ).toBe("failed");
  expect(parseRoute("#/inbox").view).toBe("inbox");
  expect(parseRoute("#/numbers?range=30d").query.get("range")).toBe("30d");
  expect(parseRoute("#/measure?run=r-1").view).toBe("measure");
  expect(parseRoute("#/improve?proposal=p-1").view).toBe("improve");
  expect(parseRoute("#/kit").view).toBe("kit");
});

test("a task and a factory carry their ids, and a task its event", () => {
  const task = parseRoute("#/task/t-abc/e-e-123");
  expect(task).toMatchObject({ view: "task", id: "t-abc", eventId: "e-e-123" });
  expect(parseRoute("#/task/t%20x").id).toBe("t x");
  expect(parseRoute("#/task/%E0%A4%A").id).toBe("%E0%A4%A");
  expect(parseRoute("#/factory")).toMatchObject({ view: "factory", id: null });
  expect(parseRoute("#/factory/f-1?stage=build")).toMatchObject({
    view: "factory",
    id: "f-1",
  });
});

test("an address that is no view is named as such", () => {
  const route = parseRoute("#/nowhere?x=1");
  expect(route.view).toBeNull();
  expect(route.path).toBe("/nowhere?x=1");
  expect(viewTitle(null)).toBe("Not found");
  expect(viewTitle("factory")).toBe("Map");
});

test("the task page is shown under Tasks in the navigation", () => {
  expect(navGroup("task")).toBe("tasks");
  expect(navGroup("inbox")).toBe("inbox");
});
