/** The places of the pages that plugins add to, over made-up answers of the server. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../shell/seed.ts";
import { ServicesProvider } from "../shell/services.ts";
import {
  FactoryPanelsPlace,
  FactorySummaryPlace,
  PluginPagePlace,
  TaskDetailPlace,
  TaskSummaryPlace,
  usePluginPages,
  useTaskLines,
} from "./places.tsx";
import { contributes, contributionsPath } from "./reads.ts";
import { madeUpContributions, MARKUP, PLUGINS, TASK } from "./seed.ts";

beforeEach(() => {
  // The test DOM lays nothing out, and a timeline of no height draws no rows.
  for (const side of ["clientHeight", "offsetHeight"] as const)
    vi.spyOn(HTMLElement.prototype, side, "get").mockReturnValue(360);
  return () => vi.restoreAllMocks();
});
afterEach(cleanup);

const SHOP = "storefront-0";

/** A server that answers with the made-up contributions, and counts what it was asked. */
function served(answers: readonly (readonly [string, object])[]) {
  const asked: string[] = [];
  const known = new Map(answers);
  const ask = vi.fn(async (path: string) => {
    asked.push(path);
    const answer = known.get(path);
    return answer === undefined
      ? new Response("{}", { status: 404 })
      : new Response(JSON.stringify(answer));
  });
  const client = new QueryClient();
  // Every service of the frame's made-up server, but what it answers.
  const made = seededServer("settings/integrations");
  if (made === undefined) throw new Error("the bench has no such state");
  const services = { ...made.services, ask };
  const Frame = ({ children }: { readonly children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ServicesProvider value={services}>{children}</ServicesProvider>
    </QueryClientProvider>
  );
  return { asked, Frame };
}

const full = () => served(madeUpContributions(SHOP));
const none = () =>
  served(
    madeUpContributions(SHOP, {
      plugins: PLUGINS.filter(({ enabled }) => enabled === undefined),
    }),
  );

test("a factory without a plugin costs one request, and no place draws or asks for more", async () => {
  const { asked, Frame } = none();
  const { container } = render(
    <Frame>
      <TaskSummaryPlace factory={SHOP} task={TASK} />
      <TaskDetailPlace factory={SHOP} task={TASK} />
      <FactorySummaryPlace factory={SHOP} />
      <FactoryPanelsPlace factory={SHOP} />
    </Frame>,
  );
  await waitFor(() => expect(asked).toHaveLength(1));
  await new Promise((done) => setTimeout(done, 20));
  expect(asked).toEqual([contributionsPath(SHOP, { kind: "list" })]);
  expect(container.textContent).toBe("");
});

test("a task has a line under its name and a panel for each view, then what plugins observed", async () => {
  const { asked, Frame } = full();
  render(
    <Frame>
      <TaskSummaryPlace factory={SHOP} task={TASK} />
      <TaskDetailPlace factory={SHOP} task={TASK} />
    </Frame>,
  );
  const panel = await screen.findByRole("heading", { name: "Checks" });
  expect(panel).toBeDefined();
  expect(screen.getAllByText("Checks passed").length).toBeGreaterThan(0);
  const observed = await screen.findByRole("region", {
    name: "Observed by plugins",
  });
  // What a plugin wrote is drawn as its characters: no element is made of it.
  expect(observed.textContent).toContain(MARKUP);
  expect(observed.querySelector("img, b")).toBeNull();
  expect(observed.textContent).toContain("example.gone (no longer enabled)");
  expect(observed.textContent).toContain("3 older ones are not shown");
  // The line and the panels share one request.
  expect(asked.filter((path) => path.includes("&task="))).toHaveLength(1);
});

test("a factory's views are panels: drawn, stale with its time, not answering, and refused", async () => {
  const { Frame } = full();
  const { container } = render(
    <Frame>
      <FactoryPanelsPlace factory={SHOP} />
    </Frame>,
  );
  await screen.findByRole("heading", { name: "Health of the checks" });
  const words = container.textContent ?? "";
  expect(words).toContain(`Text is drawn as written: ${MARKUP}`);
  expect(container.querySelector("img, b")).toBeNull();
  expect(words).toContain("This view could not be drawn");
  expect(words).toContain("body[0].colour: is no field of the schema");
  expect(words).toContain("example.slow does not answer");
  expect(words).toContain("Stale");
  // Each is marked with the plugin it is from.
  for (const plugin of ["example.checks", "example.slow", "example.broken"])
    expect(screen.getAllByText(plugin).length).toBeGreaterThan(0);
});

test("a view the server passed is checked again, and one that fails is not drawn", async () => {
  const answers = madeUpContributions(SHOP).map(([path, answer]) => {
    if (!path.endsWith("bodies=factory")) return [path, answer] as const;
    const views = answer.views.map((view) =>
      view.view === undefined
        ? view
        : { ...view, view: { ...view.view, body: [{ type: "text" }] } },
    );
    return [path, { ...answer, views }] as const;
  });
  const { Frame } = served(answers);
  const { container } = render(
    <Frame>
      <FactoryPanelsPlace factory={SHOP} />
    </Frame>,
  );
  await waitFor(() =>
    expect(container.textContent).toContain("This view could not be drawn"),
  );
  expect(container.textContent).not.toContain("What example.slow says here.");
});

test("where factories are listed, a view says one line; a page of a plugin is its view alone", async () => {
  const { Frame } = full();
  render(
    <Frame>
      <FactorySummaryPlace factory={SHOP} />
      <PluginPagePlace factory={SHOP} view="example.checks/overview" />
    </Frame>,
  );
  expect(await screen.findByText("Checks pass")).toBeDefined();
  expect(
    await screen.findByText("What example.checks says here."),
  ).toBeDefined();
  // The frame draws the page's title: the view does not repeat it.
  expect(screen.queryByRole("heading", { name: "Checks overview" })).toBeNull();
});

test("a server that does not answer leaves the page whole, and says so where panels would be", async () => {
  const list = madeUpContributions(SHOP).filter(
    ([path]) => !path.includes("&"),
  );
  const { Frame } = served(list);
  const { container } = render(
    <Frame>
      <TaskSummaryPlace factory={SHOP} task={TASK} />
      <TaskDetailPlace factory={SHOP} task={TASK} />
    </Frame>,
  );
  await waitFor(() =>
    expect(container.textContent).toBe(
      "What plugins add here could not be read",
    ),
  );
});

function Rows() {
  const lines = useTaskLines(SHOP);
  const { known, pages } = usePluginPages(SHOP);
  return (
    <p>
      {known ? pages.map(({ title }) => title).join(",") : "?"}|
      {lines.get(TASK)}
    </p>
  );
}

test("the list of tasks has a chip for each line, and the navigation an item for each page", async () => {
  const { Frame } = full();
  const { container } = render(
    <Frame>
      <Rows />
    </Frame>,
  );
  const chip = await screen.findByText("Checks passed");
  expect(chip.parentElement?.title).toBe("From example.checks · Checks: 12");
  expect(container.textContent).toBe("Checks overview|Checks passed");
});

test("records kept of a plugin that is gone count as something to show", () => {
  const [[, list] = []] = madeUpContributions(SHOP);
  expect(contributes(list)).toBe(true);
  expect(contributes(undefined)).toBe(false);
  expect(contributes(list && { ...list, plugins: [], kept: [] })).toBe(false);
});
