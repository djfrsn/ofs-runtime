import {
  type BenchSection,
  type BenchState,
  useHeld,
} from "../workbench/bench.tsx";
import {
  ElapsedSection,
  StageTime,
  type TimeKind,
  type TimePart,
} from "./elapsed.tsx";
import { SideCard } from "./record.tsx";
import { AttemptLine } from "./attempt-line.tsx";
import { StageList, StageWorkers } from "./stage-list.tsx";
import { type FallRow, FallStrip, Waterfall } from "./waterfall.tsx";

const part = (kind: TimeKind, name: string, seconds: number): TimePart => ({
  kind,
  name,
  seconds,
});

const CHECKS = part("checks", "Checks", 2297);
const COMMANDS = part("commands", "Commands", 1273);
const THINKING = part("thinking", "Thinking", 925);
const AGENT = part("agent", "Agent, not split", 610);
const MACHINE = part("machine-wait", "Machine wait", 1183);
const FORGE = part("forge-wait", "GitHub wait", 1630);
const APPROVAL = part("approval", "Approval", 463);
const SETUP = part("setup", "Setup", 39);

const WORK = [CHECKS, COMMANDS, THINKING, AGENT];
const WAITING = [FORGE, MACHINE, APPROVAL];
const ALL = [...WORK, MACHINE, FORGE, APPROVAL, SETUP];

const sum = (parts: readonly TimePart[]) =>
  parts.reduce((all, { seconds }) => all + seconds, 0);

/** The section in a card, whose areas are chosen and let go of as on a page. */
function Section(props: {
  readonly name: string;
  readonly open?: boolean;
  readonly chosen?: TimeKind;
}) {
  const [open, setOpen] = useHeld(props.open === true);
  const [chosen, setChosen] = useHeld<TimeKind | undefined>(props.chosen);
  return (
    <SideCard title={props.name}>
      <ElapsedSection
        seconds={sum(ALL)}
        parts={ALL}
        groups={[
          { name: "Work", seconds: sum(WORK), parts: WORK },
          { name: "Waiting", seconds: sum(WAITING), parts: WAITING },
        ]}
        alone={[SETUP]}
        times={[
          { name: "Started", text: "Dec 22, 8:52 AM" },
          { name: "Finished", text: "Dec 22, 11:12 AM" },
        ]}
        longest={{
          stage: "implement",
          seconds: 5052,
          onPress: () => setOpen(false),
        }}
        open={open}
        onTurn={() => setOpen(!open)}
        chosen={chosen}
        onChoose={(kind) => setChosen(kind === chosen ? undefined : kind)}
      />
    </SideCard>
  );
}

const TICKS = [
  { at: 0, text: "0" },
  { at: 30, text: "30m" },
  { at: 60, text: "1h" },
];

const nothing = () => {};

/** Checks alone, or every kind, of the same three stages. */
const rowsOf = (alone: boolean): FallRow[] => [
  {
    id: "1",
    stage: "implement",
    end: "done",
    seconds: alone ? 1721 : 4183,
    says: alone ? undefined : "Checks 28m 41s, Commands 41m 2s",
    pieces: alone
      ? [
          { kind: "rest", from: 0, width: 50 },
          { kind: "checks", from: 20, width: 12 },
        ]
      : [
          { kind: "commands", from: 0, width: 20 },
          { kind: "checks", from: 20, width: 12 },
          { kind: "machine-wait", from: 32, width: 18 },
        ],
    cuts: [],
    open: true,
    onTurn: nothing,
    attempts: [
      {
        attempt: 1,
        end: "fail",
        seconds: 504,
        pieces: [{ kind: "checks", from: 20, width: 12 }],
        cuts: [],
      },
      {
        attempt: 2,
        end: "done",
        seconds: 1217,
        pieces: [
          { kind: alone ? "rest" : "machine-wait", from: 32, width: 18 },
        ],
        cuts: [],
      },
    ],
  },
  {
    id: "2",
    stage: "ship",
    visit: 2,
    end: "wait",
    seconds: alone ? 12 : 31_671,
    says: alone ? undefined : "Approval 8h 47m 51s",
    pieces: [{ kind: alone ? "rest" : "approval", from: 50, width: 40 }],
    cuts: [70],
    open: false,
    onTurn: nothing,
    attempts: [],
  },
  {
    id: "3",
    stage: "land",
    end: "stopped",
    seconds: 8,
    says: alone ? undefined : "Thinking 8s",
    pieces: [
      { kind: alone ? "checks" : "thinking", from: 95, width: 0, mark: true },
    ],
    cuts: [],
    open: false,
    onTurn: nothing,
    attempts: [],
  },
];

const STATES: readonly BenchState[] = [
  {
    name: "section, closed",
    draw: (on) => <Section name={`Closed, on ${on}`} />,
  },
  {
    name: "section, open",
    draw: (on) => <Section open name={`Open, on ${on}`} />,
  },
  {
    name: "section, one kind chosen",
    draw: (on) => <Section open chosen="checks" name={`Chosen, on ${on}`} />,
  },
  {
    name: "a stage that is open, and its attempts",
    draw: () => (
      <StageList label="What happened">
        <StageTime label="Time of Implement" parts={ALL} longest={ALL} />
        <StageWorkers label="Attempts of Implement">
          <AttemptLine
            attempt={1}
            end="fail"
            words="Check failed"
            took="22m 19s"
            spent={{ parts: WORK, longest: WORK, share: 60 }}
          />
          <AttemptLine
            attempt={2}
            end="done"
            words="Accepted"
            took="26m 35s"
            spent={{ parts: ALL, longest: ALL, share: 100 }}
          />
        </StageWorkers>
      </StageList>
    ),
  },
  {
    name: "waterfall, one kind",
    draw: (on) => (
      <>
        <FallStrip
          id={`strip-one-${on}`}
          {...CHECKS}
          closes="Show all areas"
          onClose={nothing}
        />
        <Waterfall
          label="Checks of each stage"
          ticks={TICKS}
          rows={rowsOf(true)}
          rest={{ text: "11 other stages", onPress: nothing }}
        />
      </>
    ),
  },
  {
    name: "waterfall, all kinds",
    draw: (on) => (
      <>
        <FallStrip
          id={`strip-all-${on}`}
          name="Elapsed time"
          seconds={sum(ALL)}
          closes="Close"
          onClose={nothing}
        />
        <Waterfall
          label="Elapsed time of each stage"
          ticks={TICKS}
          rows={rowsOf(false)}
          rest={{ text: "3 stages under 2s", seconds: 2 }}
        />
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "elapsed", title: "Elapsed time", states: STATES },
];
