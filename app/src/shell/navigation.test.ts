/** The one list the navigation is drawn from. */
import { expect, test } from "vitest";
import { readAddress } from "./address.ts";
import { itemOf, navigation, wordsOf } from "./navigation.ts";

const FACTORY = "storefront-00000001";

const list = (
  counts: { gates?: number; proposals?: number } = {},
  pluginPages: { id: string; title: string }[] = [],
) =>
  navigation({
    factory: FACTORY,
    counts: { gates: counts.gates, proposals: counts.proposals },
    pluginPages,
  });

test("the runtime's pages come in their order, each with its label and address", () => {
  expect(list().map(({ label, address }) => [label, address])).toEqual(
    [
      "Dashboard",
      "Inbox",
      "Tasks",
      "Blueprint",
      "Metrics",
      "Benchmarks",
      "Improvement",
      "Settings",
    ].map((label) => [label, `/${FACTORY}/${label.toLowerCase()}`]),
  );
});

test("open gates are counted at the Inbox and proposals at Improvement, and nothing elsewhere", () => {
  const counted = list({ gates: 1, proposals: 0 }).filter(({ count }) => count);
  expect(counted.map(({ id, count }) => [id, count])).toEqual([
    ["inbox", { value: 1, label: "open gate" }],
    ["improvement", { value: 0, label: "proposals to answer" }],
  ]);
});

test("the words of an item hold its count, 99+ over 99, and none while it is not known", () => {
  const inbox = (gates?: number) => {
    const item = list(gates === undefined ? {} : { gates })[1];
    return item && wordsOf(item);
  };
  expect(inbox()).toBe("Inbox");
  expect(inbox(0)).toBe("Inbox, 0 open gates");
  expect(inbox(99)).toBe("Inbox, 99 open gates");
  expect(inbox(100)).toBe("Inbox, 99+ open gates");
});

test("a plugin's page comes after them, by id, with an address that is read back as it", () => {
  const items = list({}, [
    { id: "example.qa/quality", title: "Quality" },
    { id: "example.cost/budget", title: "Budget" },
  ]).slice(8);
  expect(items.map(({ label, icon }) => [label, icon])).toEqual([
    ["Budget", "plugin"],
    ["Quality", "plugin"],
  ]);
  for (const { id, address = "" } of items)
    expect(itemOf(readAddress(address))).toBe(id);
});

test("without a factory no item has an address", () => {
  const items = navigation({
    factory: undefined,
    counts: { gates: undefined, proposals: undefined },
    pluginPages: [{ id: "example.qa/quality", title: "Quality" }],
  });
  expect(items.filter(({ address }) => address !== undefined)).toEqual([]);
});
