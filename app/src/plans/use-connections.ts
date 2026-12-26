/** What the task the reader is at is connected with: lit while they are there, or until the next press. */
import { type FocusEvent, type PointerEvent, useEffect, useState } from "react";
import { type BoardData, connectedTo } from "./board-model.ts";

const keyAt = ({ target }: { readonly target: EventTarget }) =>
  target instanceof Element
    ? target.closest<HTMLElement>("[data-key]")?.dataset["key"]
    : undefined;

/** The task the pointer or the keyboard is at, and the one a press on a name led to. */
export function useConnections({ byKey }: BoardData) {
  const [over, reach] = useState<string>();
  const [pinned, pin] = useState<string>();
  useEffect(() => {
    if (pinned === undefined) return;
    const ended = new AbortController();
    const { signal } = ended;
    const clear = () => pin(undefined);
    window.addEventListener(
      "keydown",
      ({ key }) => {
        if (key === "Escape") clear();
      },
      { signal },
    );
    window.addEventListener("click", clear, { signal, capture: true });
    return () => ended.abort();
  }, [pinned]);
  const at = pinned ?? over;
  const lit =
    at === undefined || !byKey.has(at) ? undefined : connectedTo(byKey, at);
  return {
    pinned,
    pin,
    lit,
    follows: {
      onPointerOver: (event: PointerEvent) => {
        if (event.pointerType === "mouse") reach(keyAt(event));
      },
      onPointerLeave: () => reach(undefined),
      onFocus: (event: FocusEvent) => {
        if (event.target.matches(":focus-visible")) reach(keyAt(event));
      },
      onBlur: () => reach(undefined),
    },
  };
}
