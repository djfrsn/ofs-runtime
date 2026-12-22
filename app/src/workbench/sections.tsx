/**
 * The components the workbench draws, each at `/workbench?section=<id>`. A section is a file beside
 * its component (`<component>.bench.tsx`); adding one adds its import and one line here. What a
 * section needs of React (a value it holds, a box to draw in) it takes from `states.tsx`: the
 * root's Knip reads a `*.bench.tsx` as the root's own file, and React is not the root's.
 */
import type { ComponentType } from "react";
import { ButtonBench } from "../kit/button.bench.tsx";
import { CardBench } from "../kit/card.bench.tsx";
import { ChoiceBench } from "../kit/choice.bench.tsx";
import { CommandBench } from "../kit/command.bench.tsx";
import { DataStateBench } from "../kit/data-state.bench.tsx";
import { FieldBench } from "../kit/field.bench.tsx";
import { DialogBench, PopoverBench } from "../kit/overlay.bench.tsx";
import { PillBench } from "../kit/pill.bench.tsx";
import { SelectBench } from "../kit/select.bench.tsx";
import { TabsBench } from "../kit/tabs.bench.tsx";
import { ToastBench } from "../kit/toast.bench.tsx";
import { TooltipBench } from "../kit/tooltip.bench.tsx";

interface BenchSection {
  readonly id: string;
  readonly title: string;
  readonly Draw: ComponentType;
}

export const SECTIONS: readonly BenchSection[] = [
  { id: "button", title: "Button", Draw: ButtonBench },
  { id: "field", title: "Field", Draw: FieldBench },
  { id: "select", title: "Select", Draw: SelectBench },
  { id: "choice", title: "Switch, checkbox, radio", Draw: ChoiceBench },
  { id: "tabs", title: "Tabs", Draw: TabsBench },
  { id: "pill", title: "Badge and pills", Draw: PillBench },
  { id: "tooltip", title: "Tooltip", Draw: TooltipBench },
  { id: "popover", title: "Popover", Draw: PopoverBench },
  { id: "dialog", title: "Dialog", Draw: DialogBench },
  { id: "toast", title: "Toast", Draw: ToastBench },
  { id: "card", title: "Card and section", Draw: CardBench },
  { id: "data-state", title: "States of data", Draw: DataStateBench },
  { id: "command", title: "Command", Draw: CommandBench },
];
