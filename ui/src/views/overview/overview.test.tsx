import { render, screen, waitFor, within } from "@testing-library/react";
import { expect, test } from "vitest";
import type {
  CostView,
  FactoryCardView,
  GateView,
  OverviewResponse,
} from "../../../../src/ui/server/api-types.ts";
import { ServicesProvider } from "../../data/services.tsx";
import { fakeServices, json } from "../../testing/fakes.ts";
import { Overview, OverviewView } from "./overview-view.tsx";

const NOW = "2026-03-08T12:00:00.000Z";

function cost(
  usd: number | null,
  reported: number,
  notReported: number,
): CostView {
  return {
    usd,
    reported,
    estimatedUsd: null,
    estimated: 0,
    notReported,
    inputTokens: null,
    outputTokens: null,
  };
}

function factory(over: Partial<FactoryCardView> = {}): FactoryCardView {
  return {
    id: "f-1",
    name: "storefront",
    repositories: ["example-org/storefront"],
    counts: {
      queued: 1,
      running: 1,
      waiting_gate: 1,
      waiting_retry: 0,
      completed: 3,
      failed: 1,
      cancelled: 0,
    },
    openGates: 1,
    cost: { today: cost(null, 0, 3), week: cost(1.5, 4, 0) },
    ...over,
  };
}

function overview(over: Partial<OverviewResponse> = {}): OverviewResponse {
  return {
    now: NOW,
    machine: { slotsUsed: 0, limit: 2, runtimeAlive: true },
    gates: [
      {
        factory: { id: "f-1", name: "storefront" },
        id: "g-1",
        taskId: "t-1",
        taskTitle: "Add a gift message <b>field</b>",
        stage: "review",
        gate: "ship",
        question: "Ship this change?\n<script>alert(1)</script>",
        presented: "<img src=x onerror=alert(1)>",
        expectedOutputs: "",
        answers: ["approve", "reject"],
        mode: "completion",
        openedAt: "2026-03-08T10:00:00.000Z",
        answerCommands: ["ofs answer g-1 approve", "ofs answer g-1 reject"],
      },
    ],
    failed: [
      {
        factory: { id: "f-1", name: "storefront" },
        id: "t-9bkqq7",
        title: "Rename the checkout button",
        failureReason: "stage implement gave up after 3 attempts",
        since: "2026-03-07T12:00:00.000Z",
      },
    ],
    factories: [factory()],
    problems: [],
    registered: 1,
    queued: 1,
    ...over,
  };
}

test("a failed task shows its exact retry command and that only a person runs it", () => {
  render(<Overview data={overview()} />);
  const list = screen.getByRole("list", { name: "Failed tasks (1)" });
  expect(within(list).getByText("ofs retry t-9bkqq7")).toBeTruthy();
  expect(
    within(list).getByRole("button", {
      name: "Copy: ofs retry t-9bkqq7 (continue the failed task)",
    }),
  ).toBeTruthy();
  expect(within(list).getByText(/Only a person retries a task/)).toBeTruthy();
  expect(within(list).getByText("1d 0h ago")).toBeTruthy();
});

test("a cost no turn reported says so and is never shown as zero", () => {
  render(<Overview data={overview()} />);
  const card = screen.getByRole("article", { name: "storefront" });
  const values = within(card)
    .getAllByText(
      (_, element) => element?.getAttribute("data-slot") === "cost-value",
    )
    .map((element) => element.textContent);
  expect(values).toEqual(["not reported", "$1.50"]);
  expect(card.textContent).not.toContain("$0.00");
});

test("a factory with no turns shows a dash, and a partial cost says what is missing", () => {
  const partial = factory({
    id: "f-2",
    name: "docs",
    cost: { today: cost(null, 0, 0), week: cost(0.42, 3, 2) },
  });
  render(<Overview data={overview({ factories: [partial] })} />);
  const card = screen.getByRole("article", { name: "docs" });
  expect(within(card).getByText("—")).toBeTruthy();
  expect(within(card).getByText("$0.42")).toBeTruthy();
  expect(within(card).getByText("2 turns reported no cost")).toBeTruthy();
});

test("text from the log that holds markup is shown as text", () => {
  const { container } = render(<Overview data={overview()} />);
  expect(container.querySelector("script")).toBeNull();
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("b")).toBeNull();
  expect(screen.getByText("<script>alert(1)</script>")).toBeTruthy();
  expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  expect(screen.getByText("Add a gift message <b>field</b>")).toBeTruthy();
});

test("Needs you says what its count counts, and the gate carries its commands", () => {
  render(<Overview data={overview()} />);
  const region = screen.getByRole("region", { name: /Needs you/ });
  expect(
    within(region).getAllByText("1 open gate · 1 failed task"),
  ).toHaveLength(2);
  expect(
    within(region).getByTitle("2 1 open gate · 1 failed task"),
  ).toBeTruthy();
  expect(
    within(region).getByRole("link", { name: /Open 1 gate in the inbox/ }),
  ).toBeTruthy();
  const gate = within(region).getByRole("article", {
    name: "Ship this change?",
  });
  expect(within(gate).getByText("ofs answer g-1 approve")).toBeTruthy();
  expect(within(gate).getByText("waiting 2h 00m")).toBeTruthy();
  expect(within(gate).getByText("What the stage presented")).toBeTruthy();
});

test("a free-text gate says what it expects, and a requested one what the worker asked", () => {
  const requested: GateView["mode"] = "requested";
  const free = {
    ...overview().gates[0]!,
    question: "",
    expectedOutputs: "a database name ",
    mode: requested,
    answerCommands: ['ofs answer g-1 "<text>"'],
  };
  delete free.answers;
  render(<Overview data={overview({ gates: [free] })} />);
  expect(screen.getByText("free text: a database name")).toBeTruthy();
  expect(screen.getByText("(the gate asks no question)")).toBeTruthy();
  expect(screen.getByText("What the worker asked")).toBeTruthy();
});

test("nothing waiting says so; no runtime process says tasks will not move", () => {
  render(
    <Overview
      data={overview({
        gates: [],
        failed: [],
        machine: { slotsUsed: 0, limit: 2, runtimeAlive: false },
      })}
    />,
  );
  expect(
    screen.getByText("Nothing waits for you: no open gate, no failed task."),
  ).toBeTruthy();
  expect(
    screen.getByText(
      "no runtime process: queued and running tasks will not move",
    ),
  ).toBeTruthy();
  expect(
    screen.getByText("1 queued task and 1 running task will not move"),
  ).toBeTruthy();
  expect(screen.getByText("ofs start")).toBeTruthy();
  expect(screen.getByRole("link", { name: /^Inbox/ })).toBeTruthy();
});

test("a running runtime, a fresh factory, a store that cannot be read", () => {
  const fresh = factory({
    id: "f-new",
    name: "release-train",
    repositories: [],
    fresh: true,
    openGates: 0,
  });
  render(
    <Overview
      data={overview({
        factories: [fresh],
        queued: 0,
        problems: [
          {
            id: "f-x",
            name: "old-store",
            kind: "schema",
            message: "a newer schema",
          },
          {
            id: "f-y",
            name: "never-run",
            kind: "missing",
            message: "no store yet",
          },
        ],
      })}
    />,
  );
  expect(screen.getByText("runtime process running")).toBeTruthy();
  expect(screen.getByText("0 of 2")).toBeTruthy();
  expect(
    screen.getByText('ofs run --factory release-train "<request>"'),
  ).toBeTruthy();
  expect(screen.getByText("no repositories")).toBeTruthy();
  expect(screen.getByText("0 open gates")).toBeTruthy();
  expect(
    screen.getByText('ofs run --factory never-run "<request>"'),
  ).toBeTruthy();
  expect(screen.getByText("a newer schema")).toBeTruthy();
});

test("each count of a factory links to its tasks with that status", () => {
  render(<Overview data={overview()} />);
  const link = screen.getByRole("link", { name: /at a gate in storefront/ });
  expect(link.getAttribute("href")).toBe(
    "#/tasks?factory=f-1&status=waiting_gate",
  );
  expect(
    screen
      .getByRole("link", { name: "Map of storefront" })
      .getAttribute("href"),
  ).toBe("#/factory/f-1");
});

test("a home with no factory says how to begin", () => {
  render(<Overview data={overview({ registered: 0, factories: [] })} />);
  expect(
    screen.getByText("No factory is registered on this machine"),
  ).toBeTruthy();
  expect(screen.getByText("ofs register <path-to-factory>")).toBeTruthy();
});

test("the view loads from the server, reloads on a new event, and keeps what it shows", async () => {
  const answers = new Map([["/api/overview", json(overview())]]);
  const { services, source, fetcher } = fakeServices(answers);
  render(
    <ServicesProvider services={services}>
      <OverviewView />
    </ServicesProvider>,
  );
  expect(screen.getByText("Loading the overview…")).toBeTruthy();
  await screen.findByText("ofs retry t-9bkqq7");
  answers.set("/api/overview", json({ error: "gone" }, 500));
  source.connection().onFactories();
  await waitFor(() => expect(fetcher.asked).toHaveLength(2));
  expect(screen.getByText("ofs retry t-9bkqq7")).toBeTruthy();
});

test("a first load that fails, or an answer of another form, says why", async () => {
  const answers = new Map([["/api/overview", json({ now: NOW })]]);
  const { services } = fakeServices(answers);
  render(
    <ServicesProvider services={services}>
      <OverviewView />
    </ServicesProvider>,
  );
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The overview could not be loaded");
  expect(alert.textContent).toContain(
    "not in the form this page reads at machine",
  );
});
