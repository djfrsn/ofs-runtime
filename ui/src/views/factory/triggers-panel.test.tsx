import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ServicesProvider } from "../../data/services.tsx";
import { stamp } from "../../format.ts";
import { parseRoute } from "../../shell/routes.ts";
import { type FakeAnswer, fakeServices, json } from "../../testing/fakes.ts";
import { FactoryView } from "./factory-view.tsx";
import { answers, triggersResponse } from "./test-data.ts";

function show(table: Map<string, FakeAnswer> = answers()) {
  window.history.replaceState(null, "", "#/factory/f-1");
  const fake = fakeServices(table);
  render(
    <ServicesProvider services={fake.services}>
      <FactoryView route={parseRoute("#/factory/f-1")} />
    </ServicesProvider>,
  );
  return fake;
}

async function section() {
  const heading = await screen.findByRole("heading", { name: "Triggers" });
  const panel = heading.closest("[data-slot=panel]");
  if (!(panel instanceof HTMLElement)) throw new Error("no Triggers panel");
  return panel;
}

beforeEach(() => {
  window.history.replaceState(null, "", "#/");
});

afterEach(() => {
  window.history.replaceState(null, "", "#/");
});

test("the factory's page shows each trigger's last result, its next due time and a link to each started task (AC6)", async () => {
  const fake = show();
  const panel = await section();
  const trigger = await within(panel).findByText("inbox");
  const row = trigger.closest("[data-slot=map-trigger]");
  if (!(row instanceof HTMLElement)) throw new Error("no trigger row");
  expect(row.textContent).toContain("*/15 * * * *");
  expect(row.textContent).toContain(
    `Last poll ${stamp("2026-03-08T11:45:00.000Z")}`,
  );
  expect(row.textContent).toContain(
    "ok2 items, 1 new, 1 started, 0 held, 0 refused",
  );
  expect(row.textContent).toContain(
    `Next due ${stamp("2026-03-08T12:00:00.000Z")}`,
  );
  const link = within(row).getByRole("link", { name: "t-7 (issue-7)" });
  expect(link.getAttribute("href")).toBe("#/task/t-7");
  expect(fake.fetcher.asked).toContain("/api/factory/f-1/triggers");
});

test("says the triggers are not polled, with no due time, when no ofs start runs (AC4, AC6)", async () => {
  const table = answers();
  const base = triggersResponse();
  const [first] = base.triggers;
  if (first === undefined) throw new Error("no trigger");
  const { nextDue: _gone, ...unpolled } = first;
  table.set(
    "/api/factory/f-1/triggers",
    json(
      triggersResponse({
        polling: false,
        triggers: [
          {
            ...unpolled,
            lastPoll: {
              automation: "inbox",
              at: "2026-03-08T11:45:00.000Z",
              result: "failed",
              reason: "the command exited with code 3",
              exitCode: 3,
              items: 0,
              new: 0,
              started: [],
              held: [],
              refused: [],
            },
          },
        ],
      }),
    ),
  );
  show(table);
  const panel = await section();
  expect(
    await within(panel).findByText(
      "The triggers are not being polled: no ofs start process is running.",
    ),
  ).toBeTruthy();
  expect(panel.textContent).toContain("the command exited with code 3");
  expect(panel.textContent).toContain("failed");
  expect(panel.textContent).not.toContain("Next due");
});

test("says a factory without poll triggers has none", async () => {
  const table = answers();
  table.set(
    "/api/factory/f-1/triggers",
    json(triggersResponse({ triggers: [] })),
  );
  show(table);
  const panel = await section();
  expect(
    await within(panel).findByText("This factory has no poll triggers."),
  ).toBeTruthy();
});
