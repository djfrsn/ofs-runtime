/** The time of something that goes away by itself: it runs only while a person can see it. */
import {
  type FocusEvent,
  type HTMLAttributes,
  useEffect,
  useRef,
  useState,
} from "react";

type Held = Pick<
  HTMLAttributes<HTMLElement>,
  "onPointerEnter" | "onPointerLeave" | "onFocus" | "onBlur"
>;

/** Whether the pointer or the keyboard focus is on an element, and what the element needs for it. */
function useHeld(): readonly [held: boolean, handlers: Held] {
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const handlers: Held = {
    onPointerEnter: () => setPointed(true),
    onPointerLeave: () => setPointed(false),
    // The focus a press of the pointer leaves behind is not one a person reads by.
    onFocus: ({ target }) => setFocused(target.matches(":focus-visible")),
    onBlur: ({ currentTarget, relatedTarget }: FocusEvent) => {
      // It stays the focused one while another window is in front.
      const stays = [relatedTarget, document.activeElement].some(
        (one) => one instanceof Node && currentTarget.contains(one),
      );
      if (!stays) setFocused(false);
    },
  };
  return [pointed || focused, handlers];
}

/**
 * Calls `end` once the element was in sight for `time` milliseconds. The time stands still while
 * the page is not visible, while the pointer or the keyboard focus is on the element, and while
 * `out` says that it is not shown. Another window in front does not stop it: the page beside it is
 * still seen. It begins anew with another `of`. Without a `time` it never ends.
 */
export function useInSight(options: {
  readonly time: number | undefined;
  readonly of: unknown;
  readonly out: boolean;
  readonly end: () => void;
}): Held {
  const { time, of, out, end } = options;
  const [held, handlers] = useHeld();
  const left = useRef(0);
  const ends = useRef(end);
  useEffect(() => {
    ends.current = end;
  }, [end]);
  useEffect(() => {
    left.current = time ?? 0;
  }, [time, of]);
  useEffect(() => {
    if (time === undefined || held || out) return;
    let since = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      left.current -= performance.now() - since;
    };
    const turn = () => {
      stop();
      if (document.visibilityState !== "visible") return;
      since = performance.now();
      timer = setTimeout(() => ends.current(), left.current);
    };
    turn();
    document.addEventListener("visibilitychange", turn);
    return () => {
      document.removeEventListener("visibilitychange", turn);
      stop();
    };
  }, [time, of, held, out]);
  return handlers;
}
