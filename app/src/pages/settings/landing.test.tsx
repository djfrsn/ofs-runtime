/** What the Landing tab says of the factory's file, in the frame over its made-up server. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { listed } from "./landing-words.ts";
import { landingPath } from "./reads.ts";
import { SHOP } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

function served(state: string) {
  const server = seededServer(`settings/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  return server;
}

async function open(state: string) {
  render(<Shell services={served(state).services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./settings.tsx"));
  await pass();
}

const TITLES = [
  "How a change lands",
  "Other systems during review",
  "When main turns red",
  "Commit tag",
] as const;

const region = (name: (typeof TITLES)[number]) =>
  within(screen.getByRole("main")).getByRole("region", { name });
const said = (name: (typeof TITLES)[number]) => region(name).textContent;
/** The names of the ways that are chosen in a section. */
const chosen = (name: (typeof TITLES)[number]) =>
  within(region(name))
    .getAllByRole("radio")
    .filter((radio) => radio.getAttribute("aria-checked") === "true")
    .map(
      (radio) =>
        radio.querySelector(".ofs-declared-name")?.textContent ??
        radio.textContent,
    );

test("each section shows what the file sets and the line it is set on", async () => {
  await open("landing");
  const nav = screen.getByRole("navigation", { name: "In Landing" });
  expect([...nav.querySelectorAll("a")].map((a) => a.textContent)).toEqual([
    "How a change lands",
    "Other systems",
    "When main turns red",
    "Commit tag",
  ]);
  expect(said("How a change lands")).toContain(
    "reaches main in shop-web, shop-api and shop-docs.",
  );
  expect(chosen("How a change lands")).toEqual(["Merge queue"]);
  expect(said("How a change lands")).toContain(
    "Set in factory.yaml:42, so it can't be changed here.",
  );
  expect(said("How a change lands")).not.toContain("No other system");
  expect(chosen("Other systems during review")).toEqual(["Off"]);
  expect(said("Other systems during review")).toContain("factory.yaml:71");
  expect(chosen("When main turns red")).toEqual(["Ask me · default"]);
  expect(said("When main turns red")).toContain("factory.yaml:96");
});

test("nothing can be worked: every control is off and says why", async () => {
  for (const [state, why] of [
    ["landing-revert", "Set in factory.yaml, so it can't be changed here"],
    ["landing-unsaid", "Not built yet"],
  ] as const) {
    await open(state);
    const controls = TITLES.flatMap((title) => [
      ...region(title).querySelectorAll<HTMLElement>("button, input"),
    ]);
    expect(controls.length).toBeGreaterThan(8);
    for (const control of controls)
      expect(control.getAttribute("aria-disabled")).toBe("true");
    const radio = within(region("How a change lands")).getByRole("radio", {
      name: /^Merge queue/,
    });
    fireEvent.click(radio);
    act(() => radio.focus());
    await pass();
    expect(screen.getByRole("tooltip").textContent).toBe(why);
    expect(chosen("How a change lands")).not.toContain("Merge queue");
    cleanup();
  }
});

test("a file that says none of it has nothing chosen in any section, and is said to say nothing", async () => {
  await open("landing-unsaid");
  for (const title of TITLES.slice(0, 3)) {
    expect(chosen(title), title).toEqual([]);
    expect(said(title)).toContain("This factory's file doesn't say.");
    expect(said(title)).not.toContain("factory.yaml:");
  }
  // The runtime does write a tag then: its own.
  expect(said("Commit tag")).toContain(
    "This factory's file doesn't say, so the runtime writes its default.",
  );
  expect(said("Commit tag")).toContain("ofs-task: t-");
});

test("the factory's own check says what no longer looks, and what happens on a red branch", async () => {
  await open("landing-own-check");
  expect(chosen("How a change lands")).toEqual(["The factory's own check"]);
  expect(said("How a change lands")).toContain(
    'If main turns red, "Ask me" below puts it in your Inbox',
  );
  cleanup();
  await open("landing-revert");
  expect(said("How a change lands")).toContain("the watch below acts first.");
  expect(chosen("Other systems during review")).toEqual(["Wait for both"]);
  expect(chosen("When main turns red")).toEqual(["Revert first"]);
  expect(said("When main turns red")).toContain("If the revert does not apply");
  expect(
    within(region("Commit tag")).getByRole("textbox", { name: "Commit tag" }),
  ).toHaveProperty("value", "shop-task");
});

test("a script of the team's own is named, and the ways the design does not draw are said when they are set", async () => {
  await open("landing-custom");
  expect(chosen("How a change lands")).toEqual(["Merge without a queue"]);
  expect(chosen("When main turns red")).toEqual(["Custom"]);
  expect(said("When main turns red")).toContain(
    "land/on-red-main.mjsread-only here · named in factory.yaml",
  );
  expect(said("When main turns red")).toContain("Trunk is green again");
  cleanup();
  await open("landing-unwatched");
  expect(chosen("How a change lands")).toEqual(["A person merges"]);
  expect(chosen("When main turns red")).toEqual(["Fix forward first"]);
  expect(said("When main turns red")).toContain(
    "The automation self-healing that watches main is switched off",
  );
});

test("what is set to something not known here is said, with nothing chosen", async () => {
  await open("landing-not-known");
  expect(chosen("How a change lands")).toEqual([]);
  expect(said("How a change lands")).toContain("this page doesn't know");
  expect(chosen("When main turns red")).toEqual([]);
  expect(said("When main turns red")).toContain(
    "The file names the script away.mjs, which can't be read here",
  );
  // It is set through an alias, which has no line.
  expect(said("When main turns red")).toContain("Set in factory.yaml, so");
  expect(said("Commit tag")).toContain("a tag that can't be used");
  expect(said("Commit tag")).not.toContain("How it reads");
});

test("a file that cannot be read, and a server that does not say, are told apart", async () => {
  await open("landing-unread");
  for (const title of TITLES) {
    expect(said(title)).toContain("file can't be read here");
    expect(said(title)).not.toContain("doesn't say");
  }
  cleanup();
  await open("landing-no-answer");
  for (const title of TITLES)
    expect(said(title)).toContain("The server does not say.");
});

test("until the answer is here nothing is said to be set or not", async () => {
  const { services } = served("landing");
  const held: (() => void)[] = [];
  const answered = new Promise<void>((resolve) => held.push(resolve));
  const ask = async (path: string) => {
    if (path === landingPath(SHOP.id)) await answered;
    return services.ask(path);
  };
  render(<Shell services={{ ...services, ask }} />);
  await act(() => import("./settings.tsx"));
  await pass();
  const lands = region("How a change lands");
  expect(within(lands).getByRole("status").textContent).toContain(
    "Loading how a change lands",
  );
  expect(within(lands).queryAllByRole("radio")).toEqual([]);
  for (const go of held) go();
  await pass();
  expect(within(lands).queryByRole("status")).toBeNull();
  expect(chosen("How a change lands")).toEqual(["Merge queue"]);
});

test("names are listed as a sentence has them", () => {
  expect(listed([])).toBe("");
  expect(listed(["a"])).toBe("a");
  expect(listed(["a", "b"])).toBe("a and b");
  expect(listed(["a", "b", "c"])).toBe("a, b and c");
});
