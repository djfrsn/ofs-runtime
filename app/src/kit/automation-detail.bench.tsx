import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  FactRows,
  Limits,
  MonoChip,
  PollItems,
  PollNumber,
  PollTable,
  RunnerNote,
} from "./automation-detail.tsx";
import { OutsideText } from "./automation-card.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const NUMBERS: readonly BenchState[] = [
  {
    name: "A number with a chip",
    draw: () => (
      <PollNumber
        label="Last poll"
        value="1m 40s ago"
        chip={{ text: "ok", tone: "ok" }}
      />
    ),
  },
  {
    name: "A number of some",
    draw: () => (
      <PollNumber label="Failed polls, last 24h" value="1" unit="of 288" />
    ),
  },
  {
    name: "No number, and why",
    draw: () => (
      <PollNumber
        label="Next poll in"
        value={null}
        note="Not polled: no runner"
      />
    ),
  },
  {
    name: "A failed one, long words",
    draw: () => (
      <PollNumber
        label={LONG}
        value="2m ago"
        chip={{ text: "failed", tone: "fail" }}
        note={`failed: ${UNBROKEN}`}
      />
    ),
  },
  {
    name: "Rows of a file",
    draw: () => (
      <FactRows
        rows={[
          { label: "Every", text: "5m" },
          { label: "Command", code: "node source/list.mjs --label ready" },
          {
            label: "Item key",
            mono: "key",
            text: "an item is new the first time its key shows up",
          },
          { label: LONG, code: UNBROKEN, text: LONG },
        ]}
      />
    ),
  },
  {
    name: "Limits, two of them not built",
    draw: () => (
      <>
        <MonoChip text="maxItems 2 · timeout 1m" />
        <Limits
          limits={[
            {
              label: "Most tasks one poll starts",
              value: "2",
              note: "maxItems in its file",
            },
            {
              label: "Parallel tasks",
              value: undefined,
              bar: { of: 2, full: 0 },
              note: "Not built yet",
              notBuilt: true,
            },
            {
              label: "Queued",
              value: undefined,
              bar: { of: 1, full: 0 },
              note: "Not built yet",
              notBuilt: true,
            },
            {
              label: LONG,
              value: "2 of 2",
              bar: { of: 2, full: 2 },
              note: UNBROKEN,
            },
          ]}
        />
      </>
    ),
  },
  {
    name: "The runner, running and not",
    draw: () => (
      <>
        <RunnerNote
          on
          title="Fires only while the runner runs."
          text="Polls missed while it is off are not made up. The first poll after it starts sees anything new."
        />
        <RunnerNote on={false} title={LONG} text={UNBROKEN} />
      </>
    ),
  },
];

const ITEMS: readonly BenchState[] = [
  {
    name: "Items of a poll",
    draw: () => (
      <PollItems
        empty="It has not polled yet"
        items={[
          {
            id: "#88",
            title: "Export drops footnotes in nested lists",
            under: "Started t-88 · running",
            state: "Task started",
            tone: "run",
            to: "/storefront/tasks/t-88",
          },
          {
            id: "#85",
            title: "No task",
            under: "no slot is free",
            state: "Refused",
          },
          { id: UNBROKEN, title: LONG, under: LONG, state: "Held" },
        ]}
      />
    ),
  },
  {
    name: "No item",
    draw: () => <PollItems empty="It has not polled yet" items={[]} />,
  },
  {
    name: "Polls",
    draw: () => (
      <PollTable
        label="Polls"
        empty="It has not polled yet"
        foot={<span>Show older polls</span>}
        rows={[
          {
            id: "a",
            time: "14:45",
            exit: "exit 0",
            failed: false,
            items: 3,
            fresh: 0,
          },
          {
            id: "b",
            time: "14:40",
            exit: "exit 0",
            failed: false,
            items: 3,
            fresh: 1,
            started: { text: "1 task · #88", to: "/storefront/tasks/t-88" },
            more: <OutsideText label="What it said" text="started #88" />,
          },
          {
            id: "c",
            time: "14:30",
            exit: "exit 1",
            failed: true,
            after: "rate limited",
            under: "Nothing started; it polls again at its next time",
            items: undefined,
            fresh: undefined,
            more: <OutsideText label="What it said" text={UNBROKEN} />,
          },
          {
            id: "d",
            time: "Dec 13 09:05",
            exit: "no exit",
            failed: true,
            after: LONG,
            under: UNBROKEN,
            items: undefined,
            fresh: undefined,
            started: { text: LONG },
          },
        ]}
      />
    ),
  },
  {
    name: "Starts of one task",
    draw: () => (
      <PollTable
        label="Starts"
        empty="It has not started a task yet"
        starts
        rows={[
          {
            id: "a",
            time: "09:00",
            exit: "started",
            failed: false,
            after: "asked for by sam",
            items: undefined,
            fresh: undefined,
            started: { text: "Tidy the docs", to: "/storefront/tasks/t-91" },
          },
          {
            id: "b",
            time: "Dec 13 09:00",
            exit: "failed",
            failed: true,
            after: LONG,
            under: "Nothing started; it starts again at its next time",
            items: undefined,
            fresh: undefined,
          },
        ]}
      />
    ),
  },
  {
    name: "No poll",
    draw: () => (
      <PollTable label="No polls" empty="It has not polled yet" rows={[]} />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "automation-detail",
    title: "One automation: numbers, rows of its file, limits",
    states: NUMBERS,
    on: ["window", "card"],
  },
  {
    id: "poll-table",
    title: "Polls and their items",
    states: ITEMS,
    on: ["card"],
  },
];
