/** What the shell needs of the world outside it. The browser's, or made up for tests and the workbench. */
import { createContext, useContext } from "react";
import { z } from "zod";
import type { Send } from "../data/acts.ts";
import type { OpenStream } from "../data/live.ts";
import type { Ask } from "../data/reads.ts";
import type { OpenStorage } from "../theme/mode.ts";
import type { PluginPage } from "./navigation.ts";
import type { Notices } from "./notices.ts";

/** Where the reader is, and how they get elsewhere without loading the page again. */
export interface Addresses {
  /** Path, search and hash. */
  readonly current: () => string;
  /** The entry of the history the reader is at: another after `go`, the same after `replace`. */
  readonly entry: () => string;
  readonly go: (address: string) => void;
  /** Goes there and leaves no way back to here: for an address that only led on. */
  readonly replace: (address: string) => void;
  /** One entry of the history back, or forward; nothing where there is none. */
  readonly back: () => void;
  readonly forward: () => void;
  /** Loads an address that is outside the frame. */
  readonly leave: (address: string) => void;
  /** Calls `listener` at every change until the function it returns is called. */
  readonly follow: (listener: () => void) => () => void;
}

export interface Services {
  readonly ask: Ask;
  /** How the page sends an act; every request of `ask` only reads. */
  readonly send: Send;
  readonly openStream: OpenStream;
  readonly openStorage: OpenStorage;
  /** What the browser keeps until its tab is closed: which groups of the sidebar are closed. */
  readonly openSession: OpenStorage;
  readonly addresses: Addresses;
  /** What the system says for the page while the reader looks elsewhere. */
  readonly notices: Notices;
  readonly now: () => Date;
  /** The views of plugins that attach to `page`. No plugin host gives any yet. */
  readonly pluginPages: readonly PluginPage[];
}

/** What an entry of the history keeps in its state: the name it was given. */
const Entry = z.object({ entry: z.string() });

const nameIn = (state: unknown): string | undefined =>
  Entry.safeParse(state).data?.entry;

/** The addresses of the browser's own history. */
export function browserAddresses(page: Window): Addresses {
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  let made = 0;
  // Never the name of an entry from before the page was loaded again.
  const next = () => {
    made += 1;
    return { entry: `${page.performance.timeOrigin}/${made}` };
  };
  /** An entry the page did not make has no name yet: the first, and a hash that is typed. */
  const named = () => {
    if (nameIn(page.history.state) === undefined)
      page.history.replaceState(next(), "");
  };
  named();
  // Back, forward, and a hash that is typed.
  page.addEventListener("popstate", () => {
    named();
    changed();
  });
  return {
    current: () => {
      const { pathname, search, hash } = page.location;
      return pathname + search + hash;
    },
    entry: () => nameIn(page.history.state) ?? "",
    go: (address) => {
      page.history.pushState(next(), "", address);
      changed();
    },
    replace: (address) => {
      page.history.replaceState(page.history.state, "", address);
      changed();
    },
    back: () => page.history.back(),
    forward: () => page.history.forward(),
    leave: (address) => page.location.replace(address),
    follow: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const ServicesContext = createContext<Services | null>(null);

export const ServicesProvider = ServicesContext.Provider;

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (services === null)
    throw new Error("a part of the shell is drawn outside ServicesProvider");
  return services;
}

/** Outside the frame, although it is on this server. */
const OUTSIDE = /^\/(?:workbench|api|setup)(?:[/?#]|$)/;

/** Goes to another page of the control room, as a link to it does: to where the reader is, nowhere. */
export function goInside(address: string, addresses: Addresses): void {
  if (address !== addresses.current()) addresses.go(address);
}

/**
 * Follows a link to another page of the control room without loading the page again. A link that
 * opens elsewhere, or is asked to (a key held, another button), is left to the browser.
 */
export function followInside(event: MouseEvent, addresses: Addresses): void {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest("a");
  const address = link?.getAttribute("href") ?? "";
  if (link?.target !== "" || !/^\/(?!\/)/.test(address)) return;
  if (OUTSIDE.test(address)) return;
  event.preventDefault();
  goInside(address, addresses);
}
