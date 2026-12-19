/**
 * The view's place in the address: `#/improve?factory=<id>&proposal=<id>`. Read from the route,
 * and written back in place by the shell (`replaceAddress`): the view stays, only the address
 * follows (as the current page does), so a reload or a link opens the same place.
 */
import { useCallback, useEffect, useState } from "react";
import { onAddressChange, replaceAddress } from "../../shell/routes.ts";

export interface Controls {
  /** The factory asked for; empty for the first registered one. */
  readonly factory: string;
  /** The proposal opened; empty when none is. */
  readonly proposal: string;
}

export function readControls(query: URLSearchParams): Controls {
  return {
    factory: query.get("factory") ?? "",
    proposal: query.get("proposal") ?? "",
  };
}

export function addressOf(controls: Controls): string {
  const query = new URLSearchParams();
  if (controls.factory !== "") query.set("factory", controls.factory);
  if (controls.proposal !== "") query.set("proposal", controls.proposal);
  const text = query.toString();
  return text === "" ? "#/improve" : `#/improve?${text}`;
}

/**
 * The controls, kept in the address. A new address (a link, the back button) sets them again;
 * a change made here writes the address without leaving the view.
 */
export function useControls(
  query: URLSearchParams,
): readonly [Controls, (next: Controls) => void] {
  const queryText = query.toString();
  const [controls, setControls] = useState(() => readControls(query));
  useEffect(() => {
    setControls(readControls(new URLSearchParams(queryText)));
  }, [queryText]);
  // The route is not told of an address this view wrote, so a link back to the route's own
  // address would not change it: the shell says when the address changes from outside.
  useEffect(
    () => onAddressChange((route) => setControls(readControls(route.query))),
    [],
  );
  const change = useCallback((next: Controls) => {
    replaceAddress("improve", addressOf(next));
    setControls(next);
  }, []);
  return [controls, change];
}
