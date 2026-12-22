/** Views of one thing, one of them shown. The arrow keys move between the tabs and show each. */
import { Tabs as Base } from "@base-ui/react/tabs";
import type { ReactNode } from "react";
import "./tabs.css";

interface TabItem {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
  readonly disabled?: boolean;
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
        {items.map((item) => (
          <Base.Tab
            key={item.value}
            value={item.value}
            disabled={item.disabled ?? false}
            className="kit-tab"
            title={item.label}
          >
            <span className="kit-tab-text">{item.label}</span>
          </Base.Tab>
        ))}
      </Base.List>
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
