// @module-tag ordinary
/** The tab Drafts, a draft and the window of a task, over the made-up server. */
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  button,
  FACTORY,
  main,
  open,
  pass,
  stateOf,
} from "./plans.testing.tsx";
import {
  Queue,
  type QueueData,
  queuedDocumentPath,
  queuePath,
} from "./queue-reads.ts";
import { LONG_REQUEST } from "./seed-drafts.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const draft = (id = "draft") => open("tasks", stateOf(id));
/** The draft on a server whose queue an agent changes meanwhile. */
async function changing(awaited: readonly string[] = []) {
  const answers = new Map(stateOf("draft").answers);
  const opened = await open("tasks", { ...stateOf("draft"), answers, awaited });
  const path = queuePath(FACTORY);
  return {
    ...opened,
    change: (to: (queue: QueueData) => Partial<QueueData>) => {
      const queue = Queue.parse(answers.get(path));
      answers.set(path, { ...queue, ...to(queue) });
    },
  };
}
const tab = () => screen.getByRole("link", { name: /^Drafts/ });
const press = async (name: RegExp) => {
  fireEvent.click(button(name));
  await pass();
};
const dialog = () => within(screen.getByRole("dialog"));
const field = () => screen.getByRole("textbox", { name: "Draft name" });
/** The lines of the window that say what a text was, or is now. */
const changed = (how: string) =>
  [
    ...screen.getByRole("dialog").querySelectorAll(`[data-changed="${how}"]`),
  ].map(({ textContent }) => textContent);
const rowOf = (title: string) => {
  const row = within(main())
    .getByRole("button", { name: new RegExp(`^${title}`) })
    .closest("li");
  if (row === null) throw new Error(`no row ${title}`);
  return row;
};

/** The clipboard of a browser that takes what is copied, or refuses it. */
function clipboard(takes: boolean) {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => {
    if (!takes) throw new Error("refused");
  });
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  return () => writeText.mock.calls.map(([text]) => text);
}

const PROMPT =
  "Plan work for the factory \"storefront\" as a draft. Ask me what I want to build, then write the tasks into a new draft with `ofs queue draft`. Each task needs a request and acceptance criteria. Don't commit it; I'll do that in the app. What I want to build:";

test("AC1, AC2: the tab counts the drafts and has a dot, and each draft says its size, its changes and when it was edited", async () => {
  await draft("drafts");
  expect(tab().textContent).toBe("Drafts 2, changes not seen");
  const rows = within(screen.getByRole("list", { name: "Drafts" }))
    .getAllByRole("link")
    .map((row) => [...row.children].map(({ textContent }) => textContent));
  expect(rows).toEqual([
    [
      "Share notes",
      "6 tasks · 2 features · 1 needs details",
      "Agent editing",
      "3 changes",
    ],
    [
      "Notes without a connection",
      "2 tasks · 1 feature",
      "Edited yesterday",
      "",
    ],
  ]);
  // Nothing in a draft is offered to start, and no task is typed here.
  expect(main().textContent).not.toMatch(/\bStart\b/);
  expect(within(main()).queryAllByRole("textbox")).toEqual([]);
});

test("AC2: a draft counts and marks what is new, changed and removed until it is marked as seen", async () => {
  const { sent } = await draft();
  const changes = within(screen.getByRole("region", { name: "Changes" }));
  expect(changes.getByText("3 changes since you last looked")).toBeDefined();
  for (const words of ["1 new", "1 changed", "1 removed"])
    expect(changes.getByText(words)).toBeDefined();
  expect(rowOf("Count who opened a link").textContent).toContain("New");
  expect(rowOf("Stop sharing a note").textContent).toContain("Changed");
  expect(rowOf("Ask for a password").textContent).toContain("Removed");
  // Opening it, and a task of it, marks nothing as seen.
  await press(/^Stop sharing a note/);
  expect(sent).toEqual([]);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await pass();
  await press(/^Mark as seen$/);
  expect(sent).toEqual([
    [
      "/api/act/queue/seen",
      { factory: FACTORY, from: 41, act: undefined, draft: "d-share" },
    ],
  ]);
});

test("AC5: New draft copies its prompt and says so for a while", async () => {
  const copied = clipboard(true);
  await draft("drafts-none");
  await press(/^New draft$/);
  expect(copied()).toEqual([PROMPT]);
  expect(screen.getByRole("dialog").textContent).toBe(
    "Prompt copiedPaste it to your agent, then add what you want to build",
  );
  await pass(7000);
  // Its way out is over a moment later.
  await pass();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("AC5: where the browser refuses to copy, the prompt is there to copy by hand", async () => {
  clipboard(false);
  await draft("drafts-none");
  await press(/^New draft$/);
  const prompt = dialog().getByRole<HTMLTextAreaElement>("textbox");
  expect(prompt.value).toBe(PROMPT);
  expect(prompt.readOnly).toBe(true);
  await pass(60_000);
  expect(screen.queryByRole("dialog")).not.toBeNull();
});

test("the other prompts name the draft or the task, and end where the person goes on", async () => {
  const copied = clipboard(true);
  await draft();
  await press(/^Draft menu$/);
  fireEvent.click(
    screen.getByRole("menuitem", { name: "Continue with agent" }),
  );
  await pass();
  await press(/^Share a note by a link/);
  await press(/^Ask agent to change$/);
  await press(/^Close$/);
  await press(/^Leave a shared note/);
  await press(/^Ask agent to write them$/);
  const [go = "", change = "", write = ""] = copied();
  expect(go).toMatch(
    /^Continue the draft "Share notes" of the factory "storefront"\..*What I want to change:$/,
  );
  expect(change).toMatch(
    /^Change the task X-link, "Share a note by a link", in the draft "Share notes".*What I want to change:$/,
  );
  expect(write).toMatch(
    /^Write the request .* X-leave, .*What I want to add:$/,
  );
});

test("AC3: a long request and all its criteria are in the window, and its document opens there with a way back", async () => {
  expect(LONG_REQUEST.length).toBeGreaterThan(8000);
  await draft("draft-long-names");
  const [first] = document.querySelectorAll('[data-opens="X-long"]');
  fireEvent.click(first ?? document.body);
  await pass();
  const text = screen.getByRole("dialog").textContent ?? "";
  expect(text).toContain("Part 12");
  expect(text).toContain("Given part 11");
  cleanup();

  await draft();
  await press(/^Share a note by a link/);
  await press(/^words\.md$/);
  expect(dialog().getByRole("heading", { level: 2 }).textContent).toBe(
    "words.md",
  );
  expect(
    dialog().getByText("What the page says of a shared note."),
  ).toBeDefined();
  await press(/^Share a note by a link$/);
  expect(dialog().getByRole("heading", { level: 2 }).textContent).toBe(
    "Share a note by a link",
  );
  await act(() => vi.advanceTimersToNextFrame());
  expect(document.activeElement?.textContent).toBe("words.md");
});

test("AC7: the window shows the old text beside the new, and brings back a text and a task", async () => {
  const { sent } = await draft();
  await press(/^Stop sharing a note/);
  expect(changed("before")).toEqual([
    "Before: A link ends by itself after 30 days.",
    "Before: Given a link that is 30 days old, when it is opened, then it leads nowhere.",
  ]);
  expect(changed("now")).toHaveLength(2);
  await press(/^Restore old text$/);
  await press(/^Next task$/);
  await press(/^Next task$/);
  await press(/^Restore task$/);
  expect(sent).toMatchObject([
    ["/api/act/queue/restore", { key: "X-stop", from: 41 }],
    ["/api/act/queue/restore", { key: "X-password", from: 41 }],
  ]);
});

test("AC7: a task an agent is writing has nothing to press, another is removed with Undo", async () => {
  const { sent } = await draft();
  await press(/^List who can read a note/);
  expect(dialog().getByText("The agent is writing the details")).toBeDefined();
  expect(dialog().queryByRole("button", { name: "Remove" })).toBeNull();
  await press(/^Next task$/);
  await press(/^Remove$/);
  expect(
    screen.queryByRole("dialog", { name: "Leave a shared note" }),
  ).toBeNull();
  await press(/^Undo$/);
  expect(sent).toMatchObject([
    ["/api/act/queue/drop", { key: "X-leave" }],
    ["/api/act/queue/undo", { change: 42 }],
  ]);
});

test("AC8: a task is moved from the keyboard, and its menu has only the steps the runtime gives", async () => {
  const { sent } = await draft();
  const grip = button(/^Move Share a note by a link$/);
  fireEvent.keyDown(grip, { key: "ArrowDown", altKey: true });
  await pass();
  expect(document.activeElement).toBe(grip);
  await press(/^Move Share a note by a link$/);
  const steps = screen.getAllByRole("menuitem");
  expect(steps.map(({ textContent }) => textContent)).toEqual([
    "Move to top+1",
    "Move down",
    "Move to end",
  ]);
  fireEvent.click(screen.getByRole("menuitem", { name: /^Move to end/ }));
  await pass();
  expect(sent).toMatchObject([
    ["/api/act/queue/move", { keys: ["X-link"], to: "down" }],
    ["/api/act/queue/move", { keys: ["X-link"], to: "end" }],
  ]);
});

test("a draft is renamed in its place, and Escape leaves it as it is", async () => {
  const { sent } = await draft();
  const rename = async () => {
    await press(/^Draft menu$/);
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    await pass();
  };
  await rename();
  fireEvent.change(field(), { target: { value: "Shared" } });
  fireEvent.keyDown(field(), { key: "Escape" });
  await pass();
  expect(sent).toEqual([]);
  await rename();
  fireEvent.change(field(), { target: { value: "Shared" } });
  fireEvent.keyDown(field(), { key: "Enter" });
  await pass();
  expect(sent).toMatchObject([
    ["/api/act/queue/rename-draft", { draft: "d-share", name: "Shared" }],
  ]);
});

test("AC6: the commit shows where the tasks would sit, says what is open, and commits on that order", async () => {
  const { sent, services } = await draft();
  await press(/^Commit$/);
  const seats = () =>
    dialog()
      .getAllByRole("listitem")
      .map(({ textContent }) => textContent);
  expect(dialog().getByRole("heading").textContent).toBe("Commit 6 tasks");
  expect(seats()).toEqual(["2 more", "Colour a tag", "Share notes 6"]);
  for (const words of [
    "Agent editing. Commits what is written so far",
    "3 changes not seen yet",
    "2 need details before they can start",
  ])
    expect(dialog().getByText(words)).toBeDefined();
  fireEvent.click(dialog().getByRole("radio", { name: "Front" }));
  await pass();
  expect(seats()).toEqual([
    "Share notes 6",
    "Keep results while typing",
    "2 more",
  ]);
  fireEvent.click(dialog().getByRole("button", { name: "Commit" }));
  await pass();
  expect(sent).toMatchObject([
    [
      "/api/act/queue/commit",
      { draft: "d-share", lane: "Main", front: true, from: 41 },
    ],
  ]);
  expect(services.addresses.current()).toMatch(
    /tab=plans&new=X-link&new=X-stop&/,
  );
});

test("AC6: a queue without lanes asks for the place alone", async () => {
  await draft("draft-pool");
  await press(/^Commit$/);
  expect(dialog().queryByRole("group", { name: "Lane" })).toBeNull();
  expect(dialog().getAllByRole("radio")).toHaveLength(2);
});

test("who may not change the queue reads a draft, and is told why there is no commit", async () => {
  const { sent } = await draft("draft-read-only");
  expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
  expect(screen.queryByRole("button", { name: "Mark as seen" })).toBeNull();
  await press(/^Commit$/);
  expect(screen.queryByRole("dialog")).toBeNull();
  await press(/^Stop sharing a note/);
  expect(
    dialog().queryByRole("button", { name: /^Re(store|move)/ }),
  ).toBeNull();
  expect(
    dialog().getByRole("button", { name: "Ask agent to change" }),
  ).toBeDefined();
  expect(sent).toEqual([]);
});

test("a queued task opens in the same window from the tab Plans, with its ticket", async () => {
  await open("tasks", stateOf("plans-new"));
  const [keep] = screen.getAllByRole("button", {
    name: "Keep results while typing",
  });
  if (keep === undefined) throw new Error("no task");
  fireEvent.click(keep);
  await pass();
  const aside = dialog().getByRole("complementary");
  expect(aside.textContent).toContain("TicketX-keep");
  expect(dialog().queryByRole("button", { name: "Remove" })).toBeNull();
});

test("AC6: Undo still works from another page, long after the queue was read", async () => {
  const { sent, change } = await changing();
  await press(/^Leave a shared note/);
  await press(/^Remove$/);
  fireEvent.click(screen.getByRole("link", { name: "Dashboard" }));
  await pass();
  change(() => ({ version: 57 }));
  await press(/^Undo$/);
  expect(sent).toMatchObject([
    ["/api/act/queue/drop", { key: "X-leave", from: 41 }],
    ["/api/act/queue/undo", { change: 42, from: 57 }],
  ]);
});

test("AC4: a document that is open stays while its new version is read", async () => {
  const sha256 = "9".repeat(64);
  const next = {
    name: "words.md",
    title: "words",
    kind: "markdown" as const,
    size: 2400,
    sha256,
  };
  const { change, tell } = await changing([
    queuedDocumentPath(FACTORY, "X-link", next).replace(/\?.*/, ""),
  ]);
  await press(/^Share a note by a link/);
  await press(/^words\.md$/);
  change(({ tasks }) => ({
    version: 57,
    tasks: tasks.map((task) => ({
      ...task,
      documents: task.documents.map((one) =>
        one.name === next.name ? next : one,
      ),
    })),
  }));
  await tell("plans", { factoryId: FACTORY });
  expect(
    dialog().getByText("What the page says of a shared note."),
  ).toBeDefined();
  expect(dialog().queryByText("Loading")).toBeNull();
});

const page = (name: string) => ({
  name: "page.html",
  title: "page",
  kind: "html" as const,
  size: 90,
  sha256: name.repeat(64),
});

test("an HTML document that is open stays as it is read until its new version is asked for", async () => {
  const { change, tell } = await changing();
  const attach = async (name: string, version: number) => {
    change(({ tasks }) => ({
      version,
      tasks: tasks.map((task) =>
        task.key === "X-link" ? { ...task, documents: [page(name)] } : task,
      ),
    }));
    await tell("plans", { factoryId: FACTORY });
  };
  await attach("1", 56);
  await press(/^Share a note by a link/);
  await press(/^page\.html$/);
  const frame = () => dialog().getByTitle("page.html").getAttribute("src");
  expect(frame()).toContain("of=1111");
  await attach("2", 57);
  expect(frame()).toContain("of=1111");
  await press(/^Show new version$/);
  expect(frame()).toContain("of=2222");
  expect(dialog().queryByRole("button", { name: /new version/ })).toBeNull();
});

test("a name an agent gave meanwhile is not written over by a field nobody typed in", async () => {
  const { sent, change, tell } = await changing();
  await press(/^Draft menu$/);
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  await pass();
  change(({ drafts }) => ({
    version: 57,
    drafts: drafts.map((one) => ({ ...one, name: "Share more" })),
  }));
  await tell("plans", { factoryId: FACTORY });
  fireEvent.blur(field());
  await pass();
  expect(sent).toEqual([]);
  expect(screen.getByRole("heading", { name: "Share more" })).toBeDefined();
});

test("a queue with a task that failed is read, and its window says so and offers no change", async () => {
  const { change, tell } = await changing();
  change(({ tasks }) => ({
    tasks: tasks.map((task) =>
      task.key === "X-headings"
        ? {
            ...task,
            state: "failed" as const,
            request: "",
            criteria: [],
            needsDetails: true,
          }
        : task,
    ),
  }));
  await tell("plans", { factoryId: FACTORY });
  const [headings] = within(rowOf("Count who opened a link")).getAllByRole(
    "button",
    { name: /Show headings/ },
  );
  if (headings === undefined) throw new Error("no task it waits for");
  expect(
    within(headings).getByRole("img", { name: "Needs you" }),
  ).toBeDefined();
  fireEvent.click(headings);
  await pass();
  expect(dialog().getByText("Failed")).toBeDefined();
  expect(
    dialog().queryByRole("button", { name: /^(Ask|Re(store|move))/ }),
  ).toBeNull();
});

test("AC6: what is done after a commit leaves the commit's Undo where it is", async () => {
  await draft();
  await press(/^Commit$/);
  fireEvent.click(dialog().getByRole("button", { name: "Commit" }));
  await pass();
  fireEvent.click(tab());
  await pass();
  fireEvent.click(screen.getByRole("link", { name: /^Share notes/ }));
  await pass();
  await press(/^Leave a shared note/);
  await press(/^Remove$/);
  expect(screen.getByText("Committed 6 tasks")).toBeDefined();
  expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(2);
});
