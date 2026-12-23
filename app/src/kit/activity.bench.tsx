import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { useHeld } from "../workbench/bench.tsx";
import {
  Activity,
  ActivityChips,
  ActivityMore,
  ActivityNote,
  ActivityQuote,
  ActivityRow,
  ActivityRows,
  ActivityShows,
  ActivityText,
  RowButton,
  ShowButton,
} from "./activity.tsx";
import { Switch } from "./choice.tsx";
import { Choices } from "./choices.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const CHIPS = [
  { value: "all", label: "All", count: 24 },
  { value: "turns", label: "Agent turns", count: 6 },
  { value: "checks", label: "Checks", count: 3 },
  { value: "gates", label: "Gates", count: 0 },
  { value: "other", label: "Other", count: 5 },
];

const nothing = () => {};

const actions = (of: string) => (
  <>
    <RowButton text="Copy link" of={of} onClick={nothing} />
    <RowButton text="View JSON" of={of} pressed={false} onClick={nothing} />
  </>
);

const rows = (surface: string) => (
  <ActivityRows label={`Events, on ${surface}`}>
    <ActivityRow
      id={`${surface}-e1`}
      time="09:46:10"
      icon="implement"
      tone="stage"
      hue="implement"
      words={[
        { text: "Stage" },
        { code: "implement" },
        { text: "entered · visit 1" },
      ]}
      actions={actions(`the event of 09:46:10, on ${surface}`)}
    />
    <ActivityRow
      id={`${surface}-e2`}
      time="09:49:30"
      icon="lock"
      tone="plain"
      words={[{ strong: "Denied" }, { code: "bash: npm install" }]}
      marked
    />
    <ActivityRow
      id={`${surface}-e3`}
      time="09:49:41"
      icon="worker"
      tone="plain"
      words={[{ strong: "Agent turn" }, { quiet: "· 27 tool calls · $0.35" }]}
    >
      <ActivityQuote text="Added a toggle to Settings behind the flag, off by default…" />
      <ActivityShows>
        <ShowButton
          text="Show prompt · 12 KB"
          shown={false}
          onClick={nothing}
        />
        <ShowButton text="Hide reply · 3 KB" shown onClick={nothing} />
      </ActivityShows>
      <ActivityText
        label={`Reply of the turn, on ${surface}`}
        text={"Added a toggle.\n<script>window.reached = true</script>"}
      />
    </ActivityRow>
    <ActivityRow
      id={`${surface}-e4`}
      time="09:55:02"
      icon="cross"
      tone="fail"
      words={[
        { code: "npm test" },
        { fail: "failed" },
        { quiet: "· exit 1 · 41s" },
      ]}
    />
    <ActivityRow
      id={`${surface}-e5`}
      time="09:58:47"
      icon="check"
      tone="ok"
      words={[{ code: "npm test" }, { ok: "passed" }, { quiet: "· 44s" }]}
    />
    <ActivityRow
      id={`${surface}-e6`}
      time="10:07:02"
      tone="unknown"
      words={[
        { code: "x-review-bot.sampled" },
        { quiet: "· unknown event kind, shown as sent" },
      ]}
    >
      <ActivityText
        label={`The event of 10:07:02 as sent, on ${surface}`}
        text={'{\n "sample": 0.2\n}'}
      />
    </ActivityRow>
    <ActivityRow
      id={`${surface}-e7`}
      time="10:07:15"
      icon="stage"
      tone="plain"
      from="plugin"
      words={[{ text: UNBROKEN }, { quiet: LONG }]}
      actions={actions(`the event of 10:07:15, on ${surface}`)}
    />
  </ActivityRows>
);

function Whole(props: {
  name: string;
  surface: string;
  chip: string;
  off?: boolean;
  children?: ReturnType<BenchState["draw"]>;
}) {
  const [chip, setChip] = useHeld(props.chip);
  const [scope, setScope] = useHeld(props.off ? "task" : "visit");
  const [runtime, setRuntime] = useHeld(props.off === true);
  return (
    <Activity
      title="Activity"
      label={`Activity, ${props.name}, on ${props.surface}`}
      count="26 events in this visit"
      control={
        <Switch
          label="Runtime steps"
          checked={runtime}
          disabled={props.off === true}
          onChange={(event) => setRuntime(event.currentTarget.checked)}
        />
      }
      scope={
        <Choices
          label={`Whose events are listed: ${props.name}, on ${props.surface}`}
          look="segments"
          value={scope}
          onChange={setScope}
          items={[
            { value: "visit", label: "This visit of implement" },
            { value: "task", label: "All events of this task" },
          ]}
        />
      }
      chips={
        <ActivityChips
          label={`The kinds of event that are listed: ${props.name}, on ${props.surface}`}
          chips={CHIPS}
          value={chip}
          onChange={setChip}
          notBuilt={props.off === true}
        />
      }
      foot={
        <ActivityMore
          text="Showing 7 of 86 events"
          more="Show 79 more"
          onMore={nothing}
        />
      }
    >
      {props.children ?? rows(`${props.surface}-${props.name}`)}
    </Activity>
  );
}

const STATES: readonly BenchState[] = [
  {
    name: "activity",
    draw: (surface) => <Whole name="all" surface={surface} chip="all" />,
  },
  {
    name: "narrowed to nothing",
    draw: (surface) => (
      <Whole name="narrowed" surface={surface} chip="gates">
        <ActivityNote text="No gate event in this visit." />
      </Whole>
    ),
  },
  {
    name: "kinds switched off",
    draw: (surface) => <Whole name="off" surface={surface} chip="all" off />,
  },
  {
    name: "the foot: reading, and all read",
    draw: () => (
      <>
        <ActivityMore
          text="Showing 100 of 260 events"
          more="Show 100 more"
          busy
        />
        <ActivityMore text="Showing 24 of 24 events" />
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "activity", title: "Activity", states: STATES },
];
