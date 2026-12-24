import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { useHeld } from "../workbench/bench.tsx";
import {
  Activity,
  ActivityChips,
  ActivityNote,
  ActivityQuote,
  ActivityRow,
  ActivityRows,
  ActivityShows,
  ActivityText,
  RowButton,
  ShowButton,
} from "./activity.tsx";
import {
  CallsBefore,
  CallsLine,
  EndLink,
  HiddenMiddle,
  LatestButton,
  MiddleEnd,
  NowRow,
} from "./activity-live.tsx";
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
      tone="fail"
      words={[{ fail: "Denied" }, { text: " Run " }, { code: "npm install" }]}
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
      end={
        <EndLink
          text="Show output"
          of={`the check of 09:55:02, on ${surface}`}
          shown={false}
          onClick={nothing}
        />
      }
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

const COMMAND =
  "npx vitest run test/outline --reporter=dot 2>&1 | grep -aE 'Tests|Error:|expected' | cut -c1-600 | head -50\nls -l test-output/outline.html";

const HOLDS = [
  { text: "100 tool calls" },
  { text: "1 turn" },
  { text: "2 commits" },
  { text: "2 failed checks", fail: true },
  { text: "3 denied", fail: true },
];

function Call(props: { surface: string; time: string; open?: boolean }) {
  const [open, setOpen] = useHeld(props.open === true);
  return (
    <ActivityRow
      id={`${props.surface}-${props.time}`}
      time={props.time}
      icon="code"
      tone="plain"
      words={[{ text: "Run " }, { code: COMMAND }]}
      line={{ open, onOpen: setOpen, title: "Show the whole command" }}
      end="18s"
    />
  );
}

/** The middle, hidden or between its two ends, and the call that is under way after it. */
function Long(props: { surface: string; open: boolean; busy?: boolean }) {
  const [open, setOpen] = useHeld(props.open);
  const [calls, setCalls] = useHeld(true);
  const { surface } = props;
  return (
    <ActivityRows label={`Events around the middle, on ${surface}`}>
      <ActivityRow
        id={`${surface}-turn`}
        time="09:02:14"
        icon="worker"
        tone="stage"
        hue="implement"
        words={[
          { strong: "Agent turn 1" },
          { text: " · built the collapse toggle" },
        ]}
        end="38 tool calls · 7m 26s"
      />
      {open ? (
        <>
          <MiddleEnd end="top" onClose={() => setOpen(false)} />
          <CallsLine
            text="38 tool calls"
            of="in turn 1"
            open={false}
            onOpen={nothing}
          />
          <CallsLine
            text="41 tool calls"
            of="earlier in turn 3"
            open={calls}
            onOpen={setCalls}
          />
          {calls && (
            <>
              <CallsBefore text="Show 33 before these" onShow={nothing} />
              <Call surface={surface} time="09:22:44" open />
            </>
          )}
          <MiddleEnd end="bottom" onClose={() => setOpen(false)} />
        </>
      ) : (
        <HiddenMiddle
          text="Load 106 more"
          holds={HOLDS}
          busy={props.busy === true}
          onOpen={() => setOpen(true)}
        />
      )}
      <Call surface={surface} time="09:22:58" />
      <NowRow time="09:23:39" what="npm test" beside="15s" />
    </ActivityRows>
  );
}

function Whole(props: {
  name: string;
  surface: string;
  chip: string;
  live?: boolean;
  children?: ReturnType<BenchState["draw"]>;
}) {
  const [chip, setChip] = useHeld(props.chip);
  const [scope, setScope] = useHeld("visit");
  const [runtime, setRuntime] = useHeld(false);
  return (
    <Activity
      title="Activity"
      label={`Activity, ${props.name}, on ${props.surface}`}
      live={props.live === true}
      count={props.live ? "26 events so far" : "26 events in this visit"}
      control={
        <Switch
          label="Runtime steps"
          checked={runtime}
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
    name: "live, with the middle hidden",
    draw: (surface) => (
      <Whole name="live" surface={surface} chip="all" live>
        <Long surface={`${surface}-hidden`} open={false} />
      </Whole>
    ),
  },
  {
    name: "the middle being read",
    draw: (surface) => (
      <Long surface={`${surface}-reading`} open={false} busy />
    ),
  },
  {
    name: "the middle open, and new rows",
    draw: (surface) => (
      <>
        <Long surface={`${surface}-open`} open />
        <LatestButton text="Latest · 3 new" onClick={nothing} />
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "activity", title: "Activity", states: STATES },
];
