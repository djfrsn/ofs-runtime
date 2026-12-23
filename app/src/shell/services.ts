/** What the shell needs of the world outside it. The browser's, or made up for tests and the workbench. */
import { createContext, useContext } from "react";
import type { Send } from "../data/acts.ts";
import type { OpenStream } from "../data/live.ts";
import type { Ask } from "../data/reads.ts";
import type { OpenStorage } from "../theme/mode.ts";
import type { PluginPage } from "./navigation.ts";

/** Where the reader is, and how they get elsewhere without loading the page again. */
export interface Addresses {
  /** Path, search and hash. */
  readonly current: () => string;
  readonly go: (address: string) => void;
  /** Goes there and leaves no way back to here: for an address that only led on. */
  readonly replace: (address: string) => void;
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
  readonly now: () => Date;
  /** The views of plugins that attach to `page`. No plugin host gives any yet. */
  readonly pluginPages: readonly PluginPage[];
}

/** The addresses of the browser's own history. */
export function browserAddresses(page: Window): Addresses {
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  // Back, forward, and a hash that is typed.
  page.addEventListener("popstate", changed);
  return {
    current: () => {
      const { pathname, search, hash } = page.location;
      return pathname + search + hash;
    },
    go: (address) => {
      page.history.pushState(null, "", address);
      changed();
    },
    replace: (address) => {
      page.history.replaceState(null, "", address);
      changed();
    },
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
  if (address !== addresses.current()) addresses.go(address);
}
