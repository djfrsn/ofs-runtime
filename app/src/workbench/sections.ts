/**
 * The sections of the workbench that draw a component, each from a file beside the component
 * (`*.bench.tsx`). A new component adds its import and its line. `/workbench?part=<id>` draws one
 * section.
 */
import { CHART_STATES } from "../kit/chart.bench.tsx";
import { FILTER_STATES } from "../kit/filter.bench.tsx";
import { KEY_VALUE_STATES } from "../kit/key-value.bench.tsx";
import {
  GRID_STATES,
  ROW_STATES,
  SPLIT_STATES,
  STACK_STATES,
} from "../kit/layout.bench.tsx";
import { LINK_STATES } from "../kit/link.bench.tsx";
import { PROGRESS_STATES } from "../kit/progress.bench.tsx";
import { STAT_STATES } from "../kit/stat.bench.tsx";
import { TABLE_STATES } from "../kit/table.bench.tsx";
import { HEADING_STATES, TEXT_STATES } from "../kit/text.bench.tsx";
import { TIMELINE_STATES } from "../kit/timeline.bench.tsx";
import type { BenchState } from "./bench.tsx";

export interface BenchSection {
  readonly id: string;
  readonly title: string;
  readonly states: readonly BenchState[];
}

export const SECTIONS: readonly BenchSection[] = [
  { id: "stack", title: "Stack", states: STACK_STATES },
  { id: "row", title: "Row", states: ROW_STATES },
  { id: "grid", title: "Grid", states: GRID_STATES },
  { id: "split", title: "Split", states: SPLIT_STATES },
  { id: "heading", title: "Heading", states: HEADING_STATES },
  { id: "text", title: "Text", states: TEXT_STATES },
  { id: "key-value", title: "KeyValue", states: KEY_VALUE_STATES },
  { id: "progress", title: "Progress", states: PROGRESS_STATES },
  { id: "link", title: "Link", states: LINK_STATES },
  { id: "stat", title: "Stat", states: STAT_STATES },
  { id: "table", title: "Table", states: TABLE_STATES },
  { id: "timeline", title: "Timeline", states: TIMELINE_STATES },
  { id: "chart", title: "Chart", states: CHART_STATES },
  { id: "filter", title: "Filter", states: FILTER_STATES },
];
