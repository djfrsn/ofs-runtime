/**
 * The activity of a visit that is under way, over the made-up server: the newest rows come by
 * themselves at the end of the list, and nothing moves while a person reads.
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
import { activityAnswers, type MadeCall, piecesOf } from "./seed-activity.ts";
import { BOARD_RUNNING, callsWhileRunning } from "./seed-visit-board.ts";
import { listed } from "./seed-visit-events.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/**
 * Opens a made-up state. `newer` holds answers that take the place of the state's own, and `tell`
 * says on the stream that the turn of the task changed, as the server does when a call is added.
 */
async function open(state: string, first: readonly [string, object][] = []) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const newer = new Map<string, object>(first);
  const streams: EventTarget[] = [];
  const { services } = server;
  const [, factoryId = "", , taskId = ""] = services.addresses
    .current()
    .split(/[/?]/);
  render(
    <Shell
      services={{
        ...services,
        ask: (path) =>
          newer.has(path)
            ? Promise.resolve(new Response(JSON.stringify(newer.get(path))))
            : services.ask(path),
        openStream: () => {
          const stream = services.openStream();
          streams.push(stream);
          return stream;
        },
      }}
    />,
  );
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  await pass();
  await openActivity();
  const tell = async (answers: readonly [string, object][]) => {
    for (const [path, answer] of answers) newer.set(path, answer);
    const data = JSON.stringify({ factoryId, taskId });
    for (const stream of streams)
      stream.dispatchEvent(new MessageEvent("turn", { data }));
    await pass();
    await pass();
  };
  return { tell };
}

/** Every row of the page is closed at first; the activity opens by its own, unless the address did. */
async function openActivity() {
  const row = screen.queryByRole("button", { name: "Activity" });
  if (row?.getAttribute("aria-expanded") !== "false") return;
  fireEvent.click(row);
  await pass();
  await pass();
}

const list = () =>
  screen.getByRole("list", { name: "The events, oldest first" });

/** What each row of the list is known by, in the order they are drawn. */
const rows = () =>
  [...list().querySelectorAll(":scope > li")].map(
    (row) => row.id || row.className,
  );

const row = (id: string) => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`no row ${id}`);
  return found;
};

const head = () =>
  document.querySelector(".ofs-activity-head")?.textContent ?? "";

/** Opens the row of the command of several lines, which is to read it. */
async function read() {
  const face = row("call-11-44").querySelector("button.ofs-activity-face");
  if (face === null)
    throw new Error("the row of the long command does not open");
  fireEvent.click(face);
  await pass();
}

const BASE = "/api/task/t-depth2/visit/4";

/** The running visit a little later: the call that was under way has ended and others were made. */
function later(more: readonly MadeCall[], events = BOARD_RUNNING) {
  const calls = (n: number) => {
    const before = callsWhileRunning(n) ?? [];
    if (n !== 3) return before;
    const last = before.at(-1);
    return [
      ...before.slice(0, -1),
      ...(last === undefined
        ? []
        : [{ ...last, endedAt: "2026-01-15T10:08:02.000Z" }]),
      ...more,
    ];
  };
  return activityAnswers(BASE, piecesOf(events, { calls, running: true }));
}

const MORE: readonly MadeCall[] = [
  {
    kind: "edit",
    title: "Edit src/flags.ts",
    at: "2026-01-15T10:08:05.000Z",
    endedAt: "2026-01-15T10:08:06.000Z",
  },
  { kind: "execute", title: "npx eslint .", at: "2026-01-15T10:08:09.000Z" },
];

test("at the end of the list the newest rows come by themselves", async () => {
  const { tell } = await open("visit-running");
  expect(rows().at(-1)).toBe("ofs-activity-now");
  expect(list().textContent).toContain("47 tool calls so far");
  await tell(later(MORE));
  expect(list().textContent).toContain("49 tool calls so far");
  expect(rows().slice(-3)).toEqual([
    "call-11-47",
    "call-11-48",
    "ofs-activity-now",
  ]);
  expect(list().querySelector(".ofs-activity-now")?.textContent).toContain(
    "Running now npx eslint .",
  );
  expect(row("call-11-47").textContent).toContain("Run npm test");
  expect(document.querySelector(".ofs-latest")).toBeNull();
});

test("while a row is open the rows stay as they are: a button says how many are new and shows them", async () => {
  const { tell } = await open("visit-running");
  await read();
  const before = rows();
  await tell(later(MORE));
  // The rows that are listed are brought up to date: the call that was under way has ended.
  expect(rows().slice(0, -1)).toEqual(before.slice(0, -1));
  expect(rows().at(-1)).toBe("call-11-47");
  expect(rows()).toHaveLength(before.length);
  expect(list().textContent).toContain("49 tool calls so far");
  const latest = document.querySelector(".ofs-latest button");
  expect(latest?.textContent).toBe("Latest · 2 new");
  if (latest == null) throw new Error("no way to the newest rows");
  fireEvent.click(latest);
  await pass();
  expect(rows().slice(-2)).toEqual(["call-11-48", "ofs-activity-now"]);
  expect(document.querySelector(".ofs-latest")).toBeNull();
  // The row that was open is open still.
  expect(
    row("call-11-44")
      .querySelector(".ofs-activity-words")
      ?.getAttribute("data-line"),
  ).toBe("open");
});

/** The events the third turn ends with, after those of the visit that is under way. */
const ENDS = listed(
  "implement",
  22 * 60,
  [
    [
      "turn.completed",
      0,
      { kind: "stage", attempt: 3, toolCalls: 47, durationMs: 547_000 },
      "e-board-turn3",
    ],
    [
      "workspace.committed",
      1,
      {
        repository: "example-org/storefront",
        commit: "e02c9d7a",
        pathCount: 4,
      },
      "e-board-commit3",
    ],
  ],
  BOARD_RUNNING.length + 1,
);

test("a turn that ends leaves its rows as they are, each once", async () => {
  const ended = later([], [...BOARD_RUNNING, ...ENDS]);
  const { tell } = await open("visit-running");
  await read();
  const before = rows();
  await tell(ended);
  // A person reads: the same rows, the turn's words those of one that has ended.
  const held = rows();
  expect(held.slice(0, -1)).toEqual(before.slice(0, -1));
  expect(held.at(-1)).toBe("call-11-47");
  expect(new Set(held.filter((id) => id !== "ofs-middle")).size).toBe(
    held.length - 1,
  );
  expect(row("turn-11").textContent).not.toContain("so far");
  expect(row("turn-11").textContent).toContain("47 tool calls");
  expect(list().querySelector(".ofs-activity-now")).toBeNull();
  expect(head()).not.toContain("Live");
  fireEvent.click(
    within(screen.getByRole("main")).getByRole("button", {
      name: /^Latest · /,
    }),
  );
  await pass();
  await pass();
  // The newest answer: the calls are behind the middle now, and no row is there twice.
  const now = rows();
  expect(now.slice(-2)).toEqual(["turn-11", "event-e-board-commit3"]);
  expect(new Set(now).size).toBe(now.length);
  cleanup();
  // The same where nobody reads.
  const again = await open("visit-running");
  await again.tell(ended);
  expect(rows()).toEqual(now);
});
