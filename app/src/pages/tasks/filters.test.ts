/** The filters as the address says them, and back. */
import { expect, test } from "vitest";
import { filtersSearch, NO_FILTERS, narrowed, readFilters } from "./filters.ts";

test("an address with no search has no filter, and no filter writes no search", () => {
  expect(readFilters("")).toEqual(NO_FILTERS);
  expect(filtersSearch(NO_FILTERS)).toBe("");
});

test("every filter is read from the address and written back as it was", () => {
  const search =
    "?status=failed&factory=docs-1&stage=implement&trigger=by%3Aissues&q=check+out&ids=t-1%2Ct-2&sort=cost";
  const filters = readFilters(search);
  expect(filters).toEqual({
    tab: "failed",
    by: "all",
    factory: "docs-1",
    stage: "implement",
    trigger: "by:issues",
    q: "check out",
    ids: ["t-1", "t-2"],
    sort: "cost",
  });
  expect(filtersSearch(filters)).toBe(search);
});

test("who finished the tasks narrows the tab Completed alone", () => {
  const search = "?status=completed&by=hand";
  expect(readFilters(search)).toMatchObject({ tab: "completed", by: "hand" });
  expect(filtersSearch(readFilters(search))).toBe(search);
  // On the list of every factory, beside the factory.
  const both = `${search}&factory=docs-1`;
  expect(filtersSearch(readFilters(both))).toBe(both);
  expect(readFilters("?status=failed&by=hand").by).toBe("all");
  expect(readFilters("?status=completed&by=nobody").by).toBe("all");
  expect(filtersSearch({ ...NO_FILTERS, by: "hand" })).toBe("");
});

test("a link of the page before this one still leads to its list", () => {
  expect(readFilters("?status=waiting_retry").tab).toBe("waiting");
  expect(readFilters("?status=held&view=board&factory=x").tab).toBe("held");
});

test("what the page does not know is read as no filter", () => {
  expect(readFilters("?status=paused&sort=best&ids=,,")).toEqual(NO_FILTERS);
});

test("the tab and the order alone do not narrow the list", () => {
  expect(narrowed({ ...NO_FILTERS, tab: "failed", sort: "cost" })).toBe(false);
  expect(narrowed({ ...NO_FILTERS, q: "  " })).toBe(false);
  expect(narrowed({ ...NO_FILTERS, q: "a" })).toBe(true);
  expect(narrowed({ ...NO_FILTERS, factory: "docs-1" })).toBe(true);
  expect(narrowed({ ...NO_FILTERS, stage: "spec" })).toBe(true);
  expect(narrowed({ ...NO_FILTERS, trigger: "manual" })).toBe(true);
  expect(narrowed({ ...NO_FILTERS, ids: ["t-1"] })).toBe(true);
});

test("the tab of blocked tasks and the orders the metrics link to are kept in the address", () => {
  for (const search of [
    "?status=blocked",
    "?ids=t-1%2Ct-2&sort=slowest",
    "?ids=t-1%2Ct-2&sort=stage",
  ])
    expect(filtersSearch(readFilters(search))).toBe(search);
});
