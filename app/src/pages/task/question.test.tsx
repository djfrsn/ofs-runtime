/**
 * The box of a reply while a question of the task is open: what lies over it and what it says to
 * whom, the way to the question, and that the box and its words are as they were afterwards.
 */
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
import { ACTING_STATES } from "./seed-acting.ts";
import { made, RUNNING, WAITING } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/**
 * Opens a state, with `search` in its address; `then` is what the server answers from now on, told
 * by its stream.
 */
async function open(state: string, search = "") {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  let since: ReadonlyMap<string, object> = new Map();
  const { ask, addresses } = server.services;
  addresses.go(addresses.current() + search);
  const services = {
    ...server.services,
    ask: async (path: string) => {
      const said = since.get(path);
      return said === undefined ? ask(path) : Response.json(said);
    },
  };
  render(<Shell services={services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return async (answers: ReadonlyMap<string, object>) => {
    since = answers;
    server.breakStream();
    server.returnStream();
    await pass();
  };
}

const YOURS = "This task is waiting for your answer";
const ANY = "This task is waiting for an answer";

const box = () => screen.getByRole("region", { name: /^Reply to/ });
const words = () =>
  within(box()).getByLabelText<HTMLTextAreaElement>(/^Message to/);
const covered = () => words().closest("[inert]") !== null;
const way = () => screen.queryByRole("button", { name: "Go to the question" });
const go = () => fireEvent.click(way() ?? box());
/** The gate whose card holds the focus. */
const focusedGate = () =>
  document.activeElement?.closest("section")?.getAttribute("aria-label");

test("an open gate covers the box, takes no focus by itself, and the button leads to the chosen answer", async () => {
  await open("waiting");
  expect(within(box()).getByText(YOURS)).toBeDefined();
  expect(covered()).toBe(true);
  expect(box().contains(document.activeElement)).toBe(false);
  fireEvent.click(screen.getByRole("radio", { name: "reject" }));
  go();
  expect(document.activeElement).toBe(
    screen.getByRole("radio", { name: "reject" }),
  );
  expect(focusedGate()).toBe("Human gate: ship, after Review");
});

test("with two gates open the button leads to the first on the page, whatever order the server has", async () => {
  await open("waiting-two");
  const gates = screen
    .getAllByRole("region", { name: /^Human gate/ })
    .map((gate) => gate.getAttribute("aria-label"));
  expect(gates).toEqual([
    "Human gate: ship, after Review",
    "Human gate: docs, after Review",
  ]);
  go();
  expect(focusedGate()).toBe(gates[0]);
});

test("where the answer is not this person's to give, or a delegate is at it, it says only that one is waited for", async () => {
  for (const state of [
    "waiting-read-only",
    "waiting-delegate",
    "waiting-looked-at",
    "fields-absent",
  ]) {
    await open(state);
    expect(within(box()).queryByText(YOURS), state).toBeNull();
    expect(within(box()).getByText(ANY), state).toBeDefined();
    expect(covered(), state).toBe(true);
    go();
    expect(focusedGate(), state).toMatch(/^Human gate: ship/);
    cleanup();
  }
});

test("a gate that takes any words has no answers to choose: the button leads to its note", async () => {
  await open("fields-absent");
  go();
  expect(document.activeElement?.tagName).toBe("TEXTAREA");
});

test("a worker that asked for a decision: the card says so and what it asks, once, and nothing of attempts, visits or checks", async () => {
  await open("waiting-decision");
  const card = screen.getByRole("group", {
    name: "implement-worker needs a decision",
  });
  expect(
    within(card).getByRole("heading", {
      name: "implement-worker needs a decision",
    }),
  ).toBeDefined();
  expect(card.textContent).toContain("Which index should the nightly job");
  expect(card.textContent).not.toMatch(/attempt|visit|checks|can't go on/i);
  const said = screen.getByRole("main").textContent;
  expect(said.split("Which index should the nightly job")).toHaveLength(2);
  // The form that answers it is under the card, and the message box leads to it.
  expect(within(box()).getByText(YOURS)).toBeDefined();
  go();
  expect(document.activeElement?.tagName).toBe("TEXTAREA");
  expect(focusedGate()).toBe("Human gate: blocked, after Implement");
});

test("a gate of the blueprint has no such card, and its question stands on the gate's own", async () => {
  await open("waiting");
  expect(screen.queryByRole("group", { name: /needs a decision$/ })).toBeNull();
  expect(screen.getByRole("main").textContent).toContain("The gate asks");
});

test("from an open document the button leads back to the timeline, where the question is", async () => {
  await open("waiting", "?view=documents&doc=spec.html");
  expect(screen.queryByRole("region", { name: /^Human gate/ })).toBeNull();
  go();
  expect(focusedGate()).toBe("Human gate: ship, after Review");
});

test("words typed before a gate opened stay under the layer, and are the person's again once it is answered", async () => {
  const say = await open("running-person");
  const TYPED = "Log how long the build took.";
  expect([covered(), way()]).toEqual([false, null]);
  const typedIn = words();
  fireEvent.change(typedIn, { target: { value: TYPED } });

  const at = { ...WAITING, id: RUNNING.id };
  const rights = [...ACTING_STATES.waiting.answers].filter(([path]) =>
    path.includes("gate"),
  );
  await say(new Map([...made(at).answers, ...rights]));
  expect(within(box()).getByText(YOURS)).toBeDefined();
  expect([covered(), typedIn.value]).toEqual([true, TYPED]);

  await say(made(RUNNING).answers);
  expect([covered(), way()]).toEqual([false, null]);
  // The same box, not another with the same words.
  expect(words()).toBe(typedIn);
  expect([typedIn.value, typedIn.readOnly]).toEqual([TYPED, false]);
});

test("a task without a question, held or failed or at work, has the box as it is", async () => {
  for (const state of ["running-person", "held-person", "failed-person"]) {
    await open(state);
    expect([state, covered(), way()]).toEqual([state, false, null]);
    cleanup();
  }
});
