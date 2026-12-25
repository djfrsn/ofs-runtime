/**
 * A person's commands given from the page of a task, over the made-up server: what is sent, what
 * is asked first, what the page shows after the server took the command and after it refused it,
 * and what a session that may not give it is shown. The real server: `test/browser/next/act.test.ts`.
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
import { TASK_RIGHTS_PATH } from "../../../../src/app/act.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const named = (name: string | RegExp) => screen.getByRole("button", { name });
const CONTINUE = "Continue on the new definition";
const form = () =>
  within(screen.getByRole("region", { name: "Mark resolved" }));

test("a person continues a held task with one click, and the hold is gone by what the server says next", async () => {
  const server = await open("held-person");
  expect(main().textContent).not.toContain("ofs accept");
  fireEvent.click(named(CONTINUE));
  await pass();
  expect(server.sent).toEqual([["/api/act/task/accept", { task: "t-held1" }]]);
  expect(screen.queryByRole("button", { name: CONTINUE })).toBeNull();
  expect(document.body.textContent).not.toContain("No runner is alive");
});

test("until the server has said what the session may do, each command's button is off and opens nothing", async () => {
  const server = seededServer("task/held-person");
  if (server === undefined) throw new Error("no state held-person");
  const held: (() => void)[] = [];
  const said = new Promise<void>((resolve) => held.push(resolve));
  const ask = async (path: string) => {
    if (path.startsWith(TASK_RIGHTS_PATH)) await said;
    return server.services.ask(path);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./task.tsx"));
  await pass();
  for (const name of [CONTINUE, "Cancel task"]) {
    expect(named(name).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(named(name));
  }
  await pass();
  expect(server.sent).toEqual([]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.body.textContent).not.toContain("ofs accept");
  for (const say of held) say();
  await pass();
  expect(named(CONTINUE).getAttribute("aria-disabled")).toBeNull();
  fireEvent.click(named(CONTINUE));
  await pass();
  expect(server.sent).toEqual([["/api/act/task/accept", { task: "t-held1" }]]);
});

test("a server that does not say what the session may do leaves each command to copy", async () => {
  const server = seededServer("task/held-person");
  if (server === undefined) throw new Error("no state held-person");
  const ask = async (path: string) =>
    path.startsWith(TASK_RIGHTS_PATH)
      ? new Response("{}", { status: 500 })
      : server.services.ask(path);
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./task.tsx"));
  // The read is tried once more before the page gives it up.
  await pass(5000);
  expect(named(CONTINUE).getAttribute("aria-disabled")).toBeNull();
  fireEvent.click(named(CONTINUE));
  await pass();
  expect(server.sent).toEqual([]);
  const shown = screen.getByRole("dialog").textContent;
  expect(shown).toContain("ofs accept t-held1");
  expect(shown).toContain("The server did not say what this page may do here.");
});

test("a task that goes on with no runner alive says so, with the command that starts one", async () => {
  await open("held-no-runner");
  fireEvent.click(named(CONTINUE));
  await pass();
  expect(document.body.textContent).toContain("No runner is alive");
  expect(document.body.textContent).toContain("ofs start");
});

test("cancelling asks once: not now sends nothing, and the task is cancelled only after the second click", async () => {
  const server = await open("held-cancel");
  fireEvent.click(named("Cancel task"));
  await pass();
  const asked = screen.getByRole("dialog", { name: "Cancel this task?" });
  expect(server.sent).toEqual([]);
  fireEvent.click(within(asked).getByRole("button", { name: "Not now" }));
  await pass();
  expect(server.sent).toEqual([]);
  expect(screen.queryByRole("dialog")).toBeNull();

  fireEvent.click(named("Cancel task"));
  await pass();
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Cancel task",
    }),
  );
  await pass();
  expect(server.sent).toEqual([["/api/act/task/cancel", { task: "t-held1" }]]);
  expect(main().textContent).toContain("Cancelled");
  expect(screen.queryByRole("button", { name: CONTINUE })).toBeNull();
});

test("a delegate continues from the page, and has the command and the reason where a person's command would be", async () => {
  const server = await open("held-delegate");
  fireEvent.click(named("Cancel task"));
  await pass();
  expect(
    screen.queryByRole("dialog", { name: "Cancel this task?" }),
  ).toBeNull();
  expect(document.body.textContent).toContain("ofs cancel t-held1");
  expect(document.body.textContent).toContain(
    'no rule of delegate "foreman-bot" gives it cancel in factory storefront',
  );
  expect(server.sent).toEqual([]);
});

/** The dialog's own button, over the one that opened it. */
const inDialog = (name: RegExp) =>
  within(screen.getByRole("dialog")).getByRole("button", { name });
const writeIn = (name: RegExp, value: string) =>
  fireEvent.change(
    within(screen.getByRole("dialog")).getByRole("textbox", { name }),
    { target: { value } },
  );

test("a delegate the config gives cancel is asked for its reason, and nothing is sent without one", async () => {
  const server = await open("running-delegate-given");
  fireEvent.click(named("Cancel task"));
  await pass();
  expect(inDialog(/^Cancel task/).getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(inDialog(/^Cancel task/));
  writeIn(/^Reason \(required\)/, "  \n");
  await pass();
  fireEvent.click(inDialog(/^Cancel task/));
  await pass();
  expect(server.sent).toEqual([]);
  writeIn(/^Reason \(required\)/, " it repeats t-run2 ");
  await pass();
  fireEvent.click(inDialog(/^Cancel task/));
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/task/cancel", { task: "t-run1", reason: "it repeats t-run2" }],
  ]);
  expect(main().textContent).toContain("Cancelled");
});

/** The page of `id`, on a server that has a second task `other`, like it in all but its id. */
async function openTwo(state: string, id: string, other: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const ask = async (path: string) => {
    if (!path.includes(other)) return server.services.ask(path);
    const answer = await server.services.ask(path.replaceAll(other, id));
    const text = (await answer.text()).replaceAll(id, other);
    return new Response(text, { status: answer.status });
  };
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./task.tsx"));
  await pass();
  const { addresses } = server.services;
  const first = addresses.current();
  const go = async (to: string) => {
    act(() => addresses.go(first.replace(id, to)));
    await pass();
  };
  // Both have been read: from here one is drawn in the place of the other, with no loading between.
  await go(other);
  await go(id);
  return { server, go };
}

test.each([
  ["running-delegate-given", "t-run1", /^Cancel task/, /^Reason/],
  ["held-person", "t-held1", /^Cancel task/, /^Reason/],
  ["failed-delegate-given", "t-fail1", /^Retry from/, /^Note/],
])(
  "in %s, words put aside on one task are not there on another",
  async (state, id, button, field) => {
    const { server, go } = await openTwo(state, id, "t-other1");
    const openQuestion = async () => {
      fireEvent.click(named(button));
      await pass();
      return within(screen.getByRole("dialog")).getByRole<HTMLTextAreaElement>(
        "textbox",
        { name: field },
      ).value;
    };
    const putAside = async () => {
      fireEvent.click(inDialog(/^Not now/));
      await pass();
    };
    expect(await openQuestion()).toBe("");
    writeIn(field, "of the first task");
    await putAside();
    expect(await openQuestion()).toBe("of the first task");
    await putAside();
    await go("t-other1");
    expect(await openQuestion()).toBe("");
    expect(server.sent).toEqual([]);
  },
);

test("the words of a command that was refused, or could not be sent, are there to send again", async () => {
  for (const fails of ["refused", "not sent"]) {
    const server = seededServer("task/running-delegate-given");
    if (server === undefined) throw new Error("no such state");
    const send = async () => {
      if (fails === "not sent") throw new Error("the server is off");
      const says = { error: "it says why in a terminal", command: "ofs" };
      return new Response(JSON.stringify(says), { status: 500 });
    };
    render(<Shell services={{ ...server.services, send }} />);
    await act(() => import("./task.tsx"));
    await pass();
    fireEvent.click(named("Cancel task"));
    await pass();
    writeIn(/^Reason/, "it repeats t-run2");
    await pass();
    fireEvent.click(inDialog(/^Cancel task/));
    await pass();
    expect(document.body.textContent).toContain("The task was not cancelled");
    fireEvent.click(named("Cancel task"));
    await pass();
    expect(screen.getByDisplayValue("it repeats t-run2")).toBeTruthy();
    cleanup();
  }
});

test("a person may give a reason for a cancel, and it is sent", async () => {
  const server = await open("running-person");
  fireEvent.click(named("Cancel task"));
  await pass();
  writeIn(/^Reason \(optional\)/, "superseded");
  await pass();
  fireEvent.click(inDialog(/^Cancel task/));
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/task/cancel", { task: "t-run1", reason: "superseded" }],
  ]);
});

test("a delegate the config gives retry and resolve gives both from the page, a retry with a note or without", async () => {
  for (const note of ["", "the network was down"]) {
    const server = await open("failed-delegate-given");
    fireEvent.click(named(/^Retry from/));
    await pass();
    expect(server.sent).toEqual([]);
    writeIn(/^Note \(optional\)/, note);
    await pass();
    fireEvent.click(inDialog(/^Retry from/));
    await pass();
    const body = { task: "t-fail1", ...(note !== "" && { note }) };
    expect(server.sent).toEqual([["/api/act/task/retry", body]]);
    cleanup();
  }
  const server = await open("failed-delegate-given");
  fireEvent.click(named("Mark resolved"));
  await pass();
  expect(main().textContent).not.toContain("Read only");
  fireEvent.change(form().getByRole("textbox", { name: /^Note/ }), {
    target: { value: "merged by hand" },
  });
  await pass();
  fireEvent.click(form().getByRole("button", { name: /^Mark resolved/ }));
  await pass();
  expect(screen.getByRole("dialog").textContent).toContain(
    "under the name of the delegate foreman-bot",
  );
  fireEvent.click(inDialog(/^Mark resolved/));
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/task/resolve", { task: "t-fail1", note: "merged by hand" }],
  ]);
});

test("a command that is being sent turns its button, and no second one is sent", async () => {
  const server = await open("held-sending");
  fireEvent.click(named(CONTINUE));
  await pass();
  const button = named(/Sending/);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(button);
  fireEvent.click(named(/^Cancel task/));
  await pass();
  expect(server.sent).toHaveLength(1);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a command the server refuses is said under the buttons, with the command, and can be given again", async () => {
  const server = await open("held-refused");
  fireEvent.click(named(CONTINUE));
  await pass();
  expect(main().textContent).toContain("Nothing was changed");
  expect(main().textContent).toContain("ofs accept t-held1");
  fireEvent.click(named(CONTINUE));
  await pass();
  expect(server.sent).toHaveLength(2);
});

test("a person retries a failed task from its notice, and the notice is gone once the task runs", async () => {
  const server = await open("failed-person");
  fireEvent.click(named(/^Retry from/));
  await pass();
  expect(server.sent).toEqual([["/api/act/task/retry", { task: "t-fail1" }]]);
  expect(screen.queryByRole("button", { name: /^Retry from/ })).toBeNull();
});

test("a cancelled task is retried from its notice: a person's at once, a delegate's after the question", async () => {
  const retried = ["/api/act/task/retry", { task: "t-stop1" }];
  const person = await open("cancelled-person");
  fireEvent.click(named("Retry from Implement"));
  await pass();
  expect(person.sent).toEqual([retried]);
  expect(screen.queryByRole("button", { name: /^Retry from/ })).toBeNull();
  expect(main().textContent).not.toContain("Cancelled during");
  cleanup();
  const delegate = await open("cancelled-delegate-given");
  fireEvent.click(named("Retry from Implement"));
  await pass();
  expect(delegate.sent).toEqual([]);
  expect(screen.getByRole("dialog").textContent).toContain(
    "It goes on from the step it was cancelled in.",
  );
  fireEvent.click(inDialog(/^Retry from/));
  await pass();
  expect(delegate.sent).toEqual([retried]);
});

test("a session that may not retry a cancelled task has the command to copy, with the reason", async () => {
  const server = await open("cancelled-delegate");
  fireEvent.click(named("Retry from Implement"));
  await pass();
  const shown = screen.getByRole("dialog").textContent;
  expect(shown).toContain('no rule of delegate "foreman-bot" gives it retry');
  expect(shown).toContain("ofs retry t-stop1");
  expect(server.sent).toEqual([]);
});

test("a retry that comes too late is said in a toast, and the page shows the task as it is", async () => {
  await open("failed-too-late");
  fireEvent.click(named(/^Retry from/));
  await pass();
  expect(document.body.textContent).toContain("The task was not retried");
  expect(document.body.textContent).toContain(
    "only a failed or cancelled task can be retried",
  );
  expect(screen.queryByRole("button", { name: /^Retry from/ })).toBeNull();
});

test("marking resolved needs a note and a commit that is one, asks once, and sends both", async () => {
  const server = await open("failed-resolve");
  fireEvent.click(named("Mark resolved"));
  await pass();
  const send = () => form().getByRole("button", { name: /^Mark resolved/ });
  expect(send().getAttribute("aria-disabled")).toBe("true");
  expect(main().textContent).not.toContain("ofs resolve");
  fireEvent.change(form().getByRole("textbox", { name: /^Note/ }), {
    target: { value: " fixed by hand " },
  });
  fireEvent.change(form().getByRole("textbox", { name: /^Commit/ }), {
    target: { value: "main" },
  });
  await pass();
  expect(send().getAttribute("aria-disabled")).toBe("true");
  expect(main().textContent).toContain("A commit id");
  fireEvent.change(form().getByRole("textbox", { name: /^Commit/ }), {
    target: { value: "c41a9b2" },
  });
  await pass();
  fireEvent.click(send());
  await pass();
  expect(server.sent).toEqual([]);
  fireEvent.click(
    within(
      screen.getByRole("dialog", { name: "Mark this task resolved?" }),
    ).getByRole("button", { name: "Mark resolved" }),
  );
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/task/resolve",
      { task: "t-fail1", note: "fixed by hand", commit: "c41a9b2" },
    ],
  ]);
  expect(main().textContent).toContain("Finished by handManual");
  expect(screen.queryByRole("button", { name: "Mark resolved" })).toBeNull();
});

test("a session that may not give a person's commands has each command to copy, with the reason", async () => {
  for (const state of ["failed-delegate", "failed"]) {
    const server = await open(state);
    fireEvent.click(named(/^Retry from/));
    await pass();
    expect(document.body.textContent).toContain("ofs retry t-fail1");
    fireEvent.click(named("Mark resolved"));
    await pass();
    expect(main().textContent).toContain("Read only");
    expect(main().textContent).toContain("ofs resolve t-fail1");
    expect(server.sent).toEqual([]);
    cleanup();
  }
});

test("a task that runs or waits at a gate has a quiet cancel in its head, which asks first", async () => {
  const server = await open("running-person");
  fireEvent.click(named("Cancel task"));
  await pass();
  expect(server.sent).toEqual([]);
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "Cancel this task?" })).getByRole(
      "button",
      { name: "Cancel task" },
    ),
  );
  await pass();
  expect(server.sent).toEqual([["/api/act/task/cancel", { task: "t-run1" }]]);
  expect(main().textContent).toContain("Cancelled");
  // A task that ended has none.
  expect(screen.queryByRole("button", { name: "Cancel task" })).toBeNull();
  cleanup();

  await open("waiting");
  const head = within(screen.getByRole("main").querySelector("header")!);
  expect(head.getByRole("button", { name: "Cancel task" })).toBeTruthy();
  cleanup();

  // A session that may not cancel has the command there, with the reason.
  await open("waiting-read-only");
  fireEvent.click(named("Cancel task"));
  await pass();
  expect(
    screen.queryByRole("dialog", { name: "Cancel this task?" }),
  ).toBeNull();
  expect(document.body.textContent).toContain("ofs cancel t-wait1");
  expect(document.body.textContent).toContain("--read-only");
});

test("a held task has its cancel in its card alone, and an ended one has none", async () => {
  for (const [state, count] of [
    ["held-person", 1],
    ["failed-person", 0],
    ["complete", 0],
  ] as const) {
    await open(state);
    expect(
      screen
        .queryAllByRole("button", { name: "Cancel task" })
        .filter((one) => one.getAttribute("aria-disabled") !== "true"),
    ).toHaveLength(count);
    cleanup();
  }
});

test("a retry the server takes after which the task has failed again leaves the page as it is, and the button can be used again", async () => {
  const server = await open("failed-again");
  fireEvent.click(named(/^Retry from/));
  await pass();
  expect(server.sent).toHaveLength(1);
  // The page read the task again: it is failed, and says so, with nothing left turning.
  expect(main().textContent).toContain("Failed at");
  expect(screen.queryByRole("button", { name: /Sending/ })).toBeNull();
  const again = named(/^Retry from/);
  expect(again.getAttribute("aria-disabled")).toBeNull();
  fireEvent.click(again);
  await pass();
  expect(server.sent).toHaveLength(2);
});
