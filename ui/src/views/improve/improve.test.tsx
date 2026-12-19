import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { json } from "../../testing/fakes.ts";
import { DOCS, OPEN, show } from "./show-view.tsx";
import { MARKUP, openProposal, report } from "./test-data.ts";

beforeEach(() => {
  history.replaceState(null, "", "#/");
});

afterEach(() => {
  history.replaceState(null, "", "#/");
});

function pattern(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-pattern="${id}"]`);
  if (found === null) throw new Error(`no pattern ${id}`);
  return found;
}

test("the report shows candidates first, with the rule, what was left out, and the command a person runs", async () => {
  show("#/improve?factory=f-2", [[DOCS, json(report())]]);
  await screen.findByText("Candidates");
  expect(screen.getByRole("status").textContent).toBe(
    "8 signals counted · 2 candidates · 3 proposals",
  );
  expect(
    screen.getByText(
      /^A pattern is a candidate with at least 3 signals from 2 different tasks \(x-ofs\.improve\)\. Left out: 3 signals used by a merged or dismissed proposal\.$/,
    ),
  ).toBeTruthy();
  const ids = [...document.querySelectorAll("[data-pattern]")].map((el) =>
    el.getAttribute("data-pattern"),
  );
  expect(ids).toEqual(["p-roll", "p-limit", "p-under"]);
  const roll = pattern("p-roll");
  expect(within(roll).getByText("candidate · roll-up")).toBeTruthy();
  expect(within(roll).getByText("roll-up of 2 patterns")).toBeTruthy();
  expect(within(roll).getByText("(3 signals)")).toBeTruthy();
  expect(
    within(roll).getByText("ofs improve --pattern p-roll --factory docs-site"),
  ).toBeTruthy();
  expect(
    within(roll).getByRole("button", {
      name: "Copy: ofs improve --pattern p-roll --factory docs-site (pattern p-roll)",
    }),
  ).toBeTruthy();
  expect(
    within(roll).getByText(
      /^Only a person starts a proposal, in their own terminal/,
    ),
  ).toBeTruthy();
  expect(
    within(roll)
      .getByRole("link", {
        name: "show the tasks behind pattern p-roll: 4 tasks",
      })
      .getAttribute("href"),
  ).toBe("#/tasks?ids=t-a%2Ct-b%2Ct-c%2Ct-d");
  const limit = pattern("p-limit");
  expect(within(limit).getByText("open proposal p-limit-2")).toBeTruthy();
  expect(within(limit).queryByText(/ofs improve --pattern/)).toBeNull();
  const under = pattern("p-under");
  expect(within(under).getByText("under the thresholds")).toBeTruthy();
  expect(within(under).getByText("no task")).toBeTruthy();
});

test("factory= is read from the address, and the factory control writes it back", async () => {
  const { fetcher } = show("#/improve?factory=f-2", [
    [DOCS, json(report())],
    [
      "/api/improve?factory=f-1",
      json(
        report({
          factory: { id: "f-1", name: "storefront" },
          signals: 0,
          excluded: { used: 0, beforeSince: 0, otherTasks: 0 },
          patterns: [],
          proposals: [],
        }),
      ),
    ],
  ]);
  await screen.findByText("Candidates");
  expect(fetcher.asked).toContain(DOCS);
  const select = screen.getByRole("combobox", { name: "Factory" });
  expect(select).toHaveProperty("value", "f-2");
  select.focus();
  fireEvent.change(select, { target: { value: "f-1" } });
  expect(window.location.hash).toBe("#/improve?factory=f-1");
  await screen.findByText("No signal in this factory yet");
  expect(
    screen.getByText("ofs improve --report --factory storefront"),
  ).toBeTruthy();
  expect(document.activeElement).toBe(select);
});

test("with no factory in the address, the first registered one is shown", async () => {
  const { fetcher } = show("#/improve", [["/api/improve", json(report())]]);
  await screen.findByText("Candidates");
  expect(fetcher.asked).toEqual(["/api/improve"]);
});

test("the proposals say their state in words and symbols, and a cost not reported is never a zero", async () => {
  show("#/improve?factory=f-2", [[DOCS, json(report())]]);
  const list = await screen.findByRole("list", { name: /Proposals/ });
  const rows = within(list).getAllByRole("listitem");
  const states = rows.map((row) => {
    const badge = row.querySelector('[data-slot="proposal-state"]');
    return [
      badge?.textContent,
      badge?.querySelector("[data-icon]")?.getAttribute("data-icon"),
    ];
  });
  expect(states).toEqual([
    ["open", "proposal-open"],
    ["refused", "proposal-refused"],
    ["dismissed", "proposal-dismissed"],
  ]);
  expect(within(list).getByText("branch ofs/improve-p-limit-2")).toBeTruthy();
  expect(
    within(list).getByText("patch /home/improve/p-plan-1/proposal.patch"),
  ).toBeTruthy();
  const missing = within(list).getByText("not reported");
  expect(missing.getAttribute("data-missing")).toBe("true");
  expect(list.textContent).not.toContain("$0.00");
});

test("too little data is said as such, and no pattern is invented", async () => {
  show("#/improve?factory=f-2", [
    [
      DOCS,
      json(
        report({
          signals: 0,
          patterns: [],
          proposals: [],
          excluded: { used: 0, beforeSince: 2, otherTasks: 1 },
        }),
      ),
    ],
  ]);
  await screen.findByText("No signal in this factory yet");
  expect(document.querySelector("[data-pattern]")).toBeNull();
  expect(screen.getByText(/^A signal is one event of the log/)).toBeTruthy();
  expect(
    screen.getByText("ofs improve --report --factory docs-site"),
  ).toBeTruthy();
  expect(
    screen.getByText(
      /Left out: 2 signals outside the time window, 1 signal of other tasks\./,
    ),
  ).toBeTruthy();
  expect(
    screen.getByText(/^Nobody has started a proposal in this factory yet/),
  ).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe(
    "0 signals counted · 0 candidates · 0 proposals",
  );
});

test("signals all used by earlier proposals, and signals with no candidate, each say so", async () => {
  const { answers, source } = show("#/improve?factory=f-2", [
    [
      DOCS,
      json(
        report({
          signals: 0,
          patterns: [],
          problem: "factory.yaml: bad indent",
        }),
      ),
    ],
  ]);
  await screen.findByText("No signal is left to count in this factory");
  expect(
    screen.getByText(
      /belongs to a proposal somebody merged or dismissed \(3 signals\)/,
    ),
  ).toBeTruthy();
  expect(
    screen.getByText(/default thresholds apply: factory\.yaml: bad indent/),
  ).toBeTruthy();
  const under = report().patterns.filter((p) => !p.candidate);
  answers.set(
    DOCS,
    json(
      report({
        patterns: under,
        excluded: { used: 0, beforeSince: 0, otherTasks: 0 },
      }),
    ),
  );
  act(() => source.connection().onFactories());
  await screen.findByText("No candidate yet");
  expect(
    screen.getByText(
      /^8 signals counted in 1 pattern, and none of them repeats often enough/,
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Left out/)).toBeNull();
  answers.set(
    DOCS,
    json(report({ patterns: report().patterns.filter((p) => p.candidate) })),
  );
  act(() => source.connection().onFactories());
  await screen.findByText("Every pattern of this factory is a candidate.");
});

test("a factory whose state cannot be read, and a home with no factory, say so", async () => {
  const { answers, source } = show("#/improve?factory=f-2", [
    [
      DOCS,
      json(
        report({ unreadable: { kind: "schema", message: "a newer schema" } }),
      ),
    ],
  ]);
  await screen.findByText(
    "No report: the state of this factory cannot be read",
  );
  expect(screen.getByText("a newer schema")).toBeTruthy();
  expect(document.querySelector("[data-pattern]")).toBeNull();
  answers.set(
    DOCS,
    json(report({ factories: [], factory: { id: "", name: "" } })),
  );
  act(() => source.connection().onFactories());
  await screen.findByText("No factory is registered on this machine");
  expect(screen.getByText("ofs register <path-to-factory>")).toBeTruthy();
});

test("text from the log that holds markup is shown as text", async () => {
  const { view } = show("#/improve?factory=f-2&proposal=p-limit-2", [
    [DOCS, json(report())],
    [OPEN, json(openProposal())],
  ]);
  await screen.findByRole("region", { name: "Proposal p-limit-2" });
  expect(view.container.querySelector("script")).toBeNull();
  expect(screen.getByText(`The review stage loops ${MARKUP}`)).toBeTruthy();
  expect(
    screen.getByText(`The review stage loops ${MARKUP}. Now it asks once.`),
  ).toBeTruthy();
  expect(
    screen.getByText(`the edge answer is empty ${MARKUP}`, { exact: false }),
  ).toBeTruthy();
});

test("a new event reloads the report, not the open proposal, and keeps the reader's place", async () => {
  const { answers, source, fetcher } = show(
    "#/improve?factory=f-2&proposal=p-limit-2",
    [
      [DOCS, json(report())],
      [OPEN, json(openProposal())],
    ],
  );
  const panel = await screen.findByRole("region", {
    name: "Proposal p-limit-2",
  });
  const copy = within(panel).getByRole("button", {
    name: /^Copy: ofs improve dismiss/,
  });
  copy.focus();
  answers.set(DOCS, json(report({ signals: 9 })));
  act(() => source.connection().onFactories());
  await screen.findByText("9 signals counted · 2 candidates · 3 proposals");
  expect(fetcher.asked.filter((path) => path === OPEN)).toHaveLength(1);
  expect(document.activeElement).toBe(copy);
  expect(screen.getByRole("region", { name: "Proposal p-limit-2" })).toBe(
    panel,
  );
  answers.set(DOCS, json({ error: "gone" }, 500));
  act(() => source.connection().onFactories());
  await waitFor(() =>
    expect(fetcher.asked.filter((path) => path === DOCS)).toHaveLength(3),
  );
  expect(
    screen.getByText("9 signals counted · 2 candidates · 3 proposals"),
  ).toBeTruthy();
});

/** One event of the feed, from a task of the factory `factoryId`. */
function event(factoryId: string): string {
  return JSON.stringify({
    factoryId,
    seq: 1,
    taskId: "t-a",
    type: "turn.completed",
  });
}

test("only an event of the factory the report is of reloads it", async () => {
  const { answers, source, fetcher } = show("#/improve?factory=f-2", [
    [DOCS, json(report())],
  ]);
  await screen.findByText("Candidates");
  // The report is in; let the view take its factory's id as the filter before an event comes.
  await act(async () => {
    await Promise.resolve();
  });
  answers.set(DOCS, json(report({ signals: 9 })));
  await act(async () => {
    source.connection().onAppend(event("f-1"));
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
  expect(fetcher.asked.filter((path) => path === DOCS)).toHaveLength(1);
  act(() => source.connection().onAppend(event("f-2")));
  await screen.findByText("9 signals counted · 2 candidates · 3 proposals");
  expect(fetcher.asked.filter((path) => path === DOCS)).toHaveLength(2);
});

test("a link to another place of the view moves it there, and opens a proposal only with its own factory", async () => {
  const { fetcher } = show("#/improve?factory=f-1", [
    [
      "/api/improve?factory=f-1",
      json(report({ factory: { id: "f-1", name: "storefront" } })),
    ],
    [DOCS, json(report())],
    [OPEN, json(openProposal())],
  ]);
  await screen.findByText("Candidates");
  act(() => {
    history.replaceState(null, "", "#/improve?factory=f-2&proposal=p-limit-2");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await screen.findByRole("region", { name: "Proposal p-limit-2" });
  expect(fetcher.asked).not.toContain(
    "/api/improve/proposal/p-limit-2?factory=f-1",
  );
  act(() => {
    history.replaceState(null, "", "#/improve");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(screen.queryByRole("region", { name: /^Proposal p-/ })).toBeNull();
});

test("a report or a proposal that cannot be loaded says why", async () => {
  show("#/improve?factory=f-9&proposal=p-none", [
    ["/api/improve?factory=f-9", json({ error: "no such factory" }, 404)],
  ]);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(
    "The improvement report could not be loaded",
  );
  expect(alert.textContent).toContain("no such factory");
  expect(screen.queryByRole("combobox")).toBeNull();
});
