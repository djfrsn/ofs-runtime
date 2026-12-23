/**
 * The states a long list is narrowed by, side by side over it: one of them is shown. A state may
 * say how many are in it, and one that waits on a person has the mark of that before its count.
 */
import type { KeyboardEvent } from "react";
import "./state-tabs.css";
import { Tooltip } from "./tooltip.tsx";

export interface StateTab {
  readonly value: string;
  readonly label: string;
  /** How many are in it. Without it, and at zero, the tab has its label alone. */
  readonly count?: number | undefined;
  /** What is in it waits on a person: its count has the mark of that. */
  readonly waiting?: boolean;
  /** The control room cannot show it yet: it is off, and its tooltip says so. */
  readonly notBuilt?: boolean;
}

type Step = (at: number, count: number) => number;

const KEYS: ReadonlyMap<string, Step> = new Map<string, Step>([
  ["ArrowRight", (at, count) => (at + 1) % count],
  ["ArrowLeft", (at, count) => (at - 1 + count) % count],
  ["Home", () => 0],
  ["End", (_, count) => count - 1],
]);

function Count({ tab }: { readonly tab: StateTab }) {
  const { count = 0, waiting = false } = tab;
  if (count === 0) return null;
  return (
    <span className="ofs-state-tab-count" data-waiting={waiting || undefined}>
      {waiting && <span className="ofs-state-tab-mark" aria-hidden="true" />}
      {count.toLocaleString("en-US")}
    </span>
  );
}

/**
 * The arrow keys go from one to the next and show it at once; one that is not built is reached too,
 * so that the keyboard finds its tooltip, and shows nothing. The row wraps when it is too long.
 */
export function StateTabs(props: {
  /** What the tabs narrow: the accessible name of the row. */
  readonly label: string;
  readonly tabs: readonly StateTab[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** The first tab begins where the title over it begins, and each has more room at its ends. */
  readonly flush?: boolean;
}) {
  const { label, tabs, value, onChange } = props;
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = KEYS.get(event.key);
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const at = buttons.findIndex((one) => one === document.activeElement);
    if (next === undefined || at < 0) return;
    event.preventDefault();
    const to = next(at, buttons.length);
    buttons[to]?.focus();
    const tab = tabs[to];
    if (tab !== undefined && tab.notBuilt !== true) onChange(tab.value);
  };
  const shown = tabs.some((tab) => tab.value === value) ? value : undefined;
  return (
    <div
      role="tablist"
      aria-label={label}
      className="ofs-state-tabs"
      data-flush={props.flush}
      onKeyDown={move}
    >
      {tabs.map((tab, at) => {
        const { notBuilt = false } = tab;
        const selected = tab.value === shown;
        const button = (
          <button
            type="button"
            role="tab"
            className="ofs-state-tab"
            aria-selected={selected}
            aria-disabled={notBuilt || undefined}
            // One stop for the keyboard: the one shown, or the first when none is.
            tabIndex={selected || (shown === undefined && at === 0) ? 0 : -1}
            onClick={() => {
              if (!notBuilt) onChange(tab.value);
            }}
          >
            {tab.label}
            <Count tab={tab} />
          </button>
        );
        return notBuilt ? (
          <Tooltip key={tab.value} text="Not built yet">
            {button}
          </Tooltip>
        ) : (
          <span key={tab.value} className="ofs-state-tab-place">
            {button}
          </span>
        );
      })}
    </div>
  );
}
