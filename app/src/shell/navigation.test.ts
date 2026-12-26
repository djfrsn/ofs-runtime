/** The one list the pages of a factory are drawn from. */
import { expect, test } from "vitest";
import { readAddress } from "./address.ts";
import { itemOf, navigation, written } from "./navigation.ts";

const FACTORY = "storefront-00000001";

const list = (
  proposals?: number,
  pluginPages: { id: string; title: string }[] = [],
) =>
  navigation({
    factory: FACTORY,
    proposals,
    pluginPages,
    shows: () => true,
  });

test("the pages come in the order of the design; one that is not built has no address", () => {
  expect(list().map(({ label, address }) => [label, address])).toEqual([
    ["New task", `/${FACTORY}/new-task`],
    ["Tasks", `/${FACTORY}/tasks`],
    ["Blueprint", `/${FACTORY}/blueprint`],
    ["Workers", `/${FACTORY}/workers`],
    ["Automations", `/${FACTORY}/automations`],
    ["Scorers", `/${FACTORY}/scorers`],
    ["Self-improvement", `/${FACTORY}/improvement`],
    ["Benchmarks", `/${FACTORY}/benchmarks`],
    ["Metrics", `/${FACTORY}/metrics`],
    ["Factory definition", `/${FACTORY}/definition`],
    ["Factory settings", `/${FACTORY}/settings`],
  ]);
});

test("a page that is not shown has no item, and its count goes with it", () => {
  const items = navigation({
    factory: FACTORY,
    proposals: 3,
    pluginPages: [],
    shows: (page) => page !== "improvement",
  });
  expect(items).toHaveLength(10);
  expect(items.filter(({ count }) => count)).toEqual([]);
});

test("proposals are counted at Self-improvement, and nothing elsewhere", () => {
  const counted = (proposals?: number) =>
    list(proposals)
      .filter(({ count }) => count)
      .map(({ id, count }) => [id, count]);
  expect(counted(0)).toEqual([
    ["improvement", { value: 0, label: "proposals to answer" }],
  ]);
  expect(counted(1)).toEqual([
    ["improvement", { value: 1, label: "proposal to answer" }],
  ]);
  // A number that is not known is no count.
  expect(counted()).toEqual([]);
});

test("a count is written out up to 99, and is 99+ over it", () => {
  expect([0, 99, 100].map(written)).toEqual(["0", "99", "99+"]);
});

test("a plugin's view comes before the factory's definition, by id, with an address that is read back as it", () => {
  const all = list(undefined, [
    { id: "example.qa/quality", title: "Quality" },
    { id: "example.cost/budget", title: "Budget" },
  ]);
  const items = all.slice(9, 11);
  expect(items.map(({ label, icon, from }) => [label, icon, from])).toEqual([
    ["Budget", "view", "example.cost"],
    ["Quality", "view", "example.qa"],
  ]);
  expect(all.at(-1)?.label).toBe("Factory settings");
  for (const { id, address = "" } of items)
    expect(itemOf(readAddress(address))).toBe(id);
});

test("the Inbox is under Tasks, and an address of no page under nothing", () => {
  expect(itemOf(readAddress(`/${FACTORY}/inbox`))).toBe("tasks");
  expect(itemOf(readAddress(`/${FACTORY}/tasks/t-1`))).toBe("tasks");
  expect(itemOf(readAddress("/"))).toBeUndefined();
});
