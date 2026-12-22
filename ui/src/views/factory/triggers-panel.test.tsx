import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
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
  vi.useRealTimers();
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

const PATH = "/api/factory/f-1/triggers";

/** The answer after a poll at noon that started no task: `ok`, or the third failure in a row. */
function afterNoon(result: "ok" | "failed", atLeast = false): FakeAnswer {
  const base = triggersResponse();
  const [trigger] = base.triggers;
  if (trigger?.lastPoll === undefined) throw new Error("no poll");
  const failed = result === "failed";
  const { lastPoll } = trigger;
  const poll = {
    ...lastPoll,
    at: "2026-03-08T12:00:00.000Z",
    result,
    items: 0,
    new: 0,
    started: [],
  };
  return json({
    ...base,
    triggers: [
      {
        ...trigger,
        lastPoll: failed
          ? { ...poll, reason: "the command exited with code 3" }
          : poll,
        failedInRow: failed ? 3 : 0,
        failedInRowAtLeast: atLeast,
      },
    ],
  });
}

const polled = (factoryId: string) => JSON.stringify({ factoryId });

const asks = (fake: { fetcher: { asked: string[] } }) =>
  fake.fetcher.asked.filter((path) => path === PATH).length;

test("a poll that started no task shows with no reload and no event (AC1)", async () => {
  const table = answers();
  const fake = show(table);
  const panel = await section();
  await within(panel).findByText("inbox");
  table.set(PATH, afterNoon("ok"));
  act(() => fake.source.connection().onPolls(polled("f-1")));
  await within(panel).findByText(
    `Last poll ${stamp("2026-03-08T12:00:00.000Z")}`,
  );
  expect(panel.textContent).toContain(
    "ok0 items, 0 new, 0 started, 0 held, 0 refused",
  );
  expect(panel.textContent).not.toContain("in a row");
});

test("a failed poll shows its reason and how many failed in a row (AC2)", async () => {
  const table = answers();
  const fake = show(table);
  const panel = await section();
  await within(panel).findByText("inbox");
  table.set(PATH, afterNoon("failed"));
  act(() => fake.source.connection().onPolls(polled("f-1")));
  await within(panel).findByText("failed 3 polls in a row");
  expect(panel.textContent).toContain("the command exited with code 3");
  table.set(PATH, afterNoon("failed", true));
  act(() => fake.source.connection().onPolls(polled("f-1")));
  await within(panel).findByText("failed at least 3 polls in a row");
});

test("with no new poll of this factory the section asks for nothing and is not drawn again (AC3)", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const fake = show();
  const panel = await section();
  await within(panel).findByText("inbox");
  const changes: MutationRecord[] = [];
  const observer = new MutationObserver((records) => changes.push(...records));
  observer.observe(panel, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  });
  const before = fake.fetcher.asked.length;
  await act(async () => {
    fake.source.connection().onPolls(polled("f-other"));
    fake.source.connection().onPolls("not json");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
  });
  expect(fake.fetcher.asked.length).toBe(before);
  expect(changes).toEqual([]);
  observer.disconnect();
});

test("a poll recorded while the stream was not live shows when it opens again (AC1)", async () => {
  const table = answers();
  const fake = show(table);
  const panel = await section();
  await within(panel).findByText("inbox");
  act(() => fake.source.connection().onError(false));
  table.set(PATH, afterNoon("ok"));
  act(() => fake.source.connection().onHello());
  await within(panel).findByText(
    `Last poll ${stamp("2026-03-08T12:00:00.000Z")}`,
  );
});

test("a poll announced while the triggers are being loaded is loaded after them (AC1)", async () => {
  const table = answers();
  const fake = show(table);
  const panel = await section();
  await within(panel).findByText("inbox");
  const before = asks(fake);
  act(() => {
    // The first request is answered from before the poll that the second announcement is of.
    fake.source.connection().onPolls(polled("f-1"));
    table.set(PATH, afterNoon("ok"));
    fake.source.connection().onPolls(polled("f-1"));
  });
  await within(panel).findByText(
    `Last poll ${stamp("2026-03-08T12:00:00.000Z")}`,
  );
  expect(asks(fake)).toBe(before + 2);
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
