/** What the Settings page says and does, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { switchExperimental } from "../../shell/experimental.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { rememberedMode } from "../../theme/mode.ts";
import { rememberedTheme, THEME_IDS } from "../../theme/theme.ts";
import { SHOP } from "./seed.ts";
import { BENCH } from "./settings.bench.ts";
import { GROUPS } from "./settings.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-mode");
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`settings/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./settings.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const words = () => main().textContent;
const region = (name: string) => within(main()).getByRole("region", { name });
const headings = () =>
  within(main())
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);

test("every state of the bench opens the page", () => {
  for (const id of BENCH.keys())
    expect(seededServer(`settings/${id}`), id).toBeDefined();
});

test("the page has the boards' six groups, each with its sections in the board's order", () => {
  expect(
    GROUPS.map(({ label, sections }) => [
      label,
      sections.map(({ title }) => title),
    ]),
  ).toEqual([
    [
      "Machine",
      [
        "Local machine",
        "Slots",
        "Factory source",
        "Turn limits",
        "Schedules",
        "Task history",
      ],
    ],
    [
      "Agents",
      [
        "Agents and sign-in",
        "Models by role",
        "Messages to agents",
        "Agent sessions",
      ],
    ],
    [
      "Gates and autonomy",
      ["Answering in this app", "Autonomy", "Improvement"],
    ],
    [
      "Landing",
      [
        "How a change lands",
        "Other systems",
        "When main turns red",
        "Commit tag",
      ],
    ],
    ["Integrations", ["Plugins", "CI", "Notifications"]],
    ["App", ["Appearance", "Tour", "Experimental", "About"]],
  ]);
});

test("Machine says what the server knows of this machine, and names no folder of it", async () => {
  await open("machine");
  expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
    "Factory settings",
  );
  expect(words()).toContain("Settings for storefront.");
  expect(within(main()).getByRole("tab", { selected: true }).textContent).toBe(
    "Machine",
  );
  expect(headings()).toEqual([
    "Local machine",
    "Slots",
    "Read this factory from",
    "Turn limits",
    "Schedules",
    "Task history",
  ]);
  const local = region("Local machine").textContent;
  expect(local).toContain("Online · pid 48213");
  expect(local).toContain("Started 3h ago · 2 tasks run now");
  expect(local).toContain("The runtime's homedefault");
  expect(
    within(region("Local machine")).getByRole("group", {
      name: "How many tasks run at once",
    }).textContent,
  ).toBe("2");
  const source = region("Read this factory from");
  expect(
    within(source)
      .getByRole("radio", { name: /^Working tree/ })
      .getAttribute("aria-checked"),
  ).toBe("true");
  expect(source.textContent).toContain(
    "storefront/factoryIn the runtime's home",
  );
  expect(source.textContent).toContain(
    "docs-siteexample-org/docs-siteBranch origin/main · at most 1 of its tasks at once",
  );
  expect(source.textContent).toContain(
    "release-trainOutside the runtime's homeWorking tree",
  );
  // No folder of this machine, in any spelling of one.
  expect(words()).not.toMatch(
    /~\/|[A-Za-z]:\\|\/(?:Users|home|private|var|tmp)\//,
  );
});

test("a factory that is read from a branch says so, and a runner that is not running", async () => {
  await open("machine-branch");
  const source = region("Read this factory from");
  expect(
    within(source)
      .getByRole("radio", { name: /^Branch/ })
      .getAttribute("aria-checked"),
  ).toBe("true");
  expect(source.textContent).toContain("Read fromBranch origin/main");
  expect(source.textContent).toContain("The root of the repository's checkout");
  cleanup();
  await open("machine-runner-off");
  const local = region("Local machine");
  expect(local.textContent).toContain("Not running");
  expect(local.textContent).toContain("The runtime's homeOFS_HOME");
  expect(
    within(local).getByRole("button", { name: /^Start runner/ }),
  ).toBeDefined();
});

test("for a session that changes nothing, every control of the machine is off", async () => {
  for (const state of ["machine-delegate", "gates", "app"]) {
    await open(state);
    const controls = [
      ...main().querySelectorAll<HTMLElement>(
        "button, [role=switch], [role=radio]",
      ),
    ].filter(
      (control) =>
        // A command is copied, a tab is opened, and the look of the page is the reader's own.
        control.closest(".kit-command, [role=tablist], .ofs-choices") ===
          null &&
        // So is what the page shows: the experimental features.
        !control
          .getAttribute("aria-label")
          ?.startsWith("Scorers, benchmarks") &&
        // The runner is started and stopped here, by a session that may (runner-acts.test.tsx).
        !/^(Start|Stop) runner$/.test(control.textContent),
    );
    expect(controls.length, state).toBeGreaterThan(0);
    for (const control of controls)
      expect(
        control.getAttribute("aria-disabled"),
        `${state}: ${control.textContent}`,
      ).toBe("true");
    cleanup();
  }
});

test("Agents says how each stands, its credential by the name of a variable, and each role", async () => {
  await open("agents");
  const signIn = region("Agents and sign-in").textContent;
  expect(signIn).toContain(
    "claude-codeRuns the workers that name no agent. Credential: CLAUDE_CODE_OAUTH_TOKEN; ANTHROPIC_API_KEY set and not passed.Set up",
  );
  expect(signIn).toContain(
    "opencodeCredential: its own sign-in, no variable is passed.Program not found",
  );
  expect(signIn).not.toContain("Signed in");
  expect(signIn).toContain("ofs doctor");
  const models = region("Models by role").textContent;
  // The two cards that chose nothing are gone: the list is what there is.
  expect(words()).not.toMatch(/Higher-quality|cost-efficient/);
  expect(within(region("Models by role")).queryAllByRole("radio")).toEqual([]);
  expect(models).toContain(
    "Implementerclaude-code · Opus 5.6set in the machine config",
  );
  expect(models).toContain(
    "Reviewercodex · model-review · reasoning higha high-risk review: codex · model-review-max · or claude-code · Sonnet 5.5 · set in the machine config",
  );
  expect(models).toContain(
    "Every other roleclaude-code · Sonnet 5.5the default",
  );
  // A model with a name says it, and its id on hover; an id that is not known stands as it is (AC1).
  expect(within(region("Models by role")).getByText("Opus 5.6").title).toBe(
    "claude-opus-5-6",
  );
  const sessions = region("Agent sessions").textContent;
  expect(sessions).toContain("claude plugin install ofs@ofs-runtime");
  expect(sessions).toContain("ofs mcp");
  expect(sessions).toContain(
    "Answer a gate: you do, or a delegate the machine config declares",
  );
});

test("Gates and autonomy lists the delegates, draws no PIN and no lock, and reads the factory's thresholds while improvement is shown", async () => {
  const { services } = await open("gates");
  const answering = region("Answering in this app").textContent;
  expect(answering).toContain(
    "release-desk-botanswers ship in storefront with approve; accepts changed files in storefront; runs retry and say in storefront",
  );
  expect(answering).toContain("ofs answer <gate> <choice> --as <delegate>");
  expect(answering).toContain(
    "answers gates and sends messages as whoever started it: a person, or a delegate",
  );
  expect(answering).not.toMatch(/answers no gate|sends no message/);
  expect(within(main()).queryByText(/Lock now|Auto-lock|Unlocked/)).toBeNull();
  expect(screen.queryByRole("region", { name: "Improvement" })).toBeNull();
  expect(main().textContent).not.toMatch(/scorer|improvement/i);
  act(() => switchExperimental(services.openStorage, true));
  await pass();
  const improvement = region("Improvement").textContent;
  expect(improvement).toContain("Unvalidated scorers");
  expect(improvement).toContain(
    "A pattern is a candidate atHow many signals of one kind it takes.3 signals",
  );
  expect(improvement).toContain("Seen in at least2 tasks");
  cleanup();
  await open("gates-no-delegate");
  expect(region("Answering in this app").textContent).toContain(
    "Delegates: this machine declares none",
  );
});

test("a machine config that cannot be used is said, and what is known without it is shown", async () => {
  await open("config-invalid-agents");
  expect(region("Agents and sign-in").textContent).toContain(
    "The machine config cannot be used",
  );
  expect(words()).toContain("Settings for storefront");
  cleanup();
  await open("config-invalid");
  expect(region("Read this factory from").textContent).toContain(
    "The machine config cannot be read",
  );
  expect(region("Local machine").textContent).toContain(
    "The machine config cannot be read",
  );
});

test("one section alone: its way is marked, and the top bar says where the reader is", async () => {
  const server = await open("one-appearance");
  expect(headings()).toEqual(["Appearance"]);
  const nav = within(main()).getByRole("navigation", { name: "In App" });
  const marked = [...nav.querySelectorAll("a")].filter(
    (link) => link.getAttribute("aria-current") === "true",
  );
  expect(marked.map((link) => link.textContent)).toEqual(["Appearance"]);
  const bar = screen.getByRole("banner");
  const back = within(bar).getByRole("link", { name: "Factory settings" });
  expect(back.getAttribute("href")).toMatch(/\/settings\/app$/);
  expect(bar.textContent).toContain("Appearance");
  // A tab leads to its group, with every section of it.
  fireEvent.click(within(main()).getByRole("tab", { name: "Integrations" }));
  await pass();
  expect(server.services.addresses.current()).toMatch(
    /\/settings\/integrations$/,
  );
  expect(headings()).toEqual(["Plugins", "CI", "Notifications"]);
});

test("a part the settings do not have is said, with the way back", async () => {
  await open("no-such-part");
  expect(words()).toContain("The settings have no such part.");
  expect(
    within(main())
      .getByRole("link", { name: "Open the settings" })
      .getAttribute("href"),
  ).toMatch(/\/settings$/);
});

test("the address of the Improvement section says that it is switched off, until the switch is on", async () => {
  const { services } = await open("gates");
  const [, factory] = services.addresses.current().split("/");
  act(() => services.addresses.go(`/${factory}/settings/gates/improvement`));
  await pass();
  expect(words()).toContain("Experimental, switched off");
  expect(words()).not.toContain("no such part");
  expect(
    within(main())
      .getByRole("link", { name: "Experimental settings" })
      .getAttribute("href"),
  ).toBe(`/${factory}/settings/app/experimental`);
  act(() => switchExperimental(services.openStorage, true));
  await pass();
  expect(headings()).toEqual(["Improvement"]);
});

test("until the server has said which themes it has, the cards hold their place and none is said to be chosen", async () => {
  const server = seededServer("settings/app-custom");
  if (server === undefined) throw new Error("no state app-custom");
  const held: (() => void)[] = [];
  const said = new Promise<void>((resolve) => held.push(resolve));
  const ask = async (path: string) => {
    if (path === "/api/themes") await said;
    return server.services.ask(path);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./settings.tsx"));
  await pass();
  const appearance = region("Appearance");
  expect(appearance.textContent).toContain("Loading the themes");
  // The cards are laid out, so that nothing moves, and are neither read nor pressed.
  expect(within(appearance).queryAllByRole("radio")).toEqual([]);
  expect(appearance.textContent).not.toContain("start the control room with");
  for (const say of held) say();
  await pass();
  expect(appearance.textContent).not.toContain("Loading the themes");
  expect(
    within(appearance).getByRole("radio", { name: /^Harvest/ }),
  ).toHaveProperty("checked", true);
});

test("the theme is chosen on the page, shown at once and kept in this browser", async () => {
  const server = await open("app-custom");
  const root = document.documentElement;
  const { openStorage } = server.services;
  const appearance = region("Appearance");
  const card = (name: RegExp) =>
    within(appearance).getByRole("radio", { name });
  // The server starts with the person's file; nothing is chosen yet.
  expect(card(/^Harvest/)).toHaveProperty("checked", true);
  expect(rememberedTheme(openStorage)).toBeUndefined();
  fireEvent.click(card(/^Default/));
  expect(root.getAttribute("data-theme")).toBe("default");
  expect(rememberedTheme(openStorage)).toBe("default");
  expect(card(/^Default/)).toHaveProperty("checked", true);
  fireEvent.click(card(/^Harvest/));
  expect(root.getAttribute("data-theme")).toBe("custom");
  expect(rememberedTheme(openStorage)).toBe("custom");
  // A built-in theme is chosen as the default is, and each is offered.
  fireEvent.click(card(/^Harbor/));
  expect(root.getAttribute("data-theme")).toBe("harbor");
  expect(rememberedTheme(openStorage)).toBe("harbor");
  expect(card(/^Harbor/)).toHaveProperty("checked", true);
  expect(
    within(appearance)
      .getAllByRole("radio")
      .map((radio) => radio.getAttribute("value")),
  ).toEqual(THEME_IDS);
});

test("without a file of the person's, Custom is off and the command that gives one is shown", async () => {
  await open("app");
  const appearance = region("Appearance");
  const custom = within(appearance).getByRole("radio", { name: /^Custom/ });
  expect(custom.getAttribute("aria-disabled")).toBe("true");
  expect(appearance.textContent).toContain("ofs ui --theme <file.css>");
  expect(appearance.textContent).not.toMatch(/~\/|\.ofs\//);
});

test("the mode is chosen on the page, shown at once and kept; the system's is followed when set to", async () => {
  const server = await open("app");
  const root = document.documentElement;
  const { openStorage } = server.services;
  const appearance = region("Appearance");
  const mode = (name: string) =>
    within(appearance).getByRole("button", { name });
  expect(mode("System").getAttribute("aria-pressed")).toBe("true");
  expect(appearance.textContent).toContain(
    "Follows the system. Light right now.",
  );
  fireEvent.click(mode("Dark"));
  expect(root.getAttribute("data-mode")).toBe("dark");
  expect(rememberedMode(openStorage)).toBe("dark");
  expect(appearance.textContent).toContain("Always dark.");
  fireEvent.click(mode("Light"));
  expect(root.getAttribute("data-mode")).toBe("light");
  expect(appearance.textContent).toContain("Always light.");
  fireEvent.click(mode("System"));
  expect(root.hasAttribute("data-mode")).toBe(false);
  expect(rememberedMode(openStorage)).toBe("system");
});

test("About says the version and the runner, and nothing it does not know", async () => {
  await open("app");
  const about = region("About").textContent;
  expect(about).toContain("App0.2.5");
  expect(about).toContain("Runtimeofs 0.2.5");
  expect(about).toContain("SpecThe server does not say");
  expect(about).toContain("Runnerpid 48213 · started 3h ago");
});

test("loading, a server that does not answer, and an answer that cannot be read", async () => {
  await open("loading");
  expect(within(main()).getByRole("status").textContent).toContain(
    "Loading the settings",
  );
  cleanup();
  await open("cannot-be-read");
  await pass(60_000);
  expect(words()).toContain(
    "The server's answer about this machine cannot be read.",
  );
});

test("the experimental features are switched by a session that may not act too", async () => {
  await open("app-experimental");
  const experimental = region("Experimental");
  const name = "Scorers, benchmarks and self-improvement";
  expect(experimental.textContent).toBe(`Experimental${name}`);
  const toggle = within(experimental).getByRole("switch", { name });
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  cleanup();
  const { services } = await open("machine-delegate");
  act(() => services.addresses.go(`/${SHOP.id}/settings/app/experimental`));
  await pass();
  const off = within(region("Experimental")).getByRole("switch", { name });
  expect(off.getAttribute("aria-disabled")).toBeNull();
  fireEvent.click(off);
  expect(off.getAttribute("aria-checked")).toBe("true");
});
