/**
 * What a person wrote for a command or a message and did not send, on the page of a task over the
 * made-up server: there after a reload, for that task alone, and gone once it was sent. The words
 * that go with an answer: `answer.test.tsx`; the message's own way: `reply.test.tsx`.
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

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/**
 * The page of a state, on a server that has a second task `t-other1`, like `t-run1` in all but its
 * id. What is sent waits for `until`.
 */
async function open(state: string, until: Promise<void> = Promise.resolve()) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const ask = async (path: string) => {
    if (!path.includes("t-other1")) return server.services.ask(path);
    const answer = await server.services.ask(
      path.replaceAll("t-other1", "t-run1"),
    );
    const text = (await answer.text()).replaceAll("t-run1", "t-other1");
    return new Response(text, { status: answer.status });
  };
  const send: typeof server.services.send = async (...sent) => {
    await until;
    return server.services.send(...sent);
  };
  render(<Shell services={{ ...server.services, ask, send }} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server.services.addresses;
}

const named = (name: string | RegExp) => screen.getByRole("button", { name });
const inDialog = (name: RegExp) =>
  within(screen.getByRole("dialog")).getByRole("button", { name });
const writeIn = (name: RegExp, value: string) =>
  fireEvent.change(
    within(screen.getByRole("dialog")).getByRole("textbox", { name }),
    { target: { value } },
  );
const form = () =>
  within(screen.getByRole("region", { name: "Mark resolved" }));
const note = () =>
  form().getByRole<HTMLTextAreaElement>("textbox", { name: /^Note/ });
const message = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Message to/ });

test("the words of a command half written are there after a reload, and gone once the server took it", async () => {
  for (const [state, button, field, name] of [
    ["running-delegate-given", "Cancel task", /^Reason/, "t-run1:cancel"],
    ["failed-delegate-given", /^Retry from/, /^Note/, "t-fail1:retry"],
  ] as const) {
    const asked = async () => {
      await open(state);
      fireEvent.click(named(button));
      await pass();
      return within(screen.getByRole("dialog")).getByRole<HTMLTextAreaElement>(
        "textbox",
        { name: field },
      ).value;
    };
    expect(await asked()).toBe("");
    writeIn(field, "it repeats t-run2");
    cleanup();
    expect(await asked()).toBe("it repeats t-run2");
    expect(Object.keys(localStorage)).toEqual([
      `ofs-app-draft:task:storefront-00000001:${name}`,
    ]);
    fireEvent.click(inDialog(new RegExp(button)));
    await pass();
    cleanup();
    expect(localStorage).toHaveLength(0);
  }
});

test("the note of a task marked resolved is there after a reload, and gone once the server took it", async () => {
  const resolving = async () => {
    await open("failed-resolve");
    fireEvent.click(named("Mark resolved"));
    await pass();
  };
  await resolving();
  fireEvent.change(note(), { target: { value: "fixed by hand" } });
  cleanup();
  await resolving();
  expect(note().value).toBe("fixed by hand");
  fireEvent.click(form().getByRole("button", { name: /^Mark resolved/ }));
  await pass();
  fireEvent.click(inDialog(/^Mark resolved/));
  await pass();
  cleanup();
  expect(localStorage).toHaveLength(0);
});

test("a message half written on one task is not in the box of another, and is there on the way back", async () => {
  const addresses = await open("running-person");
  const first = addresses.current();
  const go = async (id: string) => {
    act(() => addresses.go(first.replace("t-run1", id)));
    await pass();
  };
  // Both have been read: from here one is drawn in the place of the other, with no loading between.
  await go("t-other1");
  await go("t-run1");
  fireEvent.change(message(), { target: { value: "of the first task" } });
  await go("t-other1");
  expect(message().value).toBe("");
  await go("t-run1");
  expect(message().value).toBe("of the first task");
});

test("a cancel the server takes while another task is shown clears its own reason, not the other's", async () => {
  const waiting: (() => void)[] = [];
  const answered = new Promise<void>((go) => void waiting.push(go));
  const addresses = await open("running-delegate-given", answered);
  const first = addresses.current();
  const go = async (id: string) => {
    act(() => addresses.go(first.replace("t-run1", id)));
    await pass();
  };
  const reason = async (text: string) => {
    fireEvent.click(named("Cancel task"));
    await pass();
    writeIn(/^Reason/, text);
    await pass();
  };
  await go("t-other1");
  await reason("of the other");
  fireEvent.click(inDialog(/^Not now/));
  await go("t-run1");
  await reason("it repeats t-run2");
  fireEvent.click(inDialog(/^Cancel task/));
  await go("t-other1");
  expect(localStorage).toHaveLength(2);
  for (const answer of waiting) answer();
  await pass();
  expect(Object.keys(localStorage)).toEqual([
    "ofs-app-draft:task:storefront-00000001:t-other1:cancel",
  ]);
});
