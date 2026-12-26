/** What the first-run pages say and send, over their made-up server; their look: `test/browser/next/`. */
import { focusManager } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { madeUpCard, madeUpOverview } from "../data/made-up.ts";
import { switchExperimental } from "../shell/experimental.ts";
import { shell } from "./acts.ts";
import { isSetup, readSetup, stepAddress } from "./address.ts";
import { STATES, seededSetup } from "./seed.ts";
import { Setup } from "./setup.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededSetup(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Setup services={server.services} />);
  await pass();
  return server;
}

const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const off = (element: HTMLElement) =>
  element.getAttribute("aria-disabled") === "true" ||
  element.hasAttribute("disabled");
const type = (label: string | RegExp, text: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const command = () =>
  document.querySelector(".kit-command-text")?.textContent ?? null;
const ID = "storefront-1a2b3c4d";

test("an address is a step of these pages, or it is not", () => {
  expect(readSetup("/setup")).toEqual({ kind: "create" });
  expect(readSetup("/setup/")).toEqual({ kind: "create" });
  expect(readSetup(stepAddress("a b", "ready"))).toEqual({
    kind: "step",
    factory: "a b",
    step: "ready",
  });
  expect(readSetup("/setup/a/elsewhere")).toEqual({ kind: "unknown" });
  expect(readSetup("/setup/a/ready/more")).toEqual({ kind: "unknown" });
  expect(isSetup("/setup/a/ready")).toBe(true);
  expect(isSetup("/setups")).toBe(false);
  expect(isSetup("/")).toBe(false);
});

test("a command is written as a shell reads it back", () => {
  expect(shell(["ofs", "register", "~/code/shop"])).toBe(
    "ofs register ~/code/shop",
  );
  expect(shell(["ofs", "register", "/a b/it's"])).toBe(
    "ofs register '/a b/it'\\''s'",
  );
});

test("on a machine with no factory the first step says so, with the agents it found", async () => {
  await open("empty");
  expect(title()).toBe("Create a factory");
  const picture = screen.getByRole("complementary", { name: "This machine" });
  expect(picture.textContent).toContain("no factory yet");
  expect(picture.textContent).toContain(
    "claude-coderuns the workers that name no agent",
  );
  expect(picture.textContent).toContain("codexinstalled, not set up");
  expect(picture.textContent).toContain("opencodenot installed");
  expect(document.title).toContain("Set up a factory");
});

test("the window's title counts the gates of every factory here too, and says nothing when none waits", async () => {
  const server = seededSetup("one-more");
  if (server === undefined) throw new Error("no such state");
  const { ask } = server.services;
  let waiting = [2, 1];
  const overview = () =>
    madeUpOverview({
      factories: waiting.map((openGates, at) =>
        madeUpCard("shop", at, { openGates }),
      ),
    });
  render(
    <Setup
      services={{
        ...server.services,
        ask: async (path) =>
          path === "/api/overview" ? Response.json(overview()) : ask(path),
      }}
    />,
  );
  await pass();
  expect(document.title).toBe("(3) Set up a factory · ofs control room");
  // No stream tells these pages that a gate was answered: they ask again, hidden or not.
  waiting = [0, 0];
  focusManager.setFocused(false);
  await pass(30_000);
  expect(document.title).toBe("Set up a factory · ofs control room");
});

test("what is not built is drawn, off, and says so", async () => {
  await open("empty");
  const scratch = screen.getByRole("radio", { name: /Create from scratch/ });
  expect(off(scratch)).toBe(true);
  expect(scratch.getAttribute("aria-checked")).toBe("false");
  expect(off(button(/Find factory definitions/))).toBe(true);
  fireEvent.click(scratch);
  expect(scratch.getAttribute("aria-checked")).toBe("false");
});

test("a typed folder is registered, and the page moves to the factory's repositories", async () => {
  const server = await open("empty");
  expect(off(button("Continue"))).toBe(true);
  fireEvent.click(button("Continue"));
  expect(server.sent).toEqual([]);
  type("The factory's folder", "  ~/code/storefront/factory ");
  expect(off(button("Continue"))).toBe(false);
  fireEvent.click(button("Continue"));
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/register", { path: "~/code/storefront/factory" }],
  ]);
  expect(title()).toBe("Set up your factory");
  expect(server.services.addresses.current()).toBe(`/setup/${ID}/repositories`);
});

test.each([
  ["started-by-agent", "started by an agent"],
  ["delegate", "acts as the delegate night-shift"],
])(
  "a control room that is %s registers nothing and gives the command",
  async (state, words) => {
    const server = await open(state);
    type("The factory's folder", "~/code/shop");
    expect(off(button("Continue"))).toBe(true);
    fireEvent.click(button("Continue"));
    fireEvent.keyDown(screen.getByLabelText("The factory's folder"), {
      key: "Enter",
    });
    await pass();
    expect(server.sent).toEqual([]);
    expect(document.body.textContent).toContain(words);
    expect(command()).toBe("ofs register ~/code/shop");
  },
);

test("a refusal is shown at the field, with what is wrong in the files and the command", async () => {
  await open("does-not-validate");
  type("The factory's folder", "~/code/storefront/factory");
  fireEvent.click(button("Continue"));
  await pass();
  expect(title()).toBe("Create a factory");
  const field = screen.getByLabelText("The factory's folder");
  expect(field.getAttribute("aria-invalid")).toBe("true");
  const note = document.getElementById(
    field.getAttribute("aria-describedby") ?? "",
  );
  expect(note?.textContent).toContain("does not validate");
  expect(note?.textContent).toContain("which has no file");
  expect(note?.textContent).toContain("the front matter has no role");
  expect(command()).toBe("ofs register '~/code/storefront/factory'");
});

const rows = () =>
  within(screen.getByRole("list", { name: "The factory's repositories" }))
    .getAllByRole("listitem")
    .map((row) => row.textContent);

test("a repository takes its folder, and then has its checkout", async () => {
  const server = await open("no-checkout");
  expect(title()).toBe("Set up your factory");
  expect(rows()).toEqual([
    "example/storefrontno checkout on this machineChoose folder…",
    "example/checkout-apino checkout on this machineChoose folder…",
  ]);
  fireEvent.click(
    screen.getAllByRole("button", { name: "Choose folder…" })[0]!,
  );
  type("The folder of the checkout of example/storefront", "~/code/storefront");
  fireEvent.click(button("Use folder"));
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/checkout",
      { repository: "github:example/storefront", path: "~/code/storefront" },
    ],
  ]);
  expect(rows()[0]).toBe(
    "example/storefronthas a checkout on this machinecheckout found",
  );
  expect(document.body.textContent).toContain("1 of 2 with a checkout");
});

test("a folder that is no checkout is refused at its row", async () => {
  await open("not-a-checkout");
  fireEvent.click(
    screen.getAllByRole("button", { name: "Choose folder…" })[0]!,
  );
  type("The folder of the checkout of example/storefront", "~/code/elsewhere");
  fireEvent.click(button("Use folder"));
  await pass();
  expect(document.body.textContent).toContain("is not a git work tree");
  expect(command()).toBe(
    "ofs checkout github:example/storefront '~/code/elsewhere'",
  );
});

test("the blueprint step counts what the factory's files hold and draws its stages", async () => {
  await open("blueprint");
  expect(title()).toBe("Meet your factory's blueprint");
  expect(document.body.textContent).toContain(
    "4 stages · 10 transitions · 2 gates",
  );
  const flow = screen.getByRole("img", { name: /The blueprint of storefront/ });
  expect(flow.textContent).toContain("plan");
  expect(flow.textContent).toContain("Orchestrated by implementer");
  expect(off(button(/Replay the tour/))).toBe(true);
});

test.each([
  ["not-ready", "Not ready yet", "ofs start"],
  ["ready", "Ready to run", "ofs start"],
  ["running", "Factory running!", null],
])(
  "the last step in the state %s is titled %j",
  async (state, words, start) => {
    const { services } = await open(state);
    expect(title()).toBe(words);
    expect(command()).toBe(start);
    const checks = screen.getByRole("list", { name: "Checks of this machine" });
    expect(checks.textContent).toContain(
      start === null
        ? "Runner startedpid 4821"
        : "Needs attention: Runner not running",
    );
    const next = screen.getByRole("link", { name: /start your first task/ });
    expect(next.getAttribute("href")).toBe(`/${ID}/new-task`);
    expect(document.body.textContent).not.toMatch(/scorer|improvement/i);
    act(() => switchExperimental(services.openStorage, true));
    expect(document.body.textContent).toContain("ScorersNot built yet");
    expect(document.body.textContent).toContain("ImprovementNot built yet");
    expect(off(screen.getByRole("switch", { name: "Improvement" }))).toBe(true);
    for (const radio of screen.getAllByRole("radio"))
      expect(off(radio)).toBe(true);
  },
);

test("a person starts the runner from the last step, and the step then says it runs", async () => {
  const server = await open("ready");
  expect(title()).toBe("Ready to run");
  fireEvent.click(button("Start runner"));
  await pass(3000);
  expect(server.sent).toEqual([["/api/act/runner/start", {}]]);
  expect(title()).toBe("Factory running!");
  expect(screen.queryByRole("button", { name: "Start runner" })).toBeNull();
});

test("a start the server refuses is said, and the step stays as it was", async () => {
  const server = await open("runner-refused");
  fireEvent.click(button("Start runner"));
  await pass(3000);
  expect(server.sent).toEqual([["/api/act/runner/start", {}]]);
  expect(document.body.textContent).toContain(
    "Another runner holds this machine. In your terminal: ofs status",
  );
  expect(title()).toBe("Ready to run");
});

test("a delegate gets the runner's command, and its click sends nothing", async () => {
  const server = await open("ready-delegate");
  fireEvent.click(button("Start runner"));
  await pass();
  expect(document.body.textContent).toContain(
    "acts as the delegate night-shift, and starting and stopping the runner are a person's commands.",
  );
  expect(server.sent).toEqual([]);
});

test("everything a factory lacks is a check that needs attention", async () => {
  await open("much-to-fix");
  const checks = screen.getByRole("list", { name: "Checks of this machine" });
  for (const words of [
    "factory.yaml does not validate2 errors",
    "A repository has no checkoutgithub:example/storefront",
    "Role editor has no agentwriter",
    "Agent codex is not on this machinereviewer",
  ])
    expect(checks.textContent).toContain(words);
});

test("a machine with no agent says of each that it is not installed", async () => {
  await open("no-agent");
  const picture = screen.getByRole("complementary", { name: "This machine" });
  expect(picture.textContent).toContain("claude-codechosen, but not installed");
});

test("a factory that is not registered, and an address that is no step, lead back to the start", async () => {
  await open("no-such-factory");
  // The read is tried once more before it is given up.
  await pass(5000);
  expect(document.body.textContent).toContain("This factory cannot be read.");
  expect(
    screen.getByRole("link", { name: "Start again" }).getAttribute("href"),
  ).toBe("/setup");
  cleanup();
  await open("no-such-step");
  expect(document.body.textContent).toContain("There is no such step.");
});

test.each([...STATES.keys()])(
  "the state %s draws, and shows no folder of this machine but a typed one",
  async (state) => {
    await open(state);
    expect(document.body.textContent).not.toMatch(
      /\/(Users|home|private|var)\//,
    );
    expect(screen.getAllByRole("main").length).toBe(1);
  },
);
