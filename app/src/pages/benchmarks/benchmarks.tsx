/**
 * Benchmarks: the runs of this factory's suites, and the suites as its files declare them.
 * `?run=<id>` opens what one run found. It reads and changes nothing: a run is started in a
 * terminal, and the page shows the command.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Section } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { KeyValue } from "../../kit/key-value.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { CountPill } from "../../kit/pill.tsx";
import type { Column, TableRow } from "../../kit/table-order.ts";
import { Table } from "../../kit/table.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Text } from "../../kit/text.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { secondsBetween } from "./figures.ts";
import {
  type BenchmarksData,
  benchmarksQuery,
  type RunRowData,
  type SuiteData,
} from "./reads.ts";
import { RunResult } from "./run.tsx";
import { placeOf, useSearch } from "./search.ts";

/** Laid out and not shown while the real one loads, so that each part holds a place. */
const PLACEHOLDER: BenchmarksData = {
  now: "",
  runs: ["first", "second", "third"].map((runId) => ({
    factory: { id: "" },
    runId,
    suite: "suite",
    configurations: 0,
    tasks: 0,
    trials: 0,
  })),
  suites: [],
  run: undefined,
  runProblem: undefined,
};

/** The line under the page's title. */
export const about =
  "Suites that run every configuration against the same tasks, and what each run found.";

/** What stands beside the page's title. */
export const Action = () => (
  <Popover
    title="Run a suite"
    trigger={
      <Button look="primary" size="large">
        Run a suite
      </Button>
    }
  >
    <Text text="In your terminal, with the name of a suite. It runs each configuration on each task in a clean worktree, and appears here when it has ended." />
    <Command command="ofs bench <suite>" />
  </Popover>
);

const number = (value: number | null | undefined, unit?: string) =>
  unit === undefined
    ? ({ type: "number", value: value ?? null } as const)
    : ({ type: "number", value: value ?? null, unit } as const);

const text = (words: string) => ({ type: "text", text: words }) as const;

/**
 * Columns for the tasks and the configurations are left off: with them the table is wider than
 * the page at the width the design is drawn at. The result of a run counts both.
 */
const RUNS: readonly Column[] = [
  { id: "run", label: "Run", type: "link", size: "medium" },
  { id: "suite", label: "Suite", type: "text" },
  { id: "state", label: "Report", type: "status", size: "small" },
  { id: "started", label: "Started", type: "time", size: "medium" },
  { id: "time", label: "Run time", type: "number", size: "small" },
  { id: "cost", label: "Cost", type: "number", size: "small" },
];

/** Minutes to one decimal, of seconds. */
const minutesOf = (seconds: number | null) =>
  seconds === null ? null : Math.round(seconds / 6) / 10;

const runRow = (factory: string, row: RunRowData): TableRow => ({
  id: row.runId,
  cells: {
    run: {
      type: "link",
      text: row.runId,
      to: placeOf(factory, "benchmarks", { run: row.runId }),
    },
    suite: text(row.suite),
    // A run is listed once its report is written: one that is running or was stopped is not here.
    state:
      row.problem === undefined
        ? { type: "status", tone: "good", word: "Written" }
        : { type: "status", tone: "bad", word: "Broken" },
    started: { type: "time", at: row.startedAt ?? null },
    time: number(minutesOf(secondsBetween(row.startedAt, row.endedAt)), "min"),
    cost: number(row.costUsd, "USD"),
  },
});

function Runs(props: {
  readonly factory: string;
  readonly runs: readonly RunRowData[];
}) {
  const { factory, runs } = props;
  if (runs.length === 0)
    return (
      <Empty
        what="No benchmark has run in this factory yet."
        next="A suite runs every configuration against the same tasks in a clean worktree, and each task's own checks decide a trial."
        action={<Command command="ofs bench <suite>" />}
      />
    );
  return (
    <Section
      title="Runs"
      look="list"
      beside={<CountPill count={runs.length} label="runs" />}
      action={<Facts look="note">newest first</Facts>}
    >
      <Table
        label="Benchmark runs"
        columns={RUNS}
        rows={runs.map((row) => runRow(factory, row))}
        pageSize={20}
      />
    </Section>
  );
}

const CONFIGURATIONS: readonly Column[] = [
  { id: "name", label: "Configuration", type: "text", size: "medium" },
  { id: "overrides", label: "What it overrides", type: "text" },
];

const TASKS: readonly Column[] = [
  { id: "slug", label: "Task", type: "text", size: "medium" },
  { id: "title", label: "What it asks", type: "text" },
  { id: "checks", label: "Checks", type: "number", size: "small" },
  { id: "from", label: "Starts from", type: "text" },
];

/** `owner/name @ 3f2a9c1`; a task with no repository starts from an empty folder. */
const startOf = (refs: SuiteData["tasks"][number]["refs"]) =>
  refs.length === 0
    ? "an empty folder"
    : refs
        .map(({ repository, commit }) => `${repository} @ ${commit}`)
        .join(", ");

const Suite = ({ suite }: { readonly suite: SuiteData }) => (
  <Section
    title={suite.name}
    look="thing"
    under={
      <Facts look="mono">
        <Fact label={suite.slug} />
        <Fact label={`measures ${suite.target}`} />
      </Facts>
    }
  >
    <Stack>
      <Text text={suite.description ?? ""} />
      <KeyValue
        pairs={[
          { label: "Judge's model", value: text(suite.judgeModel ?? "") },
        ]}
      />
      <Table
        label={`Configurations of ${suite.name}`}
        columns={CONFIGURATIONS}
        rows={suite.configurations.map(({ name, overrides }) => ({
          id: name,
          cells: { name: text(name), overrides: text(overrides) },
        }))}
        empty="This suite declares no configuration"
      />
      <Table
        label={`Tasks of ${suite.name}`}
        columns={TASKS}
        rows={suite.tasks.map(({ slug, title, checks, refs }) => ({
          id: slug,
          cells: {
            slug: text(slug),
            title: text(title),
            checks: number(checks),
            from: text(startOf(refs)),
          },
        }))}
        empty="This suite lists no task"
      />
      <Command command={suite.command} />
    </Stack>
  </Section>
);

function Suites({ suites }: { readonly suites: BenchmarksData["suites"] }) {
  if (suites === undefined)
    return (
      <Empty
        what="The factory's files could not be read, so its suites are not shown."
        next="The Blueprint says what is wrong with the files. The runs that ended are still listed."
      />
    );
  if (suites.length === 0)
    return (
      <Empty
        what="This factory declares no benchmark suite."
        next="A suite is a folder of the factory, benchmarks/<name>/, with a suite.yaml and its tasks."
      />
    );
  return (
    <Stack>
      {suites.map((suite) => (
        <Suite key={suite.slug} suite={suite} />
      ))}
    </Stack>
  );
}

function Lists(props: {
  readonly factory: string;
  readonly data: BenchmarksData;
}) {
  const { factory, data } = props;
  const [tab, setTab] = useState("runs");
  return (
    <Tabs
      label="Parts of the benchmarks"
      value={tab}
      onChange={setTab}
      items={[
        {
          value: "runs",
          label: "Runs",
          content: <Runs factory={factory} runs={data.runs} />,
        },
        {
          value: "suites",
          label: "Suites",
          content: <Suites suites={data.suites} />,
        },
      ]}
    />
  );
}

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const asked = useSearch().get("run");
  const query = useQuery(benchmarksQuery(ask, factory, asked));
  const { data: known, isError, dataUpdatedAt } = query;
  if (known === undefined && isError)
    return (
      <Unavailable
        what="The server's answer about the benchmarks cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui --next" />}
      />
    );
  if (known === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the benchmarks" }}>
        <Lists factory={factory} data={PLACEHOLDER} />
      </Content>
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      {asked === null ? (
        <Lists factory={factory} data={known} />
      ) : (
        <RunResult factory={factory} asked={asked} data={known} />
      )}
    </Content>
  );
}
