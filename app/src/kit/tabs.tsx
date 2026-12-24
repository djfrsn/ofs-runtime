/** Views of one thing, one of them shown. The arrow keys move between the tabs and show each. */
import { Tabs as Base } from "@base-ui/react/tabs";
import { type ReactNode, useRef } from "react";
import { Icon, type IconName } from "./icon.tsx";
import "./tabs.css";
import { Heading } from "./text.tsx";
import { Tooltip } from "./tooltip.tsx";

interface TabItem {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
  /** After its name: what it comes from. */
  readonly icon?: IconName;
  /** How many it holds, quiet after its name. */
  readonly count?: number | undefined;
  readonly disabled?: boolean;
  /** Why it is so, as its tooltip: for a tab that is off, why it cannot be opened. */
  readonly hint?: string;
}

export function Tabs(props: {
  /** What the tabs are views of: the accessible name of the row. */
  readonly label: string;
  readonly items: readonly TabItem[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  /**
   * `chips` are small, each with an edge: the kinds of what a list under them shows.
   * `head` are buttons of their own, the shown one filled: the tabs of a whole page (`head`).
   * `segments` are a few choices of one width that fill their place, the chosen one raised.
   */
  readonly look?: "underline" | "pill" | "segments" | "page" | "chips" | "head";
  /** With `page`: the tabs of one thing of a page, a step lower and smaller. */
  readonly of?: "thing" | "place";
  /** With `page`: the line under the tabs runs to the sides of the page area, not of the row. */
  readonly line?: "page";
  /** The page's title before the tabs, and what stands after them, in one line that wraps. */
  readonly head?: { readonly title: string; readonly end: ReactNode };
}) {
  const { label, items, value, onChange, look = "underline", head } = props;
  // A row of tabs holds tabs alone, so what one of them says is drawn beside the row.
  const said = useRef<HTMLSpanElement>(null);
  const row = (
    <>
      <Base.List
        aria-label={label}
        activateOnFocus
        className="kit-tabs"
        data-look={look}
        data-of={props.of}
        data-line={props.line}
      >
        {items.map((item) => {
          const tab = (
            <Base.Tab
              key={item.value}
              value={item.value}
              disabled={item.disabled ?? false}
              className="kit-tab"
              title={item.hint === undefined ? item.label : undefined}
            >
              <span className="kit-tab-text">
                {item.label}
                {item.icon !== undefined && (
                  <Icon name={item.icon} size="small" />
                )}
                {item.count !== undefined && (
                  <>
                    {" "}
                    <span className="kit-tab-count">{item.count}</span>
                  </>
                )}
              </span>
              {item.hint !== undefined && (
                <span className="kit-spoken">: {item.hint}</span>
              )}
            </Base.Tab>
          );
          if (item.hint === undefined) return tab;
          return (
            <Tooltip key={item.value} text={item.hint} within={said}>
              {tab}
            </Tooltip>
          );
        })}
      </Base.List>
      <span ref={said} className="kit-tooltip-place" />
    </>
  );
  return (
    <Base.Root
      className="kit-tabs-root"
      value={value}
      onValueChange={(next) => {
        const item = items.find((candidate) => candidate.value === next);
        if (item !== undefined) onChange(item.value);
      }}
    >
      {head === undefined ? (
        row
      ) : (
        <div className="kit-tabs-head">
          <div className="kit-tabs-head-title">
            <Heading level={1} look="page" text={head.title} />
          </div>
          {row}
          <div className="kit-tabs-head-end">{head.end}</div>
        </div>
      )}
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
