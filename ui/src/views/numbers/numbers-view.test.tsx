import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { ServicesProvider } from "../../data/services.tsx";
import { parseRoute } from "../../shell/routes.ts";
import { type FakeAnswer, fakeServices, json } from "../../testing/fakes.ts";
import { emptyNumbers, sampleGroup, sampleNumbers } from "./numbers-sample.ts";
import { NumbersView } from "./numbers-view.tsx";

afterEach(() => {
  window.history.replaceState(null, "", "#/");
});

function mount(hash: string, answers: Map<string, FakeAnswer>) {
  window.history.replaceState(null, "", hash);
  const fake = fakeServices(answers);
  const view = render(
    <ServicesProvider services={fake.services}>
      <NumbersView route={parseRoute(hash)} />
    </ServicesProvider>,
  );
  const rerender = (next: string) => {
    window.history.replaceState(null, "", next);
    view.rerender(
      <ServicesProvider services={fake.services}>
        <NumbersView route={parseRoute(next)} />
      </ServicesProvider>,
    );
  };
  return { ...fake, rerender };
}

function select(id: string): HTMLSelectElement {
  const found = document.querySelector(`#${id}`);
  if (!(found instanceof HTMLSelectElement)) throw new Error(`no ${id}`);
  return found;
}

test("the controls read the address, ask the server for it, and write each change back", async () => {
  const answers = new Map([
    ["/api/numbers?range=all&split=adapter", json(sampleNumbers())],
    [
      "/api/numbers?range=all&factory=docs-2&split=adapter",
      json(sampleNumbers()),
    ],
    [
      "/api/numbers?range=30d&factory=docs-2&split=adapter",
      json(emptyNumbers()),
    ],
  ]);
  const { fetcher } = mount("#/numbers?range=all&split=adapter", answers);
  expect(screen.getByText("Loading the numbers…")).toBeTruthy();
  await screen.findByText("All tasks that finished · 7 tasks");
  expect(select("n-range").value).toBe("all");
  expect(select("n-factory").value).toBe("");
  expect(select("n-split").value).toBe("adapter");
  expect(screen.getByRole("status").textContent).toBe(
    "7 tasks finished in this range · all time · first finished 2026-03-02, last finished 2026-03-07",
  );
  expect(screen.getByText(/One registered factory, or every/)).toBeTruthy();

  fireEvent.change(select("n-factory"), { target: { value: "docs-2" } });
  await waitFor(() =>
    expect(window.location.hash).toBe(
      "#/numbers?range=all&factory=docs-2&split=adapter",
    ),
  );
  fireEvent.change(select("n-range"), { target: { value: "30d" } });
  await screen.findByText("No task finished in this range (today)");
  expect(window.location.hash).toBe(
    "#/numbers?range=30d&factory=docs-2&split=adapter",
  );
  expect(fetcher.asked).toEqual([...answers.keys()]);
  expect(select("n-range").value).toBe("30d");
});

test("an address with no or unknown controls is read as the defaults and written out in full", async () => {
  const answers = new Map([["/api/numbers?range=7d", json(sampleNumbers())]]);
  mount("#/numbers?range=forever&split=colour", answers);
  await screen.findByText("All tasks that finished · 7 tasks");
  expect(select("n-range").value).toBe("7d");
  expect(select("n-split").value).toBe("none");
  expect(window.location.hash).toBe("#/numbers?range=7d");
  fireEvent.change(select("n-split"), { target: { value: "worker" } });
  fireEvent.change(select("n-split"), { target: { value: "none" } });
  expect(window.location.hash).toBe("#/numbers?range=7d");
});

test("an address changed from outside (a link, the navigation) moves the controls with it", async () => {
  const answers = new Map([
    ["/api/numbers?range=today", json(emptyNumbers())],
    ["/api/numbers?range=7d", json(sampleNumbers())],
  ]);
  const { rerender } = mount("#/numbers?range=today", answers);
  await screen.findByText("No task finished in this range (today)");
  rerender("#/numbers?range=7d");
  await screen.findByText("All tasks that finished · 7 tasks");
  expect(select("n-range").value).toBe("7d");
});

test("a reload on a new event keeps an open disclosure, and a failed reload keeps what is shown", async () => {
  const answers = new Map([["/api/numbers?range=all", json(sampleNumbers())]]);
  const { source, fetcher } = mount("#/numbers?range=all", answers);
  await screen.findByText("All tasks that finished · 7 tasks");
  const details = screen.getAllByText("1 example")[1]?.closest("details");
  if (details === null || details === undefined) throw new Error("no details");
  details.open = true;
  const link = screen.getByRole("link", {
    name: "Completed: 5. Show the tasks behind it.",
  });
  link.focus();
  answers.set(
    "/api/numbers?range=all",
    json(sampleNumbers({ tasks: 8, total: sampleGroup({ tasks: 8 }) })),
  );
  source.connection().onFactories();
  await screen.findByText("All tasks that finished · 8 tasks");
  expect(details.isConnected).toBe(true);
  expect(details.open).toBe(true);
  expect(document.activeElement).toBe(link);
  answers.set("/api/numbers?range=all", json({ error: "gone" }, 500));
  source.connection().onFactories();
  await waitFor(() => expect(fetcher.asked).toHaveLength(3));
  expect(screen.getByText("All tasks that finished · 8 tasks")).toBeTruthy();
});

test("a first load that fails says why; a choice that fails keeps the controls", async () => {
  const answers = new Map([
    ["/api/numbers?range=7d", json({ error: "the home cannot be read" }, 500)],
  ]);
  mount("#/numbers", answers);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The numbers could not be loaded");
  expect(alert.textContent).toContain("the home cannot be read");
  answers.set("/api/numbers?range=7d", json(sampleNumbers()));
  answers.set("/api/numbers?range=7d&factory=docs-2", json({ now: 1 }));
  const second = mount("#/numbers", answers);
  await screen.findByText("All tasks that finished · 7 tasks");
  fireEvent.change(select("n-factory"), { target: { value: "docs-2" } });
  const failed = await screen.findByText("These numbers could not be loaded");
  expect(failed).toBeTruthy();
  expect(select("n-factory").value).toBe("docs-2");
  expect(second.fetcher.asked).toContain(
    "/api/numbers?range=7d&factory=docs-2",
  );
});
