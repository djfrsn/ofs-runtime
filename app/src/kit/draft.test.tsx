/** What a field with `keep` leaves in the browser, when it is gone again, and what cannot have one. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Composer } from "./composer.tsx";
import { clearDraft, DRAFT_DAYS, MOST_DRAFTS } from "./draft.ts";
import { TextArea, TextField } from "./field.tsx";
import { ReplyForm } from "./reply.tsx";

const NOW = new Date("2026-01-15T10:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const words = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const type = (text: string) =>
  fireEvent.change(words(), { target: { value: text } });
const kept = () =>
  Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, at) => {
      const key = localStorage.key(at) ?? "";
      return [key, localStorage.getItem(key)];
    }),
  );
/** The page as it is after a reload: nothing of it but what the browser keeps. */
const reload = (page: () => void) => {
  cleanup();
  page();
};

/** A field whose value the page holds, as every form of the control room has it. */
function Held(props: {
  readonly keep: string;
  readonly of?: "field" | "area" | "box" | "reply";
}) {
  const [text, setText] = useState("");
  const { keep, of = "field" } = props;
  const all = {
    label: "Note",
    keep,
    value: text,
    onChange: (event: { target: { value: string } }) =>
      setText(event.target.value),
  };
  return (
    <>
      {of === "field" && <TextField {...all} />}
      {of === "area" && <TextArea {...all} />}
      {of === "box" && <Composer {...all} tools={null} send={null} />}
      {of === "reply" && (
        <ReplyForm
          to="implement-worker"
          workers={[]}
          lookOf={() => ({ icon: "worker" })}
          onTo={() => undefined}
          text={text}
          keep={keep}
          onText={setText}
          onSend={() => undefined}
          sending={false}
          off={false}
        />
      )}
      <p>The page holds: {text}</p>
      <button type="button" onClick={() => setText("")}>
        Empty it
      </button>
    </>
  );
}

const heldField = () => void render(<Held keep="a:1" />);
const ownField = () => void render(<TextArea label="Note" keep="a:1" />);
const newField = () => void render(<Held keep="new" />);

test.each(["field", "area", "box", "reply"] as const)(
  "one property keeps what is typed in a %s, for the page that holds its value too",
  (of) => {
    const page = () => void render(<Held of={of} keep="a:1" />);
    page();
    type("half a sentence");
    reload(page);
    expect(words().value).toBe("half a sentence");
    expect(screen.getByText("The page holds: half a sentence")).toBeTruthy();
  },
);

test("a field that holds its own value keeps it by the same property", () => {
  ownField();
  type("two\nlines");
  reload(ownField);
  expect(words().value).toBe("two\nlines");
});

test("it is written a moment after the typing stops, or at once when the page goes", () => {
  render(<Held keep="a:1" />);
  type("one");
  vi.advanceTimersByTime(300);
  type("one two");
  vi.advanceTimersByTime(300);
  expect(kept()).toEqual({});
  vi.advanceTimersByTime(100);
  expect(Object.values(kept())).toEqual([`${NOW.getTime() + 700} one two`]);
  type("one two three");
  window.dispatchEvent(new Event("pagehide"));
  expect(Object.values(kept())).toEqual([
    `${NOW.getTime() + 700} one two three`,
  ]);
});

test("without the property nothing is kept", () => {
  render(<TextField label="Note" />);
  type("one");
  cleanup();
  expect(kept()).toEqual({});
});

test("each name has a draft of its own, under the prefix of the app", () => {
  render(<Held keep="new-task:shop-1:request" />);
  type("for the shop");
  reload(() => void render(<Held keep="new-task:docs-2:request" />));
  expect(words().value).toBe("");
  expect(Object.keys(kept())).toEqual([
    "ofs-app-draft:new-task:shop-1:request",
  ]);
});

test("a draft goes when it was sent, with what was typed last, and when the field is emptied by hand", () => {
  heldField();
  type("sent");
  vi.advanceTimersByTime(1000);
  type("sent at once");
  clearDraft("a:1");
  reload(heldField);
  expect(words().value).toBe("");
  type("taken back");
  vi.advanceTimersByTime(1000);
  type("");
  expect(kept()).toEqual({});
});

test("a field that gets another name takes its words along, and none that were sent", () => {
  const { rerender } = render(<Held keep="say:one" />);
  type("half written");
  rerender(<Held keep="say:two" />);
  expect(words().value).toBe("half written");
  expect(Object.keys(kept())).toEqual(["ofs-app-draft:say:two"]);
  clearDraft("say:two");
  rerender(<Held keep="say:three" />);
  expect(kept()).toEqual({});
  // Emptied by the page, it reads what the next name has.
  fireEvent.click(screen.getByRole("button"));
  localStorage.setItem("ofs-app-draft:say:four", `${Date.now()} from before`);
  rerender(<Held keep="say:four" />);
  expect(words().value).toBe("from before");
});

test("a draft older than 30 days is dropped, and nothing that is not a draft", () => {
  const put = (name: string, days: number) =>
    localStorage.setItem(name, `${NOW.getTime() - days * DAY_MS} old`);
  put("ofs-app-draft:young", DRAFT_DAYS - 1);
  put("ofs-app-draft:old", DRAFT_DAYS + 1);
  localStorage.setItem("ofs-app-draft:broken", "no time");
  localStorage.setItem("ofs-app-mode", "dark");
  render(<Held keep="old" />);
  expect(DRAFT_DAYS).toBe(30);
  expect(words().value).toBe("");
  expect(Object.keys(kept()).toSorted()).toEqual([
    "ofs-app-draft:young",
    "ofs-app-mode",
  ]);
});

test("no more than 50 are kept, and the ones written longest ago go first", () => {
  expect(MOST_DRAFTS).toBe(50);
  for (let at = 0; at < 53; at += 1)
    localStorage.setItem(`ofs-app-draft:${at}`, `${NOW.getTime() - at} text`);
  newField();
  expect(Object.keys(kept())).toHaveLength(50);
  vi.advanceTimersByTime(1000);
  type("one more");
  reload(newField);
  expect(words().value).toBe("one more");
  const names = Object.keys(kept());
  expect(names).toHaveLength(50);
  expect(names).toContain("ofs-app-draft:48");
  expect(names).not.toContain("ofs-app-draft:49");
});

test("reading a draft does not write it again over what another tab wrote since", () => {
  localStorage.setItem("ofs-app-draft:a:1", `${NOW.getTime() - 5} mine`);
  render(<Held keep="a:1" />);
  localStorage.setItem("ofs-app-draft:a:1", `${NOW.getTime()} of the other`);
  vi.advanceTimersByTime(1000);
  cleanup();
  expect(Object.values(kept())).toEqual([`${NOW.getTime()} of the other`]);
});

const refuse = () => {
  throw new Error("the storage is blocked");
};
const BLOCKED = {
  length: 1,
  key: refuse,
  getItem: refuse,
  setItem: refuse,
  removeItem: refuse,
  clear: refuse,
};
test.each([
  ["throws on every call", () => BLOCKED],
  ["throws when it is named", refuse],
])("with a storage that %s a field works and keeps nothing", (_, storage) => {
  vi.spyOn(window, "localStorage", "get").mockImplementation(storage);
  heldField();
  type("typed");
  vi.advanceTimersByTime(1000);
  expect(words().value).toBe("typed");
  expect(screen.getByText("The page holds: typed")).toBeTruthy();
  clearDraft("a:1");
  type("");
  type("typed again");
  reload(heldField);
  expect(words().value).toBe("");
});

test("a password field cannot take the property: the typecheck refuses each line that is not so", () => {
  type Takes<Props> =
    Props extends ComponentProps<typeof TextField> ? "yes" : "no";
  const text: Takes<{ label: string; type: "text"; keep: string }> = "yes";
  const password: Takes<{ label: string; type: "password" }> = "yes";
  const both: Takes<{ label: string; type: "password"; keep: string }> = "no";
  expect([text, password, both]).toEqual(["yes", "yes", "no"]);
});
