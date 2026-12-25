import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Icon } from "./icon.tsx";
import {
  FilterMenu,
  FilterSwitch,
  ListBar,
  ListPage,
  PageActions,
  SearchField,
  Segments,
} from "./list-bar.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { StateTabs } from "./state-tabs.tsx";

const STAGES = [
  { value: "", label: "All" },
  { value: "spec", label: "spec" },
  { value: "implement", label: "implement" },
  { value: UNBROKEN, label: UNBROKEN },
];

const VIEWS = [
  { value: "list", label: "List", icon: "list" },
  { value: "board", label: "Board", icon: "dashboard" },
] as const;

function Bar(props: {
  readonly stage?: string;
  readonly text?: string;
  readonly note?: string;
  readonly finished?: boolean;
}) {
  const [text, setText] = useHeld(props.text ?? "");
  const [stage, setStage] = useHeld(props.stage ?? "");
  const [view, setView] = useHeld("list");
  const [finished, setFinished] = useHeld(props.finished ?? false);
  return (
    <ListBar
      note={props.note ?? ""}
      end={
        <Segments label="View" items={VIEWS} value={view} onChange={setView} />
      }
    >
      <SearchField label="Search tasks" value={text} onChange={setText} />
      <FilterMenu
        label="Stage"
        choices={STAGES}
        value={stage}
        onChoose={setStage}
      />
      <FilterMenu
        label="Worker"
        choices={STAGES}
        value=""
        onChoose={setStage}
        notBuilt
      />
      {props.finished !== undefined && (
        <FilterSwitch
          label="Show finished tasks"
          checked={finished}
          onChange={setFinished}
        />
      )}
    </ListBar>
  );
}

const Actions = () => (
  <PageActions>
    <Button aria-disabled>
      <Icon name="clock" />
      Gate history
    </Button>
    <Button look="primary">
      <Icon name="add" />
      New task
    </Button>
  </PageActions>
);

const Whole = (props: { readonly head?: boolean }) => (
  <ListPage
    head={props.head === true ? "The page's own head." : undefined}
    tabs={
      <StateTabs
        label="Tasks by state"
        tabs={[
          { value: "all", label: "All tasks" },
          { value: "running", label: "Running", count: 2 },
        ]}
        value="all"
        onChange={() => {}}
      />
    }
    bar={<Bar />}
  >
    The list.
  </ListPage>
);

const LIST_BAR_STATES: readonly BenchState[] = [
  ...touched("bar", () => <Bar />),
  { name: "bar, narrowed", draw: () => <Bar stage="spec" text="checkout" /> },
  {
    name: "bar, with a note",
    draw: () => <Bar note="2 changes are shown when you move away" />,
  },
  ...touched("bar, a switch that is off", () => <Bar finished={false} />),
  { name: "bar, a switch that is on", draw: () => <Bar finished /> },
  {
    name: "bar, long text",
    draw: () => <Bar stage={UNBROKEN} text={LONG} note={LONG} />,
  },
  ...touched("buttons beside a title", () => <Actions />),
  { name: "tabs, bar and list of a page", draw: () => <Whole /> },
  {
    name: "under a head of the page's own",
    draw: () => <Whole head />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "list-bar", title: "ListBar", order: 450, states: LIST_BAR_STATES },
];
