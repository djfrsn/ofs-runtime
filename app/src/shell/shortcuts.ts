/**
 * The keyboard shortcuts of the frame. One table holds them: the keys that are heard, the list
 * behind `?` (`shortcut-list.tsx`) and what the sidebar says of its links are read from it.
 */
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import type { LinkKeys } from "../kit/nav.tsx";
import type { OpenStorage } from "../theme/mode.ts";
import { pageAddress } from "./address.ts";
import type { FactoryGroup } from "./groups.ts";
import { type Addresses, goInside, useServices } from "./services.ts";

type ShortcutId =
  | "dashboard"
  | "tasks"
  | "settings"
  | "blueprint"
  | "inbox"
  | "back"
  | "forward"
  | "new-task"
  | "search"
  | "list";

interface Shortcut {
  readonly id: ShortcutId;
  /** The character the key gives, a letter in lower case. */
  readonly key: string;
  /** The last of a row of digits that begins with `key`: it is the key that counts, not its character. */
  readonly last?: string;
  /** Pressed with Command or Control. Without it the key is pressed alone. */
  readonly command: boolean;
  /** Where it goes, for the list. */
  readonly goes: string;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { id: "dashboard", key: "d", command: true, goes: "Dashboard" },
  {
    id: "tasks",
    key: "1",
    last: "9",
    command: true,
    goes: "Tasks of the first to ninth factory, in the order of the sidebar",
  },
  {
    id: "settings",
    key: "s",
    command: true,
    goes: "Factory settings of the factory that is open",
  },
  {
    id: "blueprint",
    key: "b",
    command: true,
    goes: "Blueprint of the factory that is open",
  },
  { id: "inbox", key: "i", command: true, goes: "Inbox" },
  { id: "back", key: "[", command: true, goes: "Back a page" },
  { id: "forward", key: "]", command: true, goes: "Forward a page" },
  {
    id: "new-task",
    key: "n",
    command: false,
    goes: "New task, for the factory that is open",
  },
  {
    id: "search",
    key: "/",
    command: false,
    goes: "The search field of the page, where it has one",
  },
  { id: "list", key: "?", command: false, goes: "This list" },
];

interface Press {
  readonly shortcut: Shortcut;
  /** Which key: the digit, of a row of them. */
  readonly key: string;
}

/** Asked at each use, so that a test can say which system it is on. */
const onMac = () => /Mac/.test(navigator.userAgent);

function written(key: string, command: boolean): string {
  if (!command) return key;
  return `${onMac() ? "⌘" : "Ctrl+"}${key.toUpperCase()}`;
}

/** The keys of a shortcut as the list has them: `⌘1 to ⌘9`, `n`. */
export function keysOf({ key, last, command }: Shortcut): string {
  const first = written(key, command);
  return last === undefined ? first : `${first} to ${written(last, command)}`;
}

/** What is said at a link of the key that leads there. */
function linkKeys({ key, shortcut: { command } }: Press): LinkKeys {
  const name = key.toUpperCase();
  return {
    shown: written(key, command),
    // What a browser and a screen reader read; both keys work on every system.
    aria: command ? `Meta+${name} Control+${name}` : name,
  };
}

/** Fields a person types in. */
const TEXT =
  "textarea, input:not([type=checkbox], [type=radio], [type=file], [type=submit])";
/** Lists that go to a choice by its first letters. */
const CHOICES = "select, [role=menu], [role=listbox], [role=combobox]";

const typesIn = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.closest(TEXT) !== null);

const choosesIn = (target: EventTarget | null) =>
  target instanceof Element && target.closest(CHOICES) !== null;

/** The shortcut of the keys that are down, wherever they are pressed. */
function shortcutOf(event: KeyboardEvent): Press | undefined {
  const command = event.metaKey || event.ctrlKey;
  if (event.metaKey && event.ctrlKey) return undefined;
  if ((event.shiftKey || event.altKey) && event.key !== "?") return undefined;
  const digit = command ? /^Digit([1-9])$/.exec(event.code)?.[1] : undefined;
  const key = digit ?? event.key.toLowerCase();
  const shortcut = SHORTCUTS.find(
    (one) =>
      one.command === command &&
      (digit === undefined
        ? one.last === undefined && one.key === key
        : one.last !== undefined),
  );
  return shortcut && { shortcut, key };
}

/** Whether the keys belong to what has the focus: they write there, move the cursor or choose. */
function takenThere({ shortcut }: Press, event: KeyboardEvent): boolean {
  if (!shortcut.command)
    return typesIn(event.target) || choosesIn(event.target);
  // On a Mac Control with a letter or a bracket moves and deletes in a text.
  const moves = event.ctrlKey && shortcut.last === undefined && onMac();
  return moves && typesIn(event.target);
}

/** A dialog or a popover is open: not one that only fades out, nor a toast, which has the role too. */
const dialogOpen = () =>
  document.querySelector(
    ":is([role=dialog], [role=alertdialog]):not([data-closed], .kit-toast)",
  ) !== null;

/** What the addresses of the shortcuts follow from. */
interface Around {
  readonly dashboard: string | undefined;
  readonly groups: readonly FactoryGroup[];
  /** The factory that is open. */
  readonly open: string | undefined;
}

/** Where the keys of a shortcut lead now; nothing for one that follows no link. */
function leadsOf(
  { id, key, last }: Shortcut,
  { dashboard, groups, open }: Around,
): readonly (readonly [key: string, address: string])[] {
  switch (id) {
    case "dashboard":
      return dashboard === undefined ? [] : [[key, dashboard]];
    case "tasks":
      return groups
        .slice(0, Number(last))
        .map((group, at) => [String(at + 1), pageAddress(group.id, "tasks")]);
    case "settings":
    case "blueprint":
    case "inbox":
    case "new-task":
      return open === undefined ? [] : [[key, pageAddress(open, id)]];
    default:
      return [];
  }
}

interface ShortcutLink extends Press {
  readonly address: string;
}

const linksOf = (around: Around): readonly ShortcutLink[] =>
  SHORTCUTS.flatMap((shortcut) =>
    leadsOf(shortcut, around).map(([key, address]) => ({
      shortcut,
      key,
      address,
    })),
  );

const LAST_SHOWN = "ofs-app-factory";

function remembered(open: OpenStorage): string | null {
  try {
    return open().getItem(LAST_SHOWN);
  } catch {
    return null;
  }
}

/** The factory whose page was shown last in this browser, in any of its tabs. */
function useLastShown(open: OpenStorage, viewed: string | undefined) {
  const [last, setLast] = useState(() => viewed ?? remembered(open));
  if (viewed !== undefined && viewed !== last) setLast(viewed);
  useEffect(() => {
    if (viewed === undefined) return;
    try {
      open().setItem(LAST_SHOWN, viewed);
    } catch {
      // It is known until the page is closed.
    }
  }, [open, viewed]);
  useEffect(() => {
    // Told of what the other tabs write, and not of this one's own.
    const heard = ({ key, newValue }: StorageEvent) => {
      if (key === LAST_SHOWN) setLast(newValue);
    };
    window.addEventListener("storage", heard);
    return () => window.removeEventListener("storage", heard);
  }, []);
  return last;
}

/** Puts the cursor in the search field of the page; false where it has none. */
function toSearch(area: HTMLElement | null): boolean {
  const field = area?.querySelector<HTMLInputElement>(
    "input[type=search]:not(:disabled)",
  );
  field?.focus();
  return field !== null && field !== undefined;
}

/** Does what a shortcut says; false where there is nothing for it to do. */
function follow(
  { shortcut, key }: Press,
  to: {
    readonly addresses: Addresses;
    readonly links: readonly ShortcutLink[];
    readonly area: HTMLElement | null;
    readonly list: () => void;
  },
): boolean {
  switch (shortcut.id) {
    case "back":
      to.addresses.back();
      return true;
    case "forward":
      to.addresses.forward();
      return true;
    case "search":
      return toSearch(to.area);
    case "list":
      to.list();
      return true;
    default: {
      const link = to.links.find((one) => one.key === key);
      if (link === undefined) return false;
      goInside(link.address, to.addresses);
      return true;
    }
  }
}

/**
 * Hears the shortcuts for as long as the frame is there. What it gives says which keys lead to an
 * address, for the links of the sidebar.
 */
export function useShortcuts(props: {
  /** The page area. */
  readonly area: RefObject<HTMLElement | null>;
  /** The groups of the sidebar; undefined until the server has answered. */
  readonly groups: readonly FactoryGroup[] | undefined;
  readonly dashboard: string | undefined;
  /** The factory whose page is shown. */
  readonly viewed: { readonly id: string } | undefined;
  /** Opens the list of the shortcuts. */
  readonly onList: () => void;
}): (address: string) => LinkKeys | undefined {
  const { area, groups = [], dashboard, viewed, onList } = props;
  const { addresses, openStorage } = useServices();
  const last = useLastShown(openStorage, viewed?.id);
  const open = (groups.find(({ id }) => id === last) ?? groups[0])?.id;
  const links = linksOf({ dashboard, groups, open });
  /** The key whose last press a shortcut took, by its place on the keyboard. */
  const taken = useRef<string>(undefined);
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat) {
      // Held down, it would else go on in the browser, or in the field the first press led to.
      if (taken.current === event.code) event.preventDefault();
      return;
    }
    if (taken.current === event.code) taken.current = undefined;
    // The page is asked first: it listens nearer to where the key was pressed.
    if (event.defaultPrevented) return;
    const press = shortcutOf(event);
    if (press === undefined || takenThere(press, event) || dialogOpen()) return;
    const to = { addresses, links, area: area.current, list: onList };
    if (!follow(press, to)) return;
    event.preventDefault();
    taken.current = event.code;
  });
  useEffect(() => {
    const heard = (event: KeyboardEvent) => {
      // A browser that fills in a form sends events of this name that are of no key.
      if (event instanceof KeyboardEvent) onKey(event);
    };
    window.addEventListener("keydown", heard);
    return () => window.removeEventListener("keydown", heard);
  }, []);
  return (address) => {
    const link = links.find((one) => one.address === address);
    return link && linkKeys(link);
  };
}
