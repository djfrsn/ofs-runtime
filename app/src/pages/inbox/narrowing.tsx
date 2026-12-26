/** What narrows the answered gates of the Inbox, and what is said when that leaves none. */
import { Button } from "../../kit/button.tsx";
import { Empty } from "../../kit/data-state.tsx";
import { FilterMenu } from "../../kit/list-bar.tsx";
import {
  BYS,
  type By,
  type Filters,
  NO_FILTERS,
  narrowed,
  RANGES,
  type Range,
} from "./filters.ts";
import type { InboxData } from "./reads.ts";

const BY_LABELS = {
  person: "A person",
  delegate: "A delegate",
  script: "A script",
  unrecorded: "Not recorded",
} satisfies Record<By, string>;

const RANGE_LABELS = {
  "7": "Last 7 days",
  "30": "Last 30 days",
  "90": "Last 90 days",
  all: "All time",
} satisfies Record<Range, string>;

const ALL = { value: "", label: "All" };
const ANYONE = { value: "", label: "Anyone" };
const BY_CHOICES = [
  ANYONE,
  ...BYS.map((value) => ({ value, label: BY_LABELS[value] })),
];
const RANGE_CHOICES = RANGES.map((value) => ({
  value,
  label: RANGE_LABELS[value],
}));

/** A gate or an automation of a link that the factory no longer has is still shown as what is chosen. */
const withChosen = (
  choices: readonly { value: string; label: string }[],
  chosen: string,
) =>
  choices.some(({ value }) => value === chosen)
    ? choices
    : [...choices, { value: chosen, label: chosen.replace(/^by:/, "") }];

/** What narrows the answered gates, at the far end of the tabs' line. */
export function Narrowing(props: {
  readonly first: InboxData | undefined;
  readonly filters: Filters;
  readonly set: (change: Partial<Filters>) => void;
}) {
  const { first, filters, set } = props;
  const gates = (first?.answeredGates ?? []).map((value) => ({
    value,
    label: value,
  }));
  const starts = [
    { value: "manual", label: "Person" },
    { value: "agent", label: "Agent" },
    ...(first?.answeredStarts ?? []).map((name) => ({
      value: `by:${name}`,
      label: name,
    })),
  ];
  return (
    <>
      <FilterMenu
        label="Gate"
        choices={withChosen([ALL, ...gates], filters.gate)}
        value={filters.gate}
        onChoose={(gate) => set({ gate })}
      />
      <FilterMenu
        label="Answered by"
        choices={BY_CHOICES}
        value={filters.by}
        onChoose={(by) => set({ by: BYS.find((id) => id === by) ?? "" })}
      />
      <FilterMenu
        label="Started by"
        choices={withChosen([ANYONE, ...starts], filters.started)}
        value={filters.started}
        onChoose={(started) => set({ started })}
      />
      <FilterMenu
        label="Range"
        choices={RANGE_CHOICES}
        value={filters.range}
        onChoose={(range) =>
          set({ range: RANGES.find((id) => id === range) ?? NO_FILTERS.range })
        }
      />
    </>
  );
}

/** Why no answered gate is listed, and the way to more of them. */
export function NoAnswers(props: {
  readonly filters: Filters;
  readonly set: (change: Partial<Filters>) => void;
}) {
  const { filters, set } = props;
  if (narrowed(filters))
    return (
      <Empty
        what="No answered gate matches the filters."
        next="Narrow by less, or show every answered gate of the range."
        action={
          <Button onClick={() => set({ gate: "", by: "", started: "" })}>
            Clear the filters
          </Button>
        }
      />
    );
  if (filters.range !== "all")
    return (
      <Empty
        what={`No gate of this factory was answered in the ${RANGE_LABELS[filters.range].toLowerCase()}.`}
        next="A gate that is answered appears here by itself. Earlier answers are in a longer range."
        action={
          <Button onClick={() => set({ range: "all" })}>Show all time</Button>
        }
      />
    );
  return (
    <Empty
      what="No gate of this factory has been answered yet."
      next="A gate that is answered appears here by itself."
    />
  );
}
