/**
 * One stop for the keyboard in a row of tabs: Tab reaches the row once, at the tab that is shown,
 * and the arrow keys, Home and End go from one tab to the next, to one that is off too, so that the
 * keyboard finds its tooltip. So the focus never comes to a tab that is off by Tab alone.
 */
import type { KeyboardEvent } from "react";

type Step = (at: number, count: number) => number;

const KEYS: ReadonlyMap<string, Step> = new Map<string, Step>([
  ["ArrowRight", (at, count) => (at + 1) % count],
  ["ArrowLeft", (at, count) => (at - 1 + count) % count],
  ["Home", () => 0],
  ["End", (_, count) => count - 1],
]);

/**
 * Moves the focus among the buttons of the row the key was pressed in. Gives the place of the
 * button that has it now, or nothing when the key is none of these.
 */
export function moveAmongTabs(
  event: KeyboardEvent<HTMLElement>,
): number | undefined {
  const next = KEYS.get(event.key);
  const buttons = [...event.currentTarget.querySelectorAll("button")];
  const at = buttons.findIndex((one) => one === document.activeElement);
  if (next === undefined || at < 0) return undefined;
  event.preventDefault();
  const to = next(at, buttons.length);
  buttons[to]?.focus();
  return to;
}
