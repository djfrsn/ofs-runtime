/** On the tab Completed: who finished the tasks, the factory or a person, and the choice of one. */
import { Segments } from "../../kit/list-bar.tsx";
import { FINISHERS, type Finisher } from "./filters.ts";

const LABELS = {
  all: "All",
  factory: "By the factory",
  hand: "Finished by hand",
} satisfies Record<Finisher, string>;

export const HAND_NOTE =
  "Finished by hand: a person landed the work. It counts as finished, with help.";

export const Finishers = (props: {
  readonly counts: Readonly<Record<Finisher, number>>;
  readonly value: Finisher;
  readonly onChoose: (by: Finisher) => void;
}) => (
  <Segments
    label="Finished by"
    items={FINISHERS.map((value) => ({
      value,
      label: LABELS[value],
      count: props.counts[value],
    }))}
    value={props.value}
    onChange={(chosen) =>
      props.onChoose(FINISHERS.find((id) => id === chosen) ?? "all")
    }
  />
);
