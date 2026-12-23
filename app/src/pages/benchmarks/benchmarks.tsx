/**
 * Benchmarks: one suite of this factory at a time, with its runs, its tasks and its
 * configurations. `?suite=<slug>` chooses the suite and `?run=<id>` opens what one run found. It
 * reads and changes nothing: a run is started in a terminal, and the page shows the command.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Card } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Facts } from "../../kit/facts.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Menu } from "../../kit/menu.tsx";
import { Popover } from "../../kit/overlay.tsx";
import type { Column, TableRow } from "../../kit/table-order.ts";
import { Table } from "../../kit/table.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Hint, Text } from "../../kit/text.tsx";
import { useServices } from "../../shell/services.ts";
import { Off } from "../measure/parts.tsx";
import { placeOf, useFactory, useGo, useSearch } from "../measure/search.ts";
import type { PageProps } from "../registry.ts";
import { durationWords, trialsCsv } from "./figures.ts";
import {
  type BenchmarksData,
  benchmarksQuery,
  type RunRowData,
  type SuiteData,
} from "./reads.ts";
import { download, RunResult } from "./run.tsx";

/** Laid out and not shown while the real one loads, so that each part holds a place. */
const PLACEHOLDER: BenchmarksData = {
  now: "",
  runs: ["first", "second", "third"].map((runId) => ({
    factory: { id: "" },
    runId,
    suite: "suite",
    suiteSlug: "suite",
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
  "Tasks pinned to commits, run through each configuration and decided by each task's own checks.";

const RunPopover = (props: {
  readonly word: string;
  readonly suite: string;
}) => (
  <Popover
    title={props.word === "Run" ? "Run this suite" : "Run the suite again"}
    trigger={
      <Button look="primary" size="large">
        <Icon name="play" />
        {props.word}
      </Button>
    }
  >
    <Text text="In your terminal. The run is listed here when it has ended." />
    <Command command={`ofs bench ${props.suite}`} />
  </Popover>
);

/** Beside the title of a run's result: the file of its trials, and the way to run it again. */
function ResultAction(props: {
  readonly factory: string;
  readonly asked: string;
}) {
  const { ask } = useServices();
  const { data } = useQuery(benchmarksQuery(ask, props.factory, props.asked));
  const run = data?.run;
  return (
    <Row gap="small">
      <Button
        look="ghost"
        size="large"
        disabled={run === undefined}
        onClick={() =>
          run !== undefined && download(`${run.runId}.csv`, trialsCsv(run))
        }
      >
        <Icon name="outside" />
        Export CSV
      </Button>
      <Off
        text="Open trials"
        about="opens the tasks of the trials"
        size="large"
        icon="outside"
      />
      <RunPopover word="Re-run" suite={run?.suite.slug ?? "<suite>"} />
    </Row>
  );
}

/** What stands beside the page's title. */
export function Action() {
  const factory = useFactory();
  const search = useSearch();
  const asked = search.get("run");
  if (asked !== null) return <ResultAction factory={factory} asked={asked} />;
  return <SuiteAction factory={factory} asked={search.get("suite")} />;
}

/** Beside the title of a suite: the command names the suite the page shows. */
function SuiteAction(props: {
  readonly factory: string;
  readonly asked: string | null;
}) {
  const { ask } = useServices();
  const { data } = useQuery(benchmarksQuery(ask, props.factory, null));
  const shown = data === undefined ? undefined : chosenOf(data, props.asked);
  return (
    <Row gap="small">
      <Off
        text="Edit suite"
        about="opens the suite's file"
        look="ghost"
        size="large"
      />
      <RunPopover word="Run" suite={shown?.slug ?? "<suite>"} />
    </Row>
  );
}

const number = (value: number | null | undefined, unit?: string) =>
  unit === undefined
    ? ({ type: "number", value: value ?? null } as const)
    : ({ type: "number", value: value ?? null, unit } as const);

const text = (words: string) => ({ type: "text", text: words }) as const;

const RUNS: readonly Column[] = [
  { id: "run", label: "Name", type: "link" },
  { id: "status", label: "Status", type: "status", size: "medium" },
  { id: "started", label: "Started", type: "time", size: "medium" },
  { id: "tasks", label: "Tasks", type: "number", size: "small" },
  { id: "configurations", label: "Configs", type: "number", size: "small" },
  { id: "time", label: "Run time", type: "text", size: "small" },
  { id: "cost", label: "Cost", type: "number", size: "small" },
];

const runRow = (factory: string, row: RunRowData): TableRow => ({
  id: row.runId,
  cells: {
    run: {
      type: "link",
      text: row.runId,
      to: placeOf(factory, "benchmarks", { run: row.runId }),
    },
    // A run is listed once its report is written: one that runs or was stopped is not here.
    status:
      row.problem === undefined
        ? { type: "status", tone: "good", word: "Succeeded" }
        : { type: "status", tone: "bad", word: "Failed" },
    started: { type: "time", at: row.startedAt ?? null },
    tasks: number(row.tasks),
    configurations: number(row.configurations),
    time: text(durationWords(row.startedAt, row.endedAt) ?? ""),
    cost: number(row.costUsd, "USD"),
  },
});

const TASKS: readonly Column[] = [
  { id: "task", label: "Task", type: "text" },
  { id: "slug", label: "Name", type: "text", size: "medium" },
  { id: "pinned", label: "Pinned to", type: "text" },
  { id: "proof", label: "Proof", type: "text", size: "medium" },
];

/** `owner/name @ 3f2a9c1`; a task with no repository starts from an empty folder. */
const pinnedOf = (refs: SuiteData["tasks"][number]["refs"]) =>
  refs.length === 0
    ? "an empty folder"
    : refs
        .map(
          ({ repository, commit }) => `${repository} @ ${commit.slice(0, 7)}`,
        )
        .join(", ");

const CONFIGURATIONS: readonly Column[] = [
  { id: "name", label: "Configuration", type: "text" },
  { id: "harness", label: "Harness", type: "text", size: "medium" },
  { id: "model", label: "Model", type: "text", size: "medium" },
  { id: "worker", label: "Worker", type: "text", size: "medium" },
];

type Configuration = SuiteData["configurations"][number];

/** Of each override of a configuration one thing, side by side; a dash where none names it. */
const partsOf = (
  { parts = [] }: Configuration,
  of: "worker" | "harness" | "model",
) => parts.flatMap((part) => part[of] ?? []).join(", ");

/** A suite the page can show: one the files declare, or one only a run's report names. */
interface Shown {
  readonly slug: string;
  readonly name: string;
  readonly declared: SuiteData | undefined;
}

export function suitesOf({ suites = [], runs }: BenchmarksData): Shown[] {
  const declared = suites.map((suite) => ({
    slug: suite.slug,
    name: suite.name,
    declared: suite,
  }));
  const known = new Set(declared.map(({ slug }) => slug));
  const only = new Map<string, Shown>();
  for (const run of runs) {
    const slug = slugOf(run);
    if (slug !== undefined && !known.has(slug))
      only.set(slug, { slug, name: run.suite, declared: undefined });
  }
  return [...declared, ...only.values()];
}

/**
 * The suite a run is of: its folder, or from a server that does not give that, its name. A report
 * that cannot be read names none.
 */
const slugOf = ({ suiteSlug, suite, problem }: RunRowData) =>
  suiteSlug ?? (problem === undefined && suite !== "" ? suite : undefined);

/** The suite the page shows: the one the address names, else the first. */
function chosenOf(data: BenchmarksData, asked: string | null) {
  const suites = suitesOf(data);
  return suites.find(({ slug }) => slug === asked) ?? suites[0];
}

const QUEUE =
  "A benchmark is run from a terminal and listed here when it has ended. A cost is what the adapters reported: read it as a lower bound.";

function Runs(props: {
  readonly factory: string;
  readonly runs: readonly RunRowData[];
}) {
  const { factory, runs } = props;
  if (runs.length === 0)
    return (
      <Empty
        what="This suite has not been run yet."
        next="A run takes every configuration through every task in a clean worktree, and each task's own checks decide a trial."
      />
    );
  return (
    <Card>
      <Table
        label="Benchmark runs"
        columns={RUNS}
        rows={runs.map((row) => runRow(factory, row))}
        pageSize={20}
      />
      <Hint
        text="Succeeded: the run wrote its report. Failed: its report cannot be read."
        detail="A run that is going on or was stopped is not listed: nothing records it."
      />
    </Card>
  );
}

function Tasks({ suite }: { readonly suite: SuiteData | undefined }) {
  if (suite === undefined) return <NoFiles />;
  return (
    <Card>
      <Table
        label="Tasks of the suite"
        columns={TASKS}
        rows={suite.tasks.map(({ slug, title, checks, refs }) => ({
          id: slug,
          cells: {
            task: text(title),
            slug: text(slug),
            pinned: text(pinnedOf(refs)),
            proof: text(
              checks === 1 ? "1 check passes" : `${checks} checks pass`,
            ),
          },
        }))}
        empty="This suite lists no task"
      />
    </Card>
  );
}

function Config({ suite }: { readonly suite: SuiteData | undefined }) {
  if (suite === undefined) return <NoFiles />;
  return (
    <Stack gap="snug">
      <Card>
        <Table
          label="Configurations of the suite"
          columns={CONFIGURATIONS}
          rows={suite.configurations.map((one) => ({
            id: one.name,
            cells: {
              name: text(one.name),
              harness: text(partsOf(one, "harness")),
              model: text(partsOf(one, "model")),
              worker: text(partsOf(one, "worker")),
            },
          }))}
          empty="This suite declares no configuration: it runs the factory as it is"
        />
      </Card>
      <Facts look="note">
        Measures {suite.target}
        {suite.judgeModel === undefined
          ? ""
          : `, judged by ${suite.judgeModel}`}
        . Configurations live in benchmarks/{suite.slug}/suite.yaml.
      </Facts>
    </Stack>
  );
}

const NoFiles = () => (
  <Empty
    what="The factory's files do not declare this suite, or could not be read."
    next="The Blueprint says what is wrong with the files. The runs that ended are still listed."
  />
);

function Chooser(props: {
  readonly factory: string;
  readonly suites: readonly Shown[];
  readonly chosen: Shown;
}) {
  const { factory, suites, chosen } = props;
  const go = useGo();
  const at = suites.findIndex(({ slug }) => slug === chosen.slug) + 1;
  return (
    <Stack gap="small">
      <Row gap="small">
        <Facts look="note">Suite</Facts>
        <Menu
          label="Suite"
          trigger={
            <Button size="small">
              {chosen.name}
              <Icon name="open" />
            </Button>
          }
          choices={suites.map(({ slug, name }) => ({
            value: slug,
            label: name,
            detail: slug,
          }))}
          value={chosen.slug}
          onChoose={(suite) => go(factory, "benchmarks", { suite })}
        />
        <Facts look="note">
          {at} of {suites.length} {suites.length === 1 ? "suite" : "suites"}
        </Facts>
      </Row>
      <Text look="lead" text={chosen.declared?.description ?? ""} />
    </Stack>
  );
}

/** The name of a tab with how many are under it, where that is known. */
const counted = (word: string, count: number | undefined) =>
  count === undefined ? word : `${word} ${count}`;

function Suite(props: {
  readonly factory: string;
  readonly data: BenchmarksData;
  readonly asked: string | null;
}) {
  const { factory, data, asked } = props;
  const [tab, setTab] = useState("runs");
  const suites = suitesOf(data);
  const chosen = chosenOf(data, asked);
  if (chosen === undefined)
    return data.runs.length === 0 ? (
      <Empty
        what="This factory declares no benchmark suite, and none has run."
        next="A suite is a folder of the factory, benchmarks/<name>/, with a suite.yaml and its tasks."
        action={<Command command="ofs bench <suite>" />}
      />
    ) : (
      // Only reports that cannot be read: they are listed, so that none is lost.
      <Runs factory={factory} runs={data.runs} />
    );
  // A report that cannot be read names no suite: it is listed with each, so that it is not lost.
  const runs = data.runs.filter((run) => {
    const slug = slugOf(run);
    return slug === undefined || slug === chosen.slug;
  });
  const suite = chosen.declared;
  return (
    <Stack>
      <Chooser factory={factory} suites={suites} chosen={chosen} />
      <Tabs
        label="Parts of the suite"
        value={tab}
        onChange={setTab}
        items={[
          {
            value: "runs",
            label: counted("Runs", runs.length),
            content: (
              <Stack gap="snug">
                <Hint text={QUEUE} />
                <Runs factory={factory} runs={runs} />
              </Stack>
            ),
          },
          {
            value: "tasks",
            label: counted("Tasks", suite?.tasks.length),
            content: <Tasks suite={suite} />,
          },
          {
            value: "config",
            label: counted("Config", suite?.configurations.length),
            content: <Config suite={suite} />,
          },
        ]}
      />
    </Stack>
  );
}

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const search = useSearch();
  const asked = search.get("run");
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
        <Runs factory={factory} runs={PLACEHOLDER.runs} />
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
        <Suite factory={factory} data={known} asked={search.get("suite")} />
      ) : (
        <RunResult factory={factory} asked={asked} data={known} />
      )}
    </Content>
  );
}
