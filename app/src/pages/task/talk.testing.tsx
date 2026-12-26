/**
 * A conversation over the made-up server, for the tests of its entries: opened, read by the words of
 * its rows, and changed while it is open. It is for tests with fake timers.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import type { ConversationTurnView } from "../../../../src/ui/server/api/conversation-types.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

/** Everything is in sight at once: the page's tests have no layout. */
export class InSight
  implements Pick<IntersectionObserver, "observe" | "disconnect">
{
  private readonly tell: IntersectionObserverCallback;
  constructor(tell: IntersectionObserverCallback) {
    this.tell = tell;
  }
  observe(target: Element) {
    const area = target.getBoundingClientRect();
    const entry: IntersectionObserverEntry = {
      target,
      isIntersecting: true,
      intersectionRatio: 1,
      boundingClientRect: area,
      intersectionRect: area,
      rootBounds: null,
      time: 0,
    };
    this.tell([entry], new IntersectionObserver(this.tell));
  }
  disconnect() {}
}

/** The streams of the page that is open. */
let streams: EventTarget[] = [];

export const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens a made-up state and gives the paths it asked for. `first` stands before its own answers. */
export async function open(
  state: string,
  first: ReadonlyMap<string, () => Response> = new Map(),
) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  const asked: string[] = [];
  streams = [];
  const ask = (path: string) => {
    asked.push(path);
    const mine = first.get(path);
    return mine === undefined ? services.ask(path) : Promise.resolve(mine());
  };
  const openStream = () => {
    const stream = services.openStream();
    streams.push(stream);
    return stream;
  };
  render(<Shell services={{ ...services, ask, openStream }} />);
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  await pass();
  await pass();
  return asked;
}

/**
 * Opens a conversation that `now` gives; `tell` says that it changed, as the server does. It is of a
 * stage that has ended, or with `at work` of one that has not: then content 90 is `The whole of it`.
 * `on the timeline` is the page of the task of that stage, whose conversation is not open. `more` are
 * answers of the server beside that.
 */
export async function openLive(
  now: () => ConversationTurnView,
  stage: "ended" | "at work" | "on the timeline" = "ended",
  more: ReadonlyMap<string, () => Response> = new Map(),
) {
  const works = stage !== "ended";
  const path = (one: string) =>
    works ? one.replace("t-depth3", "t-depth2") : one;
  const state =
    stage === "on the timeline"
      ? "stage-thinks"
      : works
        ? "visit-talk-writes"
        : "visit-talk-kinds";
  await open(
    state,
    new Map([
      ...more,
      [path(PATH), () => replyOf(now())()],
      [path(contentAt(90)), () => new Response("The whole of it")],
    ]),
  );
  const [, factoryId = "", , taskId = ""] =
    seededServer(`task/${state}`)?.services.addresses.current().split(/[/?]/) ??
    [];
  const data = JSON.stringify({ factoryId, taskId, type: "stage.completed" });
  const tell = async (message: "turn" | "append" = "turn") => {
    for (const stream of streams)
      stream.dispatchEvent(new MessageEvent(message, { data }));
    await pass();
    await pass();
  };
  return { tell };
}

export const talk = () =>
  within(screen.getByRole("region", { name: /^Conversation of/ }));

/** The row that says this, with everything that is in it. */
export function row(words: string): HTMLElement {
  const said = talk()
    .getAllByRole("listitem")
    .filter((item) =>
      item.querySelector(".ofs-entry-words")?.textContent.includes(words),
    );
  // A line of several names what is in it: one that says only this comes before it.
  const first =
    said.find(
      (item) => item.querySelector(".ofs-entry-words")?.textContent === words,
    ) ?? said[0];
  if (first === undefined) throw new Error(`no row says ${words}`);
  return first;
}
export const line = (words: string) =>
  row(words).querySelector(".ofs-entry-line")?.textContent;
export const body = (words: string) =>
  [...row(words).children].find((one) => one.className === "ofs-entry-body");
export const opener = (words: string) => row(words).querySelector("button");

export async function press(words: string): Promise<Element> {
  const button = opener(words);
  if (button === null) throw new Error(`${words} does not open`);
  fireEvent.click(button);
  await pass();
  await pass();
  const shown = body(words);
  if (shown === undefined) throw new Error(`${words} did not open`);
  return shown;
}

/** Opens the lines that the calls between two thoughts are. */
export async function unfold(): Promise<void> {
  for (const icon of document.querySelectorAll('[data-icon="stack"]')) {
    const button = icon.closest("button");
    if (button !== null) fireEvent.click(button);
  }
  await pass();
  await pass();
}

export async function json(words: string): Promise<string> {
  const [button] = within(row(words)).getAllByRole("button", {
    name: /^View JSON/,
  });
  if (button === undefined) throw new Error("no JSON is offered");
  fireEvent.click(button);
  await pass();
  await pass();
  return body(words)?.textContent ?? "";
}

export const PATH = "/api/task/t-depth3/visit/4/conversation";
type Entries = ConversationTurnView["entries"];

/** The answer of the server with one turn, which has ended unless it says otherwise. */
export const turnOf = (
  entries: Entries,
  running = false,
): ConversationTurnView => ({
  turn: {
    seq: 5,
    n: 1,
    events: running ? ["e-one"] : ["e-one", "e-two"],
    kind: "stage",
    attempt: 1,
    startedAt: "2026-01-15T10:00:00.000Z",
    ...(!running && { endedAt: "2026-01-15T10:05:00.000Z" }),
    running,
    calls: entries.length,
  },
  ...(!running && { event: "e-two" }),
  entries,
});

export const replyOf = (turn: ConversationTurnView) => () =>
  new Response(JSON.stringify({ turns: [turn] }));

export const contentAt = (id: number) =>
  `/api/task/t-depth3/conversation/e-two/${id}?limit=1000000`;

/** A call that has ended; with `kind` what came back is content 10 times its number. */
export const callOf = (
  n: number,
  how: {
    kind: string;
    title: string;
    came?: "matches" | "list" | "output" | "change" | "picture";
    status?: string;
  },
): Entries[number] => ({
  type: "call",
  n,
  at: `2026-01-15T10:00:0${n}.000Z`,
  call: {
    turn: 5,
    n,
    kind: how.kind,
    title: how.title,
    status: how.status ?? "completed",
    at: `2026-01-15T10:00:0${n}.000Z`,
    endedAt: `2026-01-15T10:00:0${n}.500Z`,
  },
  ...(how.came !== undefined && {
    result: { kind: how.came, parts: [{ id: n * 10, size: 9 }] },
  }),
});

export const thought = (
  id: number,
  of?: number,
): Extract<Entries[number], { type: "thinking" }> => ({
  type: "thinking",
  text: { id, size: 5 },
  ...(of !== undefined && { of }),
});

/** Whether the row that says this shows JSON. */
export const showsJson = (words: string) =>
  row(words)
    .querySelector('[aria-label^="View JSON"]')
    ?.getAttribute("aria-pressed");
