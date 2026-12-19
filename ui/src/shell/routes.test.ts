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

test("a view writes its query in place, and those who follow the address are told", () => {
  window.location.hash = "#/numbers";
  const length = window.history.length;
  const seen: Route[] = [];
  const again: Route[] = [];
  const stop = onAddressChange((route) => seen.push(route));
  const stopAgain = onAddressChange((route) => again.push(route));

  replaceAddress("#/numbers?range=30d");
  expect(window.location.hash).toBe("#/numbers?range=30d");
  expect(window.history.length).toBe(length);
  expect(currentRoute().query.get("range")).toBe("30d");
  expect(seen.map((route) => route.path)).toEqual(["/numbers?range=30d"]);

  replaceAddress("#/numbers?range=30d");
  expect(seen).toHaveLength(1);

  window.dispatchEvent(new HashChangeEvent("hashchange"));
  expect(seen).toHaveLength(2);
  expect(seen[1]?.view).toBe("numbers");

  stopAgain();
  replaceAddress("#/numbers?range=7d");
  expect(seen.map((route) => route.query.get("range"))).toEqual([
    "30d",
    "30d",
    "7d",
  ]);
  expect(again).toHaveLength(2);

  stop();
  replaceAddress("#/numbers");
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  expect(seen).toHaveLength(3);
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
