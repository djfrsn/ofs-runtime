import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ServicesProvider } from "../../data/services.tsx";
import { parseRoute } from "../../shell/routes.ts";
import { TitleProvider } from "../../shell/title.tsx";
import { fakeServices } from "../../testing/fakes.ts";
import { FactoryView } from "./factory-view.tsx";
import { answers } from "./test-data.ts";

function show(hash: string) {
  window.history.replaceState(null, "", hash);
  const titles: (string | null)[] = [];
  const fake = fakeServices(answers());
  const view = render(
    <ServicesProvider services={fake.services}>
      <TitleProvider onTitle={(title) => titles.push(title)}>
        <FactoryView route={parseRoute(hash)} />
      </TitleProvider>
    </ServicesProvider>,
  );
  return { ...fake, view, titles };
}

function append(factoryId: string, seq: number): string {
  return JSON.stringify({
    factoryId,
    seq,
    taskId: "t-1",
    type: "stage.entered",
  });
}

/** Waits past the feed's batch (150 ms) and the live layer's wait (250 ms). */
async function settle(): Promise<void> {
  await act(() => new Promise((done) => setTimeout(done, 600)));
}

beforeEach(() => {
  window.history.replaceState(null, "", "#/");
});

afterEach(() => {
  window.history.replaceState(null, "", "#/");
});

test("#/factory asks for the map once, and the title is the factory's name", async () => {
  const { fetcher, titles } = show("#/factory");
  await screen.findByRole("group", { name: /^Blueprint of storefront/ });
  await waitFor(() => expect(window.location.hash).toBe("#/factory/f-1"));
  await settle();
  expect(
    fetcher.asked.filter(
      (p) => !p.includes("/live") && !p.includes("/triggers"),
    ),
  ).toEqual(["/api/factory"]);
  expect(titles.at(-1)).toBe("storefront · map");
});

test("only this factory's events reload the live layer, the stage's visits and the triggers, once for many", async () => {
  const { source, fetcher } = show("#/factory/f-1?stage=build");
  await screen.findByText("visit 2 · 1d 0h ago");
  const before = fetcher.asked.length;
  act(() => source.connection().onAppend(append("f-other", 1)));
  await settle();
  expect(fetcher.asked.length).toBe(before);
  act(() => {
    source.connection().onAppend(append("f-1", 2));
    source.connection().onAppend(append("f-1", 3));
  });
  await settle();
  expect(fetcher.asked.slice(before).toSorted()).toEqual([
    "/api/factory/f-1/live",
    "/api/factory/f-1/live?stage=build",
    "/api/factory/f-1/triggers",
  ]);
});

test("no title of its own until a factory is shown", async () => {
  const { titles } = show("#/factory/gone");
  await screen.findByRole("alert");
  expect(titles.every((title) => title === null)).toBe(true);
});
