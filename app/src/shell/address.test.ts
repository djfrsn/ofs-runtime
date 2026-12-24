/** What each address names, and where each address of the page before this one leads. */
import { expect, test } from "vitest";
import {
  pageAddress,
  PAGES,
  readAddress,
  readOldAddress,
  taskAddress,
  viewAddress,
} from "./address.ts";
import { leadOf } from "./start.ts";

const SHOP = "storefront-00000001";
const DOCS = "docs-site-00000002";

test("every address the page writes is read back as what it names", () => {
  for (const page of PAGES)
    expect(readAddress(pageAddress(SHOP, page))).toEqual({
      kind: "page",
      factory: SHOP,
      page,
    });
  const task = { kind: "page", factory: SHOP, page: "tasks", task: "t-1" };
  expect(readAddress(taskAddress(SHOP, "t-1"))).toEqual(task);
  expect(readAddress(taskAddress(SHOP, "t-1", "e-9"))).toEqual({
    ...task,
    event: "e-9",
  });
  expect(readAddress(viewAddress(SHOP, "example.qa/quality"))).toEqual({
    kind: "view",
    factory: SHOP,
    view: "example.qa/quality",
  });
  // A page may name something of its own after it: the parts are the page's to read.
  const deeper = pageAddress(SHOP, "improvement", "p 1", "more");
  expect(deeper).toBe(`/${SHOP}/improvement/p%201/more`);
  expect(readAddress(deeper)).toEqual({
    kind: "page",
    factory: SHOP,
    page: "improvement",
    rest: ["p 1", "more"],
  });
  expect(readAddress(`/${SHOP}`)).toMatchObject({ page: "dashboard" });
  expect(readAddress(`/${SHOP}/inbox/?a=b#c`)).toMatchObject({ page: "inbox" });
});

test("an address that names nothing is known as that, with the factory it begins with", () => {
  for (const rest of [
    "nothing",
    "tasks/t-1/events",
    "tasks/t-1/other/e-9",
    "tasks/t-1/events/e-9/more",
    "views/one-name",
    "%E0%A4%A",
  ])
    expect(readAddress(`/${SHOP}/${rest}`), rest).toEqual({
      kind: "unknown",
      factory: SHOP,
    });
  expect(readAddress("/#/tasks")).toEqual({ kind: "start", hash: "#/tasks" });
});

/** Every form an address of the page before this one had, with the parameters its views read. */
test.each([
  ["", `/${SHOP}/dashboard`],
  ["#/", `/${SHOP}/dashboard`],
  ["#/tasks", `/${SHOP}/all-tasks`],
  ["#/tasks?status=failed", `/${SHOP}/all-tasks?status=failed`],
  [`#/tasks?factory=${DOCS}&status=failed`, `/${DOCS}/tasks?status=failed`],
  ["#/tasks?ids=t-1,t-2", `/${DOCS}/tasks?ids=t-1%2Ct-2`],
  ["#/task/t-1", `/${DOCS}/tasks/t-1`],
  ["#/task/t-1/e-e-9", `/${DOCS}/tasks/t-1/events/e-9`],
  // What was of every factory still is, unless the address named one.
  ["#/inbox", `/${SHOP}/dashboard`],
  [`#/inbox?factory=${DOCS}`, `/${DOCS}/inbox`],
  ["#/factory", `/${SHOP}/blueprint`],
  [`#/factory/${DOCS}`, `/${DOCS}/blueprint`],
  [`#/factory/${DOCS}?stage=review`, `/${DOCS}/blueprint?stage=review`],
  ["#/numbers", `/${SHOP}/metrics`],
  [`#/numbers?factory=${DOCS}&days=30`, `/${DOCS}/metrics?days=30`],
  ["#/measure", `/${SHOP}/benchmarks`],
  ["#/measure?run=r-1", `/${DOCS}/benchmarks?run=r-1`],
  ["#/improve", `/${SHOP}/improvement`],
  [`#/improve?factory=${DOCS}`, `/${DOCS}/improvement`],
])("the old address %j leads to %s", (hash, address) => {
  // What a task or a run names is of the second factory.
  expect(leadOf(hash, SHOP, DOCS)).toEqual({
    kind: "to",
    address,
    outside: false,
  });
  expect(readAddress(address).kind).toBe("page");
});

test("the old kit leads to the workbench, outside the frame", () => {
  expect(leadOf("#/kit", SHOP, undefined)).toEqual({
    kind: "to",
    address: "/workbench",
    outside: true,
  });
});

test("an old address waits for the factory of its task, and leads nowhere without one", () => {
  expect(leadOf("#/task/t-1", SHOP, undefined)).toEqual({ kind: "reading" });
  expect(leadOf("#/task/t-1", SHOP, null)).toEqual({ kind: "nowhere" });
});

test.each([
  "#page",
  "#/none",
  "#/task",
  "#/task/",
  "#/task/t-1/x-1",
  "#/task/t-1/e-e-9/more",
  "#/inbox/deeper",
  "#/kit/more",
])("%j never was an address", (hash) => {
  expect(readOldAddress(hash)).toBeUndefined();
  expect(leadOf(hash, SHOP, DOCS)).toEqual({ kind: "nowhere" });
});
