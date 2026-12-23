/**
 * The components the workbench draws, each at `/workbench?section=<id>`. A section is a file beside
 * its component (`<component>.bench.tsx`); adding one adds its import and one line here. A page's
 * section comes from its line in `pages/benches.ts`.
 */
import { BANNER_STATES } from "../kit/banner.bench.tsx";
import { BUTTON_STATES, LINK_BUTTON_STATES } from "../kit/button.bench.tsx";
import { CARD_STATES } from "../kit/card.bench.tsx";
import { CHART_STATES } from "../kit/chart.bench.tsx";
import { CHOICE_STATES } from "../kit/choice.bench.tsx";
import { COMMAND_STATES } from "../kit/command.bench.tsx";
import { COMPOSER_STATES } from "../kit/composer.bench.tsx";
import { COMMAND_LIST_STATES } from "../kit/command-list.bench.tsx";
import { DATA_STATES } from "../kit/data-state.bench.tsx";
import { DIAGRAM_STATES } from "../kit/diagram.bench.tsx";
import { DISCLOSURE_STATES } from "../kit/disclosure.bench.tsx";
import { FACTS_STATES } from "../kit/facts.bench.tsx";
import { FIELD_STATES } from "../kit/field.bench.tsx";
import { HEATMAP_STATES } from "../kit/heatmap.bench.tsx";
import { MEASURE_PARTS_STATES } from "../kit/measure-parts.bench.tsx";
import { FILTER_STATES } from "../kit/filter.bench.tsx";
import {
  CASE_LIST_STATES,
  PAGE_HEAD_STATES,
  SIDE_LISTS_STATES,
} from "../kit/case-parts.bench.tsx";
import { FIRST_USE_STATES } from "../kit/first-use.bench.tsx";
import { INSPECTOR_STATES } from "../kit/inspector.bench.tsx";
import { KEY_VALUE_STATES } from "../kit/key-value.bench.tsx";
import {
  GRID_STATES,
  ROW_STATES,
  SPLIT_STATES,
  STACK_STATES,
} from "../kit/layout.bench.tsx";
import { LINK_STATES } from "../kit/link.bench.tsx";
import { LINK_LIST_STATES } from "../kit/link-list.bench.tsx";
import { LIST_BAR_STATES } from "../kit/list-bar.bench.tsx";
import { LONG_ROWS_STATES } from "../kit/long-rows.bench.tsx";
import { MENU_STATES } from "../kit/menu.bench.tsx";
import { METRICS_PARTS_STATES } from "../kit/metrics-parts.bench.tsx";
import { NAV_STATES } from "../kit/nav.bench.tsx";
import { DIALOG_STATES, POPOVER_STATES } from "../kit/overlay.bench.tsx";
import { PILL_STATES } from "../kit/pill.bench.tsx";
import { PROGRESS_STATES } from "../kit/progress.bench.tsx";
import { SCATTER_STATES } from "../kit/scatter.bench.tsx";
import { SELECT_STATES } from "../kit/select.bench.tsx";
import { STAT_STATES } from "../kit/stat.bench.tsx";
import { STAT_WORDS_STATES } from "../kit/stat-words.bench.tsx";
import { STATE_COUNTS_STATES } from "../kit/state-counts.bench.tsx";
import { STATE_TABS_STATES } from "../kit/state-tabs.bench.tsx";
import { TABLE_STATES } from "../kit/table.bench.tsx";
import { TABS_STATES } from "../kit/tabs.bench.tsx";
import { HEADING_STATES, TEXT_STATES } from "../kit/text.bench.tsx";
import { TIMELINE_STATES } from "../kit/timeline.bench.tsx";
import { TOAST_STATES } from "../kit/toast.bench.tsx";
import { TOOLTIP_STATES } from "../kit/tooltip.bench.tsx";
import { PAGE_SECTIONS, SHELL_STATES } from "../shell/shell.bench.tsx";
import { VIEW_STATES } from "../view/views.bench.tsx";
import type { BenchState, Surface } from "./bench.tsx";

interface BenchSection {
  readonly id: string;
  readonly title: string;
  readonly states: readonly BenchState[];
  /** The surfaces it is drawn on; the window and a card without it. */
  readonly on?: readonly Surface[];
  /** Each state in the width a control has in a form. */
  readonly narrow?: boolean;
}

/** For a control, which stands anywhere on a page. */
const EVERY: readonly Surface[] = ["window", "card", "sidebar", "canvas"];
const ANYWHERE = { on: EVERY, narrow: true };

export const SECTIONS: readonly BenchSection[] = [
  { id: "button", title: "Button", states: BUTTON_STATES, ...ANYWHERE },
  {
    id: "link-button",
    title: "Button in a line of text",
    states: LINK_BUTTON_STATES,
  },
  { id: "field", title: "Field", states: FIELD_STATES, narrow: true },
  { id: "select", title: "Select", states: SELECT_STATES, narrow: true },
  {
    id: "choice",
    title: "Switch, checkbox, radio",
    states: CHOICE_STATES,
    ...ANYWHERE,
  },
  { id: "filter", title: "Filter", states: FILTER_STATES },
  { id: "tabs", title: "Tabs", states: TABS_STATES, ...ANYWHERE },
  { id: "pill", title: "Badge and pills", states: PILL_STATES, ...ANYWHERE },
  { id: "tooltip", title: "Tooltip", states: TOOLTIP_STATES, on: EVERY },
  // The lightest and the darkest: more would not fit a window with each held open.
  {
    id: "popover",
    title: "Popover",
    states: POPOVER_STATES,
    on: ["window", "canvas"],
  },
  { id: "dialog", title: "Dialog", states: DIALOG_STATES, on: ["window"] },
  { id: "toast", title: "Toast", states: TOAST_STATES, on: ["window"] },
  { id: "nav", title: "Nav row", states: NAV_STATES, on: ["sidebar"] },
  { id: "menu", title: "Menu", states: MENU_STATES, on: ["window", "sidebar"] },
  {
    id: "command-list",
    title: "Command list",
    states: COMMAND_LIST_STATES,
    on: ["window"],
  },
  { id: "card", title: "Card and section", states: CARD_STATES, ...ANYWHERE },
  {
    id: "data-state",
    title: "States of data",
    states: DATA_STATES,
    narrow: true,
  },
  { id: "command", title: "Command", states: COMMAND_STATES, ...ANYWHERE },
  { id: "stack", title: "Stack", states: STACK_STATES },
  { id: "row", title: "Row", states: ROW_STATES },
  { id: "grid", title: "Grid", states: GRID_STATES },
  { id: "split", title: "Split", states: SPLIT_STATES },
  { id: "heading", title: "Heading", states: HEADING_STATES },
  { id: "text", title: "Text", states: TEXT_STATES },
  { id: "link", title: "Link", states: LINK_STATES },
  { id: "key-value", title: "KeyValue", states: KEY_VALUE_STATES },
  { id: "progress", title: "Progress", states: PROGRESS_STATES },
  { id: "stat", title: "Stat", states: STAT_STATES },
  { id: "table", title: "Table", states: TABLE_STATES },
  { id: "link-list", title: "LinkList", states: LINK_LIST_STATES },
  { id: "state-counts", title: "StateCounts", states: STATE_COUNTS_STATES },
  { id: "facts", title: "Facts", states: FACTS_STATES },
  { id: "banner", title: "Banner", states: BANNER_STATES },
  { id: "disclosure", title: "Disclosure", states: DISCLOSURE_STATES },
  { id: "page-head", title: "Page head", states: PAGE_HEAD_STATES },
  { id: "case-list", title: "CaseList", states: CASE_LIST_STATES },
  { id: "side-lists", title: "Lists beside", states: SIDE_LISTS_STATES },
  { id: "timeline", title: "Timeline", states: TIMELINE_STATES },
  { id: "chart", title: "Chart", states: CHART_STATES },
  { id: "scatter", title: "Scatter", states: SCATTER_STATES },
  { id: "heatmap", title: "Heatmap", states: HEATMAP_STATES },
  { id: "stat-words", title: "Stat with words", states: STAT_WORDS_STATES },
  {
    id: "measure-parts",
    title: "Parts of Scorers and Benchmarks",
    states: MEASURE_PARTS_STATES,
  },
  {
    id: "metrics-parts",
    title: "Metric parts",
    states: METRICS_PARTS_STATES,
    // Cards of a page: none of them stands in a card.
    on: ["window"],
  },
  { id: "composer", title: "Composer", states: COMPOSER_STATES },
  // Not a component: views as data, each drawn from its file.
  { id: "views", title: "Views", states: VIEW_STATES, on: ["window"] },
  // Not a component either: the frame around every page, each state on a page of its own.
  { id: "shell", title: "Shell", states: SHELL_STATES, on: ["window"] },
  // Each page that is built, in the frame.
  ...PAGE_SECTIONS,
  // The parts of a page that is one long list, which the Tasks page brought.
  { id: "state-tabs", title: "StateTabs", states: STATE_TABS_STATES },
  { id: "list-bar", title: "ListBar", states: LIST_BAR_STATES },
  { id: "long-rows", title: "LongRows", states: LONG_ROWS_STATES },
  { id: "first-use", title: "FirstUse", states: FIRST_USE_STATES },
  // The drawing of a blueprint and the panel beside it, which the Blueprint page brought.
  { id: "diagram", title: "Diagram", states: DIAGRAM_STATES, on: ["canvas"] },
  {
    id: "inspector",
    title: "Inspector",
    states: INSPECTOR_STATES,
    on: ["card", "canvas"],
  },
];
