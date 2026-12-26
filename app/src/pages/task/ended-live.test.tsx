// @module-tag ordinary
/**
 * The page of a task that ends, is refused or gets other factory files while somebody has it open:
 * the box says the server's own reason, asks again, and what was opened or written stays.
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
import { FAILED, HELD, taskPath } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

interface Other {
  /** An answer in place of the made-up server's; `waits` never comes. */
  readonly ask?: (path: string) => object | "waits" | undefined;
  /** What an act is refused with, as a 409. */
  readonly refusal?: { readonly error: string; readonly command: string };
}

async function open(state: string, { ask, refusal }: Other = {}) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  render(
    <Shell
      services={{
        ...services,
        ask: async (path) => {
          const said = ask?.(path);
          if (said === "waits") return new Promise(() => {});
          return said === undefined
            ? services.ask(path)
            : new Response(JSON.stringify(said));
        },
        ...(refusal !== undefined && {
          send: async () =>
            new Response(JSON.stringify(refusal), { status: 409 }),
        }),
      }}
    />,
  );
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const box = () => screen.getByRole("region", { name: /^Reply to/ });
const words = () =>
  within(box()).getByRole<HTMLTextAreaElement>("textbox", {
    name: /^Message to/,
  });
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass();
};
const write = (text: string) =>
  fireEvent.change(words(), { target: { value: text } });

/** The task of a state as it is after something happened, read again when the stream returns. */
async function readAgain(server: Awaited<ReturnType<typeof open>>) {
  act(() => server.breakStream());
  await pass();
  act(() => server.returnStream());
  await pass(5000);
}

test.each([
  [
    "the forge did not say",
    'task t-done1 was not opened: the forge did not say whether https://example.com/pull/128 is merged (gh is not installed). Try again when it answers; if a person merged it, record that first: ofs note t-done1 "<text>" --kind merge',
    'The task was not opened: the forge did not say whether https://example.com/pull/128 is merged (gh is not installed). Try again when it answers; if a person merged it, record that first: ofs note <task> "<text>" --kind merge',
  ],
  [
    "another fix runs",
    "task t-done1 fixes the complaints c-1, and another fix of them is running (t-other2); open it again when that one has ended",
    "The task fixes the complaints c-1, and another fix of them is running; open it again when that one has ended",
  ],
])(
  "AC3: a refused opening keeps the words and says why, without the id of a task: %s",
  async (_what, error, said) => {
    const command = "ofs reopen t-done1 --from implement --note='Mend it'";
    await open("complete-person", { refusal: { error, command } });
    write("Mend it");
    await press("Send the message");
    expect(screen.getByRole("alert").textContent).toBe(
      `The message was not sent${said}`,
    );
    expect(words().value).toBe("Mend it");
    expect(box().textContent).not.toMatch(/t-done1|t-other2/);
    await press("Open again from a terminal");
    expect(screen.getByRole("dialog").textContent).toContain(command);
  },
);

test("AC3: a refused retry of a cancelled task says why, with its command", async () => {
  const command = "ofs retry t-stop1";
  await open("cancelled-person", {
    refusal: { error: "task t-stop1 is held by a runner", command },
  });
  fireEvent.click(
    within(box()).getByRole("button", { name: "Retry from Implement" }),
  );
  await pass();
  expect(within(box()).getByRole("alert").textContent).toBe(
    "The task was not retriedThe task is held by a runner",
  );
  await press("Retry from a terminal");
  expect(screen.getByRole("dialog").textContent).toContain(command);
});

test("AC3: a task that cannot be opened for a moment is asked for again, and its box then opens it", async () => {
  let isBusy = true;
  await open("complete-person", {
    ask: (path) =>
      isBusy && path.endsWith("/reopen")
        ? {
            refused:
              "task t-done1 is completed and something still works on it",
            forNow: true,
          }
        : undefined,
  });
  expect(box().textContent).toContain("Cannot be opened again");
  isBusy = false;
  await pass(6000);
  expect(box().textContent).toContain("Runs again: Implement");
  expect(words().readOnly).toBe(false);
});

test("a refusal that lasts is asked for once", async () => {
  const asked = vi.fn();
  await open("complete-person", {
    ask: (path) => {
      if (!path.endsWith("/reopen")) return undefined;
      asked();
      return { refused: "the blueprint of task t-done1 has no such stage" };
    },
  });
  await pass(30_000);
  expect(asked).toHaveBeenCalledTimes(1);
  expect(box().textContent).toContain("Cannot be opened again");
});

test("the server is not asked what an opening would run while the task goes on", async () => {
  const asked: string[] = [];
  await open("running", {
    ask: (path) => {
      asked.push(path);
      return undefined;
    },
  });
  expect(asked.filter((path) => path.includes("/reopen"))).toEqual([]);
});

test("AC3: words begun while the task went on open it only after a question", async () => {
  const server = await open("message-refused");
  write("Log how long the build took.");
  await press("Send the message");
  // The task had ended: the words are still there, and the box is of an ended task.
  expect(box().textContent).toContain("Runs again");
  const before = server.sent.length;
  fireEvent.keyDown(words(), { key: "Enter" });
  await pass();
  expect(server.sent).toHaveLength(before);
  const asked = screen.getByRole("dialog", { name: /Open it again\?/ });
  expect(asked.textContent).toContain("Runs again: Implement");
  fireEvent.click(within(asked).getByRole("button", { name: "Open again" }));
  await pass();
  expect(server.sent.slice(before)).toEqual([
    [
      "/api/act/task/reopen",
      {
        task: "t-run1",
        reason: "Log how long the build took.",
        from: "implement",
      },
    ],
  ]);
});

test("words begun while the task went on are there after a reload, and still ask before they open it", async () => {
  const name = `ofs-app-draft:task:${FAILED.factory.id}:t-done1:say:implement-worker`;
  localStorage.setItem(name, `${Date.now()} Log the time.`);
  const server = await open("complete-person");
  expect(words().value).toBe("Log the time.");
  fireEvent.keyDown(words(), { key: "Enter" });
  await pass();
  expect(server.sent).toEqual([]);
  const asked = screen.getByRole("dialog", { name: /Open it again\?/ });
  fireEvent.click(within(asked).getByRole("button", { name: "Open again" }));
  await pass();
  expect(server.sent).toHaveLength(1);
  expect(words().value).toBe("");
  expect(localStorage.length).toBe(0);
});

const change = (after: string) => ({
  files: [{ path: "b.md", kind: "changed", before: "one\n", after }],
});

test("a file that a person opened stays open when the factory's files change again", async () => {
  let hasChanged = false;
  const server = await open("held-person", {
    ask: (path) => {
      if (path.endsWith("/factory-change"))
        return change(hasChanged ? "three\n" : "two\n");
      return hasChanged && path === taskPath(HELD.id)
        ? { now: HELD.createdAt, task: { ...HELD, factoryNow: "ffff00" } }
        : undefined;
    },
  });
  await press("Show the lines of b.md");
  hasChanged = true;
  await readAgain(server);
  const card = screen.getByRole("group", { name: /^The factory changed/ });
  expect(card.textContent).toContain("ffff00");
  expect(card.textContent).toContain("three");
});

test("AC5: files that change again while the page is open leave what a person opened as it is", async () => {
  let hasChanged = false;
  const server = await open("held-person", {
    ask: (path) => {
      if (!hasChanged) return undefined;
      if (path.endsWith("/factory-change")) return "waits";
      return path === taskPath(HELD.id)
        ? { now: HELD.createdAt, task: { ...HELD, factoryNow: "ffff00" } }
        : undefined;
    },
  });
  write("Half a sentence");
  const field = words();
  hasChanged = true;
  await readAgain(server);
  expect(screen.getByRole("main").textContent).toContain("ffff00");
  // The same field, and not one of a page that was drawn anew.
  expect(words()).toBe(field);
  expect(words().value).toBe("Half a sentence");
});

const newest = () =>
  screen.getByRole("button", { name: "Output of attempt 3" });

test("AC4: a task that fails while its page is open has the newest attempt's output open", async () => {
  let hasFailed = false;
  const { finishedAt: _ended, failureReason: _why, ...going } = FAILED;
  const server = await open("failed", {
    ask: (path) =>
      path === taskPath(FAILED.id) && !hasFailed
        ? {
            now: FAILED.createdAt,
            task: { ...going, status: "running" },
          }
        : undefined,
  });
  expect(newest().getAttribute("aria-expanded")).toBe("false");
  hasFailed = true;
  await readAgain(server);
  expect(newest().getAttribute("aria-expanded")).toBe("true");
});

test("AC5: a file that is new or gone is marked so, and one that differs in a line break alone says that", async () => {
  await open("held-person", {
    ask: (path) =>
      path.endsWith("/factory-change")
        ? {
            files: [
              { path: "a.sh", kind: "added" },
              { path: "b.md", kind: "changed", before: "x", after: "x\n" },
              { path: "c.sh", kind: "removed" },
            ],
          }
        : undefined,
  });
  const card = screen.getByRole("group", { name: /^The factory changed/ });
  expect(within(card).getByTitle("added")).toBeDefined();
  expect(within(card).getByTitle("removed")).toBeDefined();
  await press("Show the lines of b.md");
  expect(card.textContent).toContain("Only a line break differs");
});
