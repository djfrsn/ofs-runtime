/** What the sidebar says and does, over the made-up server of the frame (`shell.test.tsx`). */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type SeededServer, seededServer } from "./seed.ts";
import type { Services } from "./services.ts";
import { Shell } from "./shell.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  window.innerWidth = 1280;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The shell over the made-up server of a state, with some of its services replaced. */
async function open(state: string, other: Partial<Services> = {}) {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  const services = { ...server.services, ...other };
  const { unmount } = render(<Shell services={services} />);
  await pass();
  return { ...server, services, unmount };
}

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const top = () => screen.getByRole("banner");
/** The pages of a factory, as the sidebar lists them. */
const pages = (factory = "storefront") =>
  within(screen.getByRole("navigation", { name: factory }));
const item = (name: RegExp, factory?: string) =>
  pages(factory).getByRole("link", { name });
const head = (name: RegExp) =>
  within(screen.getByRole("complementary", { name: "Sidebar" })).getByRole(
    "button",
    { name },
  );
const branch = () => document.querySelector(".shell-branch")?.textContent;
/** Which heads say that their group is open. */
const expanded = () =>
  [...document.querySelectorAll(".shell-head")].map((one) =>
    one.getAttribute("aria-expanded"),
  );
const foot = () => document.querySelector(".shell-actor");
/** The links of the rail, each with where it leads. */
const links = () =>
  within(screen.getByRole("navigation", { name: "Factories" }))
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
const at = ({ services }: Pick<SeededServer, "services">) =>
  services.addresses.current();
const rail = () =>
  screen
    .getByRole("complementary", { name: "Sidebar" })
    .getAttribute("data-rail");

test("a factory's pages are drawn in the design's order, each with its count; one that is not built is no link", async () => {
  await open("plugin-page");
  const shop = "/storefront-00000001";
  const rows = pages()
    .getAllByRole("listitem")
    .map((row) => [
      row.textContent,
      row.querySelector("a")?.getAttribute("href") ??
        row.querySelector("button")?.getAttribute("aria-disabled"),
    ]);
  expect(rows).toEqual([
    ["New task", `${shop}/new-task`],
    // The words of the link, and after them the count that is drawn, which they have said.
    ["Tasks, 2 waiting on you2 waiting on you", `${shop}/tasks`],
    ["Blueprint", `${shop}/blueprint`],
    ["Workers", `${shop}/workers`],
    ["Automations", `${shop}/automations`],
    ["Metrics", `${shop}/metrics`],
    ["Quality from the plugin example.qa", `${shop}/views/example.qa/quality`],
    ["Factory definition", `${shop}/definition`],
    ["Factory settings", `${shop}/settings`],
  ]);
  expect(item(/Quality/).getAttribute("aria-current")).toBe("page");
  expect(heading()).toBe("Quality");
  // Another factory is a closed head until it is opened, which closes this one.
  expect(screen.queryByRole("navigation", { name: "docs-site" })).toBeNull();
  fireEvent.click(head(/^docs-site/));
  expect(screen.queryByRole("navigation", { name: "storefront" })).toBeNull();
  expect(item(/Tasks/, "docs-site").getAttribute("href")).toBe(
    "/docs-site-00000002/tasks",
  );
});

test("proposals are counted in the factory the reader is in, and not in another", async () => {
  await open("experimental");
  expect(item(/Self-improvement/).textContent).toBe(
    "Self-improvement1 proposal to answer",
  );
  fireEvent.click(head(/^docs-site/));
  expect(item(/Self-improvement/, "docs-site").textContent).toBe(
    "Self-improvement",
  );
});

// Every page of a factory is built; the search is what the sidebar still draws off.
test("what is not built says so, and takes the reader nowhere", async () => {
  const opened = await open("live");
  const before = at(opened);
  const off = screen.getByRole("button", { name: "Search" });
  expect(off.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(off);
  fireEvent.focus(off);
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
  expect(at(opened)).toBe(before);
  // Nor is the count of running tasks one, where none runs.
  expect(pages().queryAllByRole("button")).toEqual([]);
});

test("a count over 99 is 99+", async () => {
  await open("counts-over-99");
  expect(item(/Tasks/).textContent).toBe("Tasks, 99+ waiting on you");
  expect(item(/Self-improvement/).textContent).toBe(
    "Self-improvement99+ proposals to answer",
  );
  cleanup();
  await open("work-much");
  fireEvent.click(head(/^storefront(?!-)/));
  expect(head(/^storefront(?!-)/).textContent).toBe(
    "storefrontCan run here99+ running, 99+ waiting on you",
  );
});

const heads = () =>
  [...document.querySelectorAll(".shell-head")].map((one) => one.textContent);
/** Which counts of tasks are drawn there, in their order. */
const kinds = (from: Element | null) =>
  [...(from?.querySelectorAll(".shell-work:not([hidden])") ?? [])].map((one) =>
    one.getAttribute("data-kind"),
  );

test("an open factory has the counts of its tasks on its Tasks row, a folded one after its name; a zero is not there", async () => {
  await open("work");
  expect(item(/^Tasks/).textContent).toBe("Tasks, 3 running, 1 waiting on you");
  const [open1, ...folded] = heads();
  expect(open1).toBe("storefrontCan run here");
  expect(folded).toEqual([
    "docs-siteCan run here12 running, 4 waiting on you",
    "release-trainCan run here3 running",
    "billingCan run here",
    "support-deskCan't run here1 running, 1 waiting on you",
  ]);
  // Drawn in that order, on the row and at a name.
  expect(kinds(item(/^Tasks/).closest("li"))).toEqual(["running", "waiting"]);
  expect(kinds(head(/^docs-site/))).toEqual(["running", "waiting"]);
  // Opened, a factory has its counts on its own row, and the one that closes has them at its name.
  fireEvent.click(head(/^docs-site/));
  expect(head(/^docs-site/).textContent).toBe("docs-siteCan run here");
  expect(item(/^Tasks/, "docs-site").textContent).toBe(
    "Tasks, 12 running, 4 waiting on you",
  );
  expect(heads()[0]).toBe("storefrontCan run here3 running, 1 waiting on you");
  fireEvent.click(head(/^release-train/));
  expect(item(/^Tasks/, "release-train").textContent).toBe("Tasks, 3 running");
  expect(kinds(item(/^Tasks/, "release-train").closest("li"))).toEqual([
    "running",
  ]);
  fireEvent.click(head(/^billing/));
  expect(item(/^Tasks/, "billing").textContent).toBe("Tasks");
  expect(kinds(item(/^Tasks/, "billing").closest("li"))).toEqual([]);
  // One that cannot run here says so open too.
  fireEvent.click(head(/^support-desk/));
  expect(head(/^support-desk/).textContent).toBe("support-deskCan't run here");
});

test("nothing that waits is no count at Tasks and none at the factory", async () => {
  await open("counts-0");
  expect(item(/Tasks/).textContent).toBe("Tasks");
  expect(head(/^storefront/).textContent).toBe("storefrontCan run here");
  expect(item(/Self-improvement/).textContent).toBe(
    "Self-improvement0 proposals to answer",
  );
});

test("each factory says what is wrong with it; the open one says where its files are read from", async () => {
  await open("problem-states");
  expect(heads().map((text, place) => [text, expanded()[place]])).toEqual([
    ["storefrontCan run here", "true"],
    ["docs-siteCan't run here", "false"],
    ["release-train2 errors", "false"],
    ["billing1 error", "false"],
    ["support-deskCan't be shown", "false"],
    ["scratchCan run here", "false"],
  ]);
  expect(branch()).toBe("Viewing main");
  fireEvent.click(head(/^scratch/));
  expect(branch()).toBe("Viewing its folder");
  const marks = [...document.querySelectorAll(".shell-tile-dot")];
  expect(marks.map((mark) => mark.getAttribute("data-health"))).toEqual([
    "ok",
    "cannot-run",
    "errors",
    "errors",
    "hidden",
    "ok",
  ]);
});

test("one group is open at a time: the factory the reader is in, until a head is clicked", async () => {
  const opened = await open("live");
  expect(expanded()).toEqual(["true", "false", "false"]);
  fireEvent.click(head(/^docs-site/));
  expect(expanded()).toEqual(["false", "true", "false"]);
  expect(head(/^docs-site/).getAttribute("aria-controls")).toBe(
    screen.getByRole("navigation", { name: "docs-site" }).id,
  );
  // A click on the open one closes it, and then none is open.
  fireEvent.click(head(/^docs-site/));
  expect(expanded()).toEqual(["false", "false", "false"]);
  // Going to a page of a factory opens that factory.
  fireEvent.click(head(/^release-train/));
  fireEvent.click(item(/Metrics/, "release-train"));
  expect(at(opened)).toBe("/release-train-00000003/metrics");
  expect(expanded()).toEqual(["false", "false", "true"]);
  fireEvent.click(
    within(screen.getByRole("region", { name: "Recents" })).getByRole("link", {
      name: /search-index/,
    }),
  );
  expect(expanded()).toEqual(["false", "true", "false"]);
});

test("at the Dashboard the group that was open last stays open, for the session; at first it is the factory of the address", async () => {
  const { services, unmount } = await open("dashboard");
  expect(expanded()).toEqual(["true", "false", "false"]);
  fireEvent.click(head(/^docs-site/));
  expect(expanded()).toEqual(["false", "true", "false"]);
  unmount();
  render(<Shell services={services} />);
  await pass();
  expect(expanded()).toEqual(["false", "true", "false"]);
  // No page of a factory is where the reader is.
  expect(document.querySelectorAll(".shell-pages [aria-current]")).toHaveLength(
    0,
  );
});

test("a browser that keeps nothing still opens and closes a group", async () => {
  await open("live", {
    openSession: () => {
      throw new Error("storage is blocked");
    },
  });
  fireEvent.click(head(/^docs-site/));
  expect(head(/^docs-site/).getAttribute("aria-expanded")).toBe("true");
  expect(head(/^storefront/).getAttribute("aria-expanded")).toBe("false");
});

test("the tasks that changed last are listed with their factory and age, and lead to the task", async () => {
  await open("live");
  const recents = within(screen.getByRole("region", { name: "Recents" }));
  expect(
    recents
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]),
  ).toEqual([
    [
      "checkout-limits, Waiting for you, storefront · 12m",
      "/storefront-00000001/tasks/t-recent0",
    ],
    [
      "search-index, Running, docs-site · 18m",
      "/docs-site-00000002/tasks/t-recent1",
    ],
    [
      "gift-message, Failed, release-train · 5h",
      "/release-train-00000003/tasks/t-recent2",
    ],
    [
      "tax-rounding, Completed, storefront · 2d",
      "/storefront-00000001/tasks/t-recent3",
    ],
  ]);
  cleanup();
  await open("nothing-recent");
  expect(screen.getByRole("region", { name: "Recents" }).textContent).toBe(
    "RecentsNo task has been started yet.",
  );
});

test("the foot names who is here, by a letter and the name; a server that does not say leaves it empty", async () => {
  await open("actor");
  expect(foot()?.textContent).toBe("Rrelease-desk");
  expect(top().textContent).toContain("Version 0.0.0-made-up");
  cleanup();
  await open("no-actor");
  expect(foot()?.textContent).toBe("");
  expect(top().textContent).not.toContain("Version");
  expect(screen.getByRole("region", { name: "Recents" }).textContent).toBe(
    "Recents",
  );
});

test("the choice of the rail is kept, and a narrow window has a rail without a choice", async () => {
  const { services, unmount } = await open("live");
  expect(rail()).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Collapse the sidebar" }));
  expect(rail()).toBe("true");
  unmount();
  const again = render(<Shell services={services} />);
  expect(rail()).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Expand the sidebar" }));
  again.unmount();
  window.innerWidth = 900;
  render(<Shell services={services} />);
  expect(rail()).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Expand the sidebar" }));
  expect(rail()).toBe("false");
  expect(services.openStorage().getItem("ofs-app-rail")).toBe("false");
});

test("the opened sidebar is a rail again at the next page on a phone, and stays open in a wider window", async () => {
  await open("live");
  const go = async (width: number) => {
    act(() => {
      window.innerWidth = width;
      window.dispatchEvent(new Event("resize"));
    });
    if (rail() === "true")
      fireEvent.click(
        screen.getByRole("button", { name: "Expand the sidebar" }),
      );
    expect(rail()).toBe("false");
    fireEvent.click(item(width === 900 ? /^Metrics/ : /^Workers/));
    await pass();
    return rail();
  };
  expect(await go(900)).toBe("false");
  expect(await go(390)).toBe("true");
});

/** The labels of the rows with the mark that something waits there. */
const marked = () =>
  [...document.querySelectorAll(".kit-nav-row:has(.kit-nav-mark)")].map(
    (row) => row.textContent,
  );

test("the rail has the Dashboard and an icon for each factory, with how many tasks wait there", async () => {
  const { openGates } = await open("counts-0");
  fireEvent.click(screen.getByRole("button", { name: "Collapse the sidebar" }));
  expect(links()).toEqual([
    ["Dashboard", "/storefront-00000001/dashboard"],
    ["storefront", "/storefront-00000001/tasks"],
    ["docs-site", "/docs-site-00000002/tasks"],
    ["release-train", "/release-train-00000003/tasks"],
  ]);
  expect(marked()).toEqual([]);
  act(() => openGates(1));
  await pass();
  // The number that is drawn, and the words for who does not see it.
  expect(marked()).toEqual(["storefront1, 1 waiting on you"]);
  fireEvent.focus(
    screen.getByRole("link", { name: /^storefront\s?, 1 waiting on you$/ }),
  );
  await pass();
  expect(screen.getByRole("tooltip").textContent).toMatch(
    /^storefront, 1 waiting on you \(.*1\)$/,
  );
  fireEvent.click(screen.getByRole("button", { name: "Expand the sidebar" }));
  expect(marked()).toEqual([]);
  cleanup();
  await open("rail");
  expect(marked()).toEqual(["storefront2, 2 waiting on you"]);
  cleanup();
  // Of the tasks that run it says nothing, drawn or in words.
  await open("work");
  fireEvent.click(screen.getByRole("button", { name: "Collapse the sidebar" }));
  expect(links().map(([text]) => text)).toEqual([
    "Dashboard",
    "storefront1, 1 waiting on you",
    "docs-site4, 4 waiting on you",
    "release-train",
    "billing",
    "support-desk1, 1 waiting on you",
  ]);
  cleanup();
  await open("no-factory");
  fireEvent.click(screen.getByRole("button", { name: "Collapse the sidebar" }));
  expect(
    screen
      .getByRole("button", { name: "Dashboard" })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});

test("a browser that keeps nothing still collapses the sidebar", async () => {
  await open("live", {
    openStorage: () => {
      throw new Error("storage is blocked");
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Collapse the sidebar" }));
  expect(
    screen.getByRole("button", { name: "Expand the sidebar" }),
  ).toBeTruthy();
});

test("a failed task a person finished by hand is not among the failed in Recents", async () => {
  const made = seededServer("live")?.services.ask;
  await open("live", {
    ask: async (path, ...rest) => {
      if (made === undefined) throw new Error("the state live is made up");
      const reply = await made(path, ...rest);
      if (path !== "/api/frame") return reply;
      const text = await reply.text();
      const by = '"finishedByHand":{"at":"2026-01-15T10:00:00.000Z"}';
      return new Response(
        text.replaceAll('"status":"failed"', `"status":"failed",${by}`),
      );
    },
  });
  const recents = within(screen.getByRole("region", { name: "Recents" }));
  const link = recents.getByRole("link", { name: /^gift-message/ });
  expect(link.textContent).toContain("Finished by hand");
  expect(link.querySelector("[data-kind]")?.getAttribute("data-kind")).toBe(
    "done",
  );
});

test("without a runner a task that was running is said to be paused, and one that waits is not", async () => {
  await open("runner-not-alive");
  const words = within(screen.getByRole("region", { name: "Recents" }))
    .getAllByRole("link")
    .map((link) => link.textContent);
  expect(words).toContainEqual(expect.stringContaining(", Paused, "));
  expect(words).toContainEqual(expect.stringContaining(", Waiting for you, "));
  expect(words.join()).not.toContain("Running");
});
