/** Addresses that are kept here and not in the browser's history: for the workbench and the tests. */
import type { Addresses } from "./services.ts";

export function keptAddresses(first: string): Addresses {
  const entries = [{ id: "0", address: first }];
  let at = 0;
  let made = 0;
  const here = () => entries[at] ?? { id: "0", address: first };
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const go = (address: string) => {
    made += 1;
    at += 1;
    // What was forward of here is gone, as in a browser.
    entries.splice(at, entries.length, { id: String(made), address });
    changed();
  };
  const move = (by: number) => {
    if (entries[at + by] === undefined) return;
    at += by;
    changed();
  };
  return {
    current: () => here().address,
    entry: () => here().id,
    go,
    replace: (address) => {
      entries.splice(at, 1, { id: here().id, address });
      changed();
    },
    leave: go,
    back: () => move(-1),
    forward: () => move(1),
    follow: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
