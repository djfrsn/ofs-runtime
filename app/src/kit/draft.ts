/**
 * What a person typed into a field and has not sent, kept in this browser so that a reload or a way
 * back finds it. A field of the kit does it with one property, `keep`, which names the draft; what
 * sends it says so with `clearDraft`. Nothing here sends anything. A browser that keeps nothing (its
 * storage is full, blocked or not there) has fields that work without a draft.
 */
import {
  type ChangeEvent,
  type ChangeEventHandler,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

const PREFIX = "ofs-app-draft:";
/** The most drafts that are kept; the ones written longest ago go first. */
export const MOST_DRAFTS = 50;
export const DRAFT_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How long after the last keystroke a draft is written. */
const MOMENT_MS = 400;

type Field = HTMLInputElement | HTMLTextAreaElement;

/** What is typed and not written yet, by the name of its draft. */
const waiting = new Map<
  string,
  { readonly text: string; readonly timer: ReturnType<typeof setTimeout> }
>();

/** The browser's storage may throw at any use of it, and where it is only named. */
function withStorage<Got>(ask: (storage: Storage) => Got, without: Got): Got {
  try {
    return ask(window.localStorage);
  } catch {
    return without;
  }
}

/** A draft is stored as the time it was written, a space and its text. */
const writtenAt = (stored: string | null) =>
  Number(stored?.slice(0, stored.indexOf(" "))) || 0;

/** Drops the drafts that are too old, and the oldest of those that are too many. */
function dropOld(storage: Storage): void {
  const drafts = Array.from(
    { length: storage.length },
    (_, at) => storage.key(at) ?? "",
  )
    .filter((key) => key.startsWith(PREFIX))
    .map((key) => ({ key, at: writtenAt(storage.getItem(key)) }))
    .toSorted((a, b) => b.at - a.at);
  const oldest = Date.now() - DRAFT_DAYS * DAY_MS;
  for (const [place, { key, at }] of drafts.entries())
    if (place >= MOST_DRAFTS || at < oldest) storage.removeItem(key);
}

function readDraft(keep: string): string {
  return withStorage((storage) => {
    dropOld(storage);
    const stored = storage.getItem(PREFIX + keep);
    return stored === null ? "" : stored.slice(stored.indexOf(" ") + 1);
  }, "");
}

export const hasDraft = (keep: string): boolean => readDraft(keep) !== "";

function write(keep: string, text: string): void {
  withStorage((storage) => {
    storage.setItem(PREFIX + keep, `${Date.now()} ${text}`);
    dropOld(storage);
  }, undefined);
}

function stopWaiting(keep: string): void {
  clearTimeout(waiting.get(keep)?.timer);
  waiting.delete(keep);
}

/** Writes at once what waits to be written, if anything does. */
function writeNow(keep: string): void {
  const typed = waiting.get(keep);
  if (typed === undefined) return;
  stopWaiting(keep);
  write(keep, typed.text);
}

function writeSoon(keep: string, text: string): void {
  stopWaiting(keep);
  if (text === "") clearDraft(keep);
  else
    waiting.set(keep, {
      text,
      timer: setTimeout(() => writeNow(keep), MOMENT_MS),
    });
}

/**
 * What the draft was for was sent: it is gone, and so is what was typed last and not written yet.
 * The field may be gone by then, so this asks for the name alone.
 */
export function clearDraft(keep: string): void {
  stopWaiting(keep);
  withStorage((storage) => storage.removeItem(PREFIX + keep), undefined);
}

/** The same for what is chosen and not typed: "" while nothing is, and written at once. */
export function useKept(
  keep: string,
): readonly [kept: string, change: (to: string) => void] {
  const [kept, setKept] = useState(() => readDraft(keep));
  return [
    kept,
    (to) => {
      if (to === "") clearDraft(keep);
      else write(keep, to);
      setKept(to);
    },
  ];
}

/** The draft of a field that got another name goes with the words that stand in it. */
function moveDraft(from: string, to: string): void {
  const text = readDraft(from);
  if (text === "") return;
  clearDraft(from);
  write(to, text);
}

/** Types `text` into the field, so that whoever holds its value is told as of any typing. */
function typeInto(field: Field, text: string): void {
  // The element's own setter: React puts one over it, and takes what goes through that as its own.
  const { prototype } =
    field instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

interface Drafted<Of extends Field> {
  readonly ref: RefObject<Of | null>;
  readonly onChange: ChangeEventHandler<Of> | undefined;
}

/**
 * What a field with `keep` gives its element. The draft is read when the field appears, into a
 * field that is empty; it is written a moment after the typing stops, and at once when the field
 * or the page goes. Without a name the field keeps nothing.
 */
export function useDraft<Of extends Field>(
  keep: string | undefined,
  onChange: ChangeEventHandler<Of> | undefined,
): Drafted<Of> {
  const ref = useRef<Of>(null);
  const named = useRef(keep);
  const reading = useRef(false);
  useLayoutEffect(() => {
    const before = named.current;
    named.current = keep;
    const field = ref.current;
    if (keep === undefined || field === null) return;
    if (before !== undefined && before !== keep) moveDraft(before, keep);
    const text = field.value === "" ? readDraft(keep) : "";
    if (text !== "") {
      // Reading is no typing: it does not write the draft again over what another tab wrote since.
      reading.current = true;
      typeInto(field, text);
      reading.current = false;
    }
    const leave = () => writeNow(keep);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [keep]);
  if (keep === undefined) return { ref, onChange };
  return {
    ref,
    onChange: (event: ChangeEvent<Of>) => {
      if (!reading.current) writeSoon(keep, event.target.value);
      onChange?.(event);
    },
  };
}
