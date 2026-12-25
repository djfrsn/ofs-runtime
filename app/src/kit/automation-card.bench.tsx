import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  AutomationCard,
  EndRule,
  OffSwitch,
  OutsideText,
  RunnerLine,
} from "./automation-card.tsx";
import { Button } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { PlainPill } from "./record.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const end = (on: boolean) => (
  <>
    <Button look="ghost" size="small">
      <Icon name="play" />
      Run now
    </Button>
    <EndRule />
    <PlainPill text={on ? "On in its file" : "Off in its file"} />
  </>
);

const TILES = [
  ["sun", "A schedule that starts a task", "Schedule · weekdays"],
  ["bars", "A scoring pass", "Schedule · daily"],
  ["trophy", "A benchmark", "Schedule · weekly"],
  ["hook", "A hook", "Hook · push"],
  ["poll", "A poll", "Poll · every 5m"],
] as const;

const CARDS: readonly BenchState[] = [
  {
    name: "The five pictures, and a task the last poll started",
    draw: () => (
      <>
        {TILES.map(([tile, name, fires]) => (
          <AutomationCard
            key={tile}
            tile={tile}
            name={name}
            fires={fires}
            about="What it starts."
            facts={[
              { label: "Last task", value: "3m ago · 1 new · started #88" },
              { label: "Next", value: "In 2m" },
            ]}
            file={`automations/${tile}/automation.md`}
            end={end(tile !== "trophy")}
          />
        ))}
      </>
    ),
  },
  {
    name: "A poll that runs",
    draw: () => (
      <AutomationCard
        tile="poll"
        name="Issues labelled ready"
        to="/storefront/automations/issues"
        fires="Poll · every 5m"
        about="An issue of the tracker is labelled ready. Make the change it asks for."
        facts={[
          { label: "Last poll", value: "3m ago · 1 new · started 1" },
          { label: "Next", value: "In 2m" },
        ]}
        file="automations/issues/automation.md"
        end={end(true)}
      />
    ),
  },
  {
    name: "One that is off, asked for",
    draw: () => (
      <AutomationCard
        tile="sun"
        name="nightly"
        fires="Schedule · 0 23 * * *"
        about="Score a sample of the day's tasks."
        facts={[
          { label: "Last start", value: "Never" },
          { label: "Next", value: "Switched off in its file", tone: "warn" },
          {
            label: "Asked for",
            value: "10:41 by sam · nothing starts until a runner is on",
            tone: "warn",
          },
        ]}
        file="automations/nightly/automation.md"
        quiet
        end={end(false)}
      />
    ),
  },
  {
    name: "A failed poll, long words",
    draw: () => (
      <AutomationCard
        tile="poll"
        name={LONG}
        fires="Poll · */7 3-9 * * 1-5 UTC"
        about={UNBROKEN}
        facts={[
          {
            label: "Last poll",
            value: `2m ago · failed: ${LONG}`,
            tone: "fail",
          },
          { label: "Next", value: "In 5m" },
        ]}
        file={`automations/${UNBROKEN}/automation.md`}
        end={end(true)}
      />
    ),
  },
  {
    name: "No end",
    draw: () => (
      <AutomationCard
        tile="hook"
        name="pushed"
        fires="Hook · github push"
        about=""
        facts={[]}
        file="automations/pushed/automation.md"
      />
    ),
  },
];

const LINES: readonly BenchState[] = [
  {
    name: "The runner runs",
    draw: () => (
      <RunnerLine
        on
        title="Runner online"
        text="3 of 5 fire by themselves"
        note="Automations fire only while the runner is running."
      />
    ),
  },
  {
    name: "No runner",
    draw: () => (
      <RunnerLine
        on={false}
        title="Runner offline"
        text="none of 5 fires until it runs"
        note="Automations fire only while the runner is running."
      />
    ),
  },
  {
    name: "A switch that is off, on and off",
    draw: () => (
      <>
        <OffSwitch label="Activate on this machine" checked />
        <OffSwitch label="Activate on this machine" checked={false} />
      </>
    ),
  },
  {
    name: "A text from outside",
    draw: () => (
      <OutsideText
        label="The end of the command's output"
        text={`gh: API rate limit exceeded\n<b>not markup</b>\n${UNBROKEN}\n${`${LONG}\n`.repeat(12)}`}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "automation-card",
    title: "Automation card",
    states: CARDS,
    on: ["window"],
  },
  {
    id: "runner-line",
    title: "Runner line, off switch, outside text",
    states: LINES,
    on: ["window", "card"],
  },
];
