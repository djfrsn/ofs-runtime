/**
 * What the system says for the page while the reader looks elsewhere: that a gate opened. It is off
 * until the reader turns it on (Settings, Integrations), it needs the browser's permission, and the
 * choice is kept in this browser alone.
 */
import type { OpenStorage } from "../theme/mode.ts";

/** What the browser says of notices from this page; `none` for one that has no such thing here. */
export type Allowed = "granted" | "denied" | "default" | "none";

export interface Notice {
  readonly title: string;
  readonly body: string;
  /** A second notice with the same tag takes the place of the first: two tabs say a thing once. */
  readonly tag: string;
  /** What a press on it does, after the window has come to the front. */
  readonly open: () => void;
}

export interface Notices {
  readonly allowed: () => Allowed;
  /** Asks the reader, through the browser. One that has answered before is not asked again. */
  readonly ask: () => Promise<Allowed>;
  readonly show: (notice: Notice) => void;
}

/** The browser's own. It has none for a page that is neither on this machine nor over https. */
export function browserNotices(page: Window & typeof globalThis): Notices {
  const has = page.isSecureContext && "Notification" in page;
  return {
    allowed: () => (has ? page.Notification.permission : "none"),
    ask: async () => (has ? page.Notification.requestPermission() : "none"),
    show: ({ title, body, tag, open }) => {
      try {
        const shown = new page.Notification(title, { body, tag });
        shown.addEventListener("click", () => {
          page.focus();
          open();
          shown.close();
        });
      } catch {
        // A phone's browser has the word and shows none this way; the toast has said it.
      }
    },
  };
}

const KEY = "ofs-app-notices";

/** Whether the reader turned them on in this browser. */
export function noticesKept(open: OpenStorage): boolean {
  try {
    return open().getItem(KEY) === "on";
  } catch {
    return false;
  }
}

/** Keeps the choice; false where the browser keeps nothing. */
export function keepNotices(open: OpenStorage, on: boolean): boolean {
  try {
    open().setItem(KEY, on ? "on" : "off");
    return true;
  } catch {
    return false;
  }
}
