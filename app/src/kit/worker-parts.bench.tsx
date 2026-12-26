/** The parts of the list of workers and of the page of one worker. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { PageHead } from "./page-head.tsx";
import { Tabs } from "./tabs.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  ConfigNote,
  ConfigRows,
  Figures,
  RuleLine,
  RuleLines,
  StaffedRows,
  WayOn,
  WorkerColumns,
  WorkerHead,
  WorkerPill,
  WorkerTasks,
} from "./worker-card.tsx";
import {
  Explain,
  ExplainCard,
  PlainFacts,
  PlainLink,
  PlainMono,
  PlainOff,
  PlainQuiet,
  PlainTable,
  StageChips,
  WorkerName,
} from "./worker-parts.tsx";

const HERE = "/workbench?section=worker-parts";

const STAGES = [
  { name: "implement", icon: "implement", hue: "implement" },
  { name: "fix", icon: "implement", hue: "implement" },
  { name: "tests", icon: "stage", hue: "neutral" },
] as const;

const COLUMNS = [
  { label: "Worker" },
  { label: "Model" },
  { label: "Harness" },
  { label: "Stages" },
  { label: "Tasks (30d)", end: true },
  { label: "Quality", end: true },
  { label: "Cost / task", end: true },
];

const row = (name: string, about: string, model: string) => ({
  id: name,
  cells: [
    <WorkerName
      key="n"
      to={HERE}
      look={{ icon: "implementer" }}
      name={name}
      mark="Custom"
      about={about}
    />,
    <PlainMono key="m" text={model} />,
    <PlainMono key="h" text="made-up-harness" />,
    <StageChips key="s" stages={STAGES} none="Not on a stage yet" />,
    128,
    <PlainOff key="q" about={`Quality of ${name}`} />,
    "$1.10",
  ],
});

const table = (told: string, long: boolean) => (surface: string) => (
  <PlainTable
    label={`Workers, ${told}, on the ${surface}`}
    widths="workers"
    columns={COLUMNS}
    rows={[
      long
        ? row(UNBROKEN, LONG, UNBROKEN)
        : row("Implementer", "Makes the change", "made-up-large"),
      {
        id: "idle",
        cells: [
          <WorkerName
            key="n"
            to={HERE}
            look={{ icon: "worker" }}
            name="Release notes"
          />,
          <PlainMono key="m" text="made-up-small" />,
          <PlainMono key="h" text="made-up-harness" />,
          <StageChips key="s" stages={[]} none="Not on a stage yet" />,
          <PlainQuiet key="t" text="No data" />,
          <PlainOff key="q" about="Quality of Release notes" />,
          <PlainQuiet key="c" text="No data" />,
        ],
      },
      {
        id: "foreman",
        cells: [
          <WorkerName
            key="n"
            to={HERE}
            look={{ icon: "foreman" }}
            name="Foreman"
            about="Drives a task"
          />,
          <PlainMono key="m" text="made-up-small" />,
          <PlainMono key="h" text="made-up-harness" />,
          <PlainQuiet key="s" text="Whole task" small />,
          12,
          <PlainOff key="q" about="Quality of Foreman" />,
          "$0.21",
        ],
      },
    ]}
  />
);

const head = (name: string, about: string) => () => (
  <WorkerHead
    back={{ text: "Workers", to: HERE }}
    look={{ icon: "triage" }}
    name={name}
    about={about}
    action={<Button>Copy path</Button>}
  >
    <WorkerPill text="example/core/triage@1.0.0" mono tone="fill" />
    <WorkerPill text={`workers/${name}/worker.md`} mono />
    <WorkerPill text="Valid" />
    <WorkerPill text="1 warning" tone="warn" />
    <WorkerPill text="2 errors" tone="fail" />
  </WorkerHead>
);

const STATES: readonly BenchState[] = [
  {
    name: "Facts over a table",
    draw: () => (
      <PlainFacts
        facts="7 workers · 2 from a shared base"
        note="Definitions are read-only here."
      />
    ),
  },
  { name: "A table of workers", draw: table("at rest", false) },
  {
    name: "A table of workers, hover",
    force: "hover",
    draw: table("under the pointer", false),
  },
  { name: "A table of workers, long text", draw: table("long text", true) },
  {
    name: "A table of tasks",
    draw: (surface) => (
      <PlainTable
        label={`Tasks, on the ${surface}`}
        widths="tasks"
        columns={[
          { label: "Task" },
          { label: "Stage" },
          { label: "Attempts", end: true },
          { label: "Cost", end: true },
          { label: "Started", end: true },
        ]}
        rows={[
          {
            id: "1",
            cells: [
              <PlainLink
                key="t"
                to={HERE}
                of={{ text: "Add a gift message", ticket: "X-gift" }}
              />,
              <PlainMono key="s" text="implement" />,
              <PlainOff key="a" about="Attempts" />,
              "$1.84",
              "4m ago",
            ],
          },
          {
            id: "2",
            cells: [
              <PlainLink key="t" to={HERE} of={{ text: LONG }} />,
              <PlainMono key="s" text={UNBROKEN} />,
              <PlainOff key="a" about="Attempts" />,
              "–",
              "yesterday",
            ],
          },
        ]}
      />
    ),
  },
  {
    name: "Two kinds told apart",
    draw: () => (
      <Explain>
        <ExplainCard
          icon="blueprint"
          title="Blueprint stage"
          about="What happens at one step."
          points={["Procedure for the step", "Human gates"]}
        />
        <ExplainCard
          icon="worker"
          title="Worker"
          about={LONG}
          points={["Model and harness", LONG]}
        />
      </Explain>
    ),
  },
  {
    name: "The cards of a worker",
    draw: () => (
      <WorkerColumns
        side={
          <>
            <StaffedRows
              label="Staffed on"
              rows={[
                { ...STAGES[0], about: "Make the change", to: HERE },
                { ...STAGES[2], name: UNBROKEN, about: LONG, to: HERE },
              ]}
            />
            <Figures
              figures={[
                { label: "Quality", note: "" },
                {
                  label: "Cost",
                  value: "$1.10",
                  unit: "per task",
                  note: "Median, 128 tasks in 30 days",
                },
                { label: "Defects", note: "" },
              ]}
            />
            <WayOn text="All tasks" to={HERE} /> <WayOn text="View scorers" />
          </>
        }
      >
        <ConfigRows
          rows={[
            {
              label: "Model",
              value: (
                <>
                  <code>made-up-large</code>
                  <ConfigNote text=" · reasoning high" />
                </>
              ),
            },
            { label: "Runner", value: <PlainOff about="Runner" worded /> },
            { label: "Extends", value: <code>{UNBROKEN}</code> },
          ]}
        />
        <RuleLines>
          <RuleLine
            label="Allow"
            tone="allow"
            rules={["read, search", "edit · inside the workspace", UNBROKEN]}
            none="No rule allows"
          />
          <RuleLine
            label="Deny"
            tone="deny"
            rules={["execute · command /git push/"]}
            none="No rule refuses"
          />
          <RuleLine
            label="Deny"
            tone="deny"
            rules={[]}
            none="No rule refuses"
          />
        </RuleLines>
      </WorkerColumns>
    ),
  },
  {
    name: "Tasks of a worker",
    draw: () => (
      <WorkerTasks
        label="Recent tasks"
        tasks={[
          {
            id: "1",
            to: HERE,
            title: {
              text: "Add a gift message to the order",
              ticket: "X-gift",
            },
            mark: "waiting",
            word: "Waiting for you",
            stage: "implement",
            cost: "$1.84",
            age: "4m ago",
          },
          {
            id: "2",
            to: HERE,
            title: { text: "Round prices the same way" },
            mark: "running",
            word: "Running",
            stage: "fix",
            cost: "$0.92",
            age: "1h ago",
          },
          {
            id: "3",
            to: HERE,
            title: { text: LONG, ticket: UNBROKEN },
            mark: "failed",
            word: "Failed",
            stage: "tests",
            cost: "–",
            age: "yesterday",
          },
          {
            id: "4",
            to: HERE,
            title: { text: "Translate the receipt", standIn: true },
            mark: "done",
            word: "Completed",
            cost: "$0.77",
            age: "11h ago",
          },
        ]}
      />
    ),
  },
];

const nothing = () => {};

const views = () => (
  <Tabs
    look="page"
    of="place"
    label="Views of a worker"
    value="overview"
    onChange={nothing}
    items={[
      { value: "overview", label: "Overview", content: "What it is" },
      { value: "definition", label: "Definition", content: null },
      {
        value: "tasks",
        label: "Tasks",
        disabled: true,
        hint: "Not built yet",
        content: null,
      },
    ]}
  />
);

/** Alone and on the window only: a head is the first heading of its page. */
const HEAD_STATES: readonly BenchState[] = [
  {
    name: "The head of a list, its sentence as a lead",
    draw: () => (
      <PageHead
        title="Workers"
        about={`Agents configured to run work. ${LONG}`}
        lead
        action={<Button>New worker</Button>}
      />
    ),
  },
  { name: "The head of a worker", draw: head("Triage", "Reads a request") },
  { name: "The head of a worker, long text", draw: head(UNBROKEN, LONG) },
  { name: "The views of a worker, under its head", draw: views },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "worker-parts", title: "Worker parts", states: STATES },
  {
    id: "worker-head",
    title: "Worker head",
    states: HEAD_STATES,
    on: ["window"],
  },
];
