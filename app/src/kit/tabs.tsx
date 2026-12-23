/** Views of one thing, one of them shown. The arrow keys move between the tabs and show each. */
import { Tabs as Base } from "@base-ui/react/tabs";
import { type ReactNode, useRef } from "react";
import { Tooltip } from "./tooltip.tsx";
import "./tabs.css";

interface TabItem {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
  readonly disabled?: boolean;
  /** A tab of the design for what is not built: off, in the order of the keyboard, and says so. */
  readonly notBuilt?: boolean;
}

export function Tabs(props: {
  /** What the tabs are views of: the accessible name of the row. */
  readonly label: string;
  readonly items: readonly TabItem[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly look?: "underline" | "pill";
}) {
  const { label, items, value, onChange, look = "underline" } = props;
  // A row of tabs holds tabs alone, so what one of them says is drawn beside the row.
  const said = useRef<HTMLSpanElement>(null);
  return (
    <Base.Root
      className="kit-tabs-root"
      value={value}
      onValueChange={(next) => {
        const item = items.find((candidate) => candidate.value === next);
        if (item !== undefined) onChange(item.value);
      }}
    >
      <Base.List
        aria-label={label}
        activateOnFocus
        className="kit-tabs"
        data-look={look}
      >
        {items.map((item) => {
          const tab = (
            <Base.Tab
              key={item.value}
              value={item.value}
              disabled={item.disabled ?? item.notBuilt ?? false}
              className="kit-tab"
              title={item.notBuilt ? undefined : item.label}
            >
              <span className="kit-tab-text">{item.label}</span>
            </Base.Tab>
          );
          return item.notBuilt ? (
            <Tooltip key={item.value} text="Not built yet" within={said}>
              {tab}
            </Tooltip>
          ) : (
            tab
          );
        })}
      </Base.List>
      <span ref={said} className="kit-tooltip-place" />
      {items.map((item) => (
        <Base.Panel
          key={item.value}
          value={item.value}
          className="kit-tab-panel"
        >
          {item.content}
        </Base.Panel>
      ))}
    </Base.Root>
  );
}
