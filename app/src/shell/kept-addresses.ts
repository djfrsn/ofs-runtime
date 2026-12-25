/** Addresses that are kept here and not in the browser's history: for the workbench and the tests. */
import type { Addresses } from "./services.ts";

/** What the browser's own button does is `back`. */
export function keptAddresses(
  first: string,
): Addresses & { readonly back: () => void } {
  const entries = [{ id: "0", address: first }];
  let made = 0;
  const here = () => entries.at(-1) ?? { id: "0", address: first };
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const go = (address: string) => {
    made += 1;
    entries.push({ id: String(made), address });
    changed();
  };
  return {
    current: () => here().address,
    entry: () => here().id,
    go,
    replace: (address) => {
      entries.splice(-1, 1, { id: here().id, address });
      changed();
    },
    leave: go,
    back: () => {
      if (entries.length > 1) entries.pop();
      changed();
    },
    follow: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
