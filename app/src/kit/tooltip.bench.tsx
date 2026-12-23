import {
  type BenchState,
  type BenchSection,
  EVERY,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { LONG } from "./samples.ts";
import { Tooltip } from "./tooltip.tsx";

const TOOLTIP_STATES: readonly BenchState[] = [
  {
    name: "closed",
    draw: () => (
      <Tooltip text="Starts a new turn">
        <Button>Retry</Button>
      </Tooltip>
    ),
  },
  {
    name: "open",
    draw: () => (
      <div className="bench-room">
        <Tooltip text="Starts a new turn" open>
          <Button>Retry</Button>
        </Tooltip>
      </div>
    ),
  },
  {
    name: "open, long text",
    draw: () => (
      <div className="bench-room">
        <Tooltip text={LONG} open>
          <Button>Retry</Button>
        </Tooltip>
      </div>
    ),
  },
  {
    name: "open, beside its control",
    draw: () => (
      <Tooltip text="Starts a new turn" side="right" open>
        <Button>Retry</Button>
      </Tooltip>
    ),
  },
  {
    name: "no text",
    draw: () => (
      <Tooltip text="" open>
        <Button>Retry</Button>
      </Tooltip>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "tooltip",
    title: "Tooltip",
    order: 90,
    states: TOOLTIP_STATES,
    on: EVERY,
  },
];
