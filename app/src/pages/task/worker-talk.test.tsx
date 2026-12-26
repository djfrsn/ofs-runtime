// @module-tag ordinary
/**
 * The conversation of an agent in the timeline: which line opens which, what the address says of
 * it, and what stays when the task goes on. Over the made-up server. Its height, how it follows its
 * newest entry, the page it can fill and the keyboard: `test/browser/next/task-worker-talk.test.ts`.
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
import { openEarlier } from "./earlier.testing.ts";
import { readTaskPlace, taskPlaceAddress } from "./place.ts";
import { InSight, pass } from "./talk.testing.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", InSight);
  // The tests' page has no layer over it.
  HTMLElement.prototype.showPopover = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const TASK = "/api/task/t-depth2";

/** The task that was sent back to a stage, at this place; `change` is made to the answer about it. */
async function open(
  place = "",
  change: (answer: string) => string = (answer) => answer,
) {
  const server = seededServer("task/timeline-talks");
  if (server === undefined) throw new Error("no such state");
  const { services } = server;
  const { addresses } = services;
  addresses.replace(addresses.current().replace(/\?.*/, "") + place);
  const ask: typeof services.ask = async (path, ...rest) => {
    const answer = await services.ask(path, ...rest);
    return path === TASK ? new Response(change(await answer.text())) : answer;
  };
  render(<Shell services={{ ...services, ask }} />);
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  await pass();
  return addresses;
}

const FIRST = "Lifecycle worker : conversation of Implement, 3 turns";
const SECOND = "Lifecycle worker : conversation of Implement, visit 2, 3 turns";
const line = (name: string) => screen.getByRole("button", { name });
const isOpen = (name: string) => line(name).getAttribute("aria-expanded");
const press = async (part: HTMLElement) => {
  fireEvent.click(part);
  await pass();
  await pass();
};
/** What the conversation under a line says. */
const under = (name: string) => {
  const area = document.getElementById(
    line(name).getAttribute("aria-controls") ?? "",
  );
  if (area === null) throw new Error(`${name} is closed`);
  return within(area).getByRole("region", { name: /^Conversation of/ });
};

test("a press on the worker's line opens its conversation right under it, and the next closes it (AC1)", async () => {
  const addresses = await open();
  expect(isOpen(SECOND)).toBe("false");
  await press(line(SECOND));
  expect(isOpen(SECOND)).toBe("true");
  expect(line(SECOND).closest("li")?.contains(under(SECOND))).toBe(true);
  expect(under(SECOND).querySelectorAll("li").length).toBeGreaterThan(3);
  // The page is the same, and its address leads back to it.
  expect(document.querySelector(".ofs-visit-main")).toBeNull();
  expect(addresses.current()).toMatch(/\/t-depth2\?conversation=4$/);
  await press(line(SECOND));
  expect(isOpen(SECOND)).toBe("false");
  expect(screen.queryByRole("region", { name: /^Conversation of/ })).toBeNull();
  expect(addresses.current()).toMatch(/\/t-depth2$/);
});

test("each visit of a stage has its own conversation, and both are open at once (AC4)", async () => {
  await open();
  openEarlier();
  await press(line(FIRST));
  await press(line(SECOND));
  expect([isOpen(FIRST), isOpen(SECOND)]).toEqual(["true", "true"]);
  const [first, second] = [under(FIRST), under(SECOND)];
  expect(first).not.toBe(second);
  // Only the one that is at work thinks.
  expect(first.textContent).not.toContain("The agent is thinking");
  expect(second.textContent).toContain("The agent is thinking");
});

test("an address that names them shows the timeline with them open, one of an earlier stage too (AC5)", async () => {
  await open("?conversation=3&conversation=4");
  expect([isOpen(FIRST), isOpen(SECOND)]).toEqual(["true", "true"]);
  cleanup();
  await open("?conversation=3");
  expect([isOpen(FIRST), isOpen(SECOND)]).toEqual(["true", "false"]);
});

test("an address that names a visit that is not there, or nothing that is one, opens nothing", async () => {
  await open("?conversation=9&conversation=x&conversation=0");
  expect(isOpen(SECOND)).toBe("false");
  expect(screen.queryByRole("region", { name: /^Conversation of/ })).toBeNull();
});

test("folding a stage hides its summary and leaves its conversation open", async () => {
  await open("?conversation=4");
  const fold = screen.getByRole("button", { name: "Implement: running" });
  expect(fold.getAttribute("aria-expanded")).toBe("true");
  await press(fold);
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector(".ofs-block")).toBeNull();
  under(SECOND);
});

test("the row of an earlier visit stays when its conversation is closed, and goes with the earlier ones", async () => {
  const addresses = await open("?conversation=3");
  await press(line(FIRST));
  expect(isOpen(FIRST)).toBe("false");
  await press(line(FIRST));
  // The path has one step for the stage: it takes the earlier visit away, and its conversation.
  const steps = screen.getByRole("region", { name: "Stages" });
  await press(within(steps).getByRole("button", { name: /^Implement/ }));
  expect(screen.queryByRole("button", { name: FIRST })).toBeNull();
  line(SECOND);
  expect(addresses.current()).toMatch(/\/t-depth2$/);
});

test("a worker that had no turn has a line that opens nothing", async () => {
  await open("?conversation=4", (answer) => {
    const said: {
      task: { stageVisits: { turns: number }[]; turnInProgress?: object };
    } = JSON.parse(answer);
    const last = said.task.stageVisits[3];
    if (last === undefined) throw new Error("no visit");
    last.turns = 0;
    delete said.task.turnInProgress;
    return JSON.stringify(said);
  });
  const workers = screen.getByRole("list", { name: "Workers of Implement" });
  expect(workers.textContent).toContain("Lifecycle worker");
  expect(within(workers).queryByRole("button")).toBeNull();
  expect(screen.queryByRole("region", { name: /^Conversation of/ })).toBeNull();
});

test("a turn that was cut counts, and a conversation that is read stays open at its end", async () => {
  await open("?conversation=4", (answer) => {
    const said: {
      task: {
        stageVisits: { turns: number; turnsBegun?: number }[];
        turnInProgress?: object;
      };
    } = JSON.parse(answer);
    const last = said.task.stageVisits[3];
    if (last === undefined) throw new Error("no visit");
    last.turns = 0;
    last.turnsBegun = 3;
    delete said.task.turnInProgress;
    return JSON.stringify(said);
  });
  expect(isOpen(SECOND)).toBe("true");
  under(SECOND);
});

test("a stage that waits has not ended: its conversation follows, and that of one that ended does not", async () => {
  await open("?conversation=3&conversation=4", (answer) => {
    const said: { task: { status: string; turnInProgress?: object } } =
      JSON.parse(answer);
    said.task.status = "waiting_gate";
    delete said.task.turnInProgress;
    return JSON.stringify(said).replaceAll('"turns":2', '"turns":3');
  });
  const follows = (name: string) =>
    under(name).parentElement?.matches(".ofs-window-frame");
  expect(follows(SECOND)).toBe(true);
  expect(follows(FIRST)).toBe(false);
});

test("filled, the page has the conversation with its stage and worker, and going back gives the icon the focus", async () => {
  await open("?conversation=4");
  const said = under(SECOND);
  const fill = screen.getByRole("button", { name: "Fill the page" });
  await press(fill);
  const page = screen.getByRole("dialog", {
    name: "Conversation of Lifecycle worker, Implement, visit 2",
  });
  // The same element, so that nothing in it is lost.
  expect(page.contains(said)).toBe(true);
  // Nothing else of the page is reached meanwhile: neither its own line nor what is around it.
  expect(line(SECOND).closest("[inert]")).not.toBeNull();
  expect(page.closest("[inert]")).toBeNull();
  expect(page.textContent).toMatch(/^ImplementVisit 2Lifecycle worker/);
  await press(within(page).getByRole("button", { name: "Back to the task" }));
  expect(document.querySelector('dialog, [role="dialog"]')).toBeNull();
  expect(document.querySelector("[inert]")).toBeNull();
  expect(under(SECOND)).toBe(said);
  expect(document.activeElement).toBe(fill);
});

test("the address keeps the open conversations in the order they were opened, and beside a stage has none", () => {
  const address = taskPlaceAddress("f", "t", {
    talks: ["4", "3"],
    thought: "a/b",
  });
  expect(address).toMatch(/\?conversation=4&conversation=3&thought=a%2Fb$/);
  expect(readTaskPlace(address)).toMatchObject({
    talks: ["4", "3"],
    thought: "a/b",
  });
  expect(readTaskPlace("/f/tasks/t?stage=2&conversation=open").talks).toEqual(
    [],
  );
  expect(
    readTaskPlace("/f/tasks/t?conversation=3&conversation=3").talks,
  ).toEqual(["3"]);
});
