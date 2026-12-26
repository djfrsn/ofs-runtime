/**
 * Benchmarks: one suite of this factory at a time, with its runs, its tasks and its
 * configurations. `/<factory>/benchmarks/<suite>` chooses the suite and
 * `/<factory>/benchmarks/<suite>/<run>` opens one run: how it goes on, or what it found. Under it
 * are its trials (`trials.tsx`) and each trial (`trial.tsx`), and beside it the form that queues one
 * (`new-run.tsx`).
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { ModelName } from "../../kit/agent-mark.tsx";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Facts } from "../../kit/facts.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Menu } from "../../kit/menu.tsx";
import { modelWords } from "../../kit/model-name.ts";
import { Notice } from "../../kit/notice.tsx";
import { Rows, type RowsColumn, type RowsRow } from "../../kit/rows.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { useServices } from "../../shell/services.ts";
import { Off } from "../../kit/off.tsx";
import { placeOf, useGo } from "../../shell/places.ts";
import { atLeastWords, dateWords } from "../../kit/board-words.ts";
import type { Crumb, PageProps } from "../registry.ts";
import { durationWords } from "./figures.ts";
import {
  type BenchmarksData,
  benchmarksQuery,
  type RunRowData,
  type SuiteData,
} from "./reads.ts";
import { standingOf } from "./run-state.ts";
import { NewRun } from "./new-run.tsx";
import { NEW, PlanLink } from "./plan-link.tsx";
import { RunPopover } from "./run-popover.tsx";
import { suiteName, useSuiteNames } from "./suite-names.ts";
import { underOf, UnderRun } from "./under-run.tsx";

const TITLE = "Benchmarks";

/** No part after the page in the address: the first suite. */
const HERE: readonly string[] = [];
const NO_SUITES: readonly SuiteData[] = [];

/**
 * Where the reader is: the page, the suite and the run. The suite has its name once the page has
 * read it, and its folder, as the address has it, until then; on the page's own address, which shows the first suite, there is no such step.
 */
export function crumbs({ factory, rest = HERE }: PageProps): readonly Crumb[] {
  const [suite, run] = rest;
  const page = placeOf(factory, "benchmarks");
  if (suite === undefined) return [{ label: TITLE }];
  const name = suiteName(factory, suite);
  if (run === undefined) return [{ label: TITLE, to: page }, { label: name }];
  const over = [
    { label: TITLE, to: page },
    { label: name, to: placeOf(factory, "benchmarks", suite) },
  ];
  if (run === NEW) return [...over, { label: "New run" }];
  const under = underOf(rest);
  if (under === undefined) return [...over, { label: run }];
  return [
    ...over,
    { label: run, to: placeOf(factory, "benchmarks", suite, run) },
    { label: under.kind === "trial" ? `Trial ${under.trial}` : "Trials" },
  ];
}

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

const RUNS: readonly RowsColumn[] = [
  { id: "run", label: "Name", share: 22.3 },
  { id: "status", label: "Status", share: 19 },
  { id: "started", label: "Started", share: 15.6 },
  { id: "tasks", label: "Tasks", share: 9.1, end: true },
  { id: "configurations", label: "Configs", share: 9.9, end: true },
  { id: "time", label: "Run time", share: 11.5, end: true },
  { id: "cost", label: "Cost", end: true },
];

/** The part of the address for a suite no file and no report names: the runs whose report is broken. */
const NO_SUITE = "-";

const runRow = (factory: string, suite: string, row: RunRowData): RowsRow => ({
  id: row.runId,
  to: placeOf(factory, "benchmarks", suite, row.runId),
  cells: {
    run: { text: row.runId, mono: true, strong: true },
    status: standingOf(row),
    started: {
      text: row.startedAt === undefined ? undefined : dateWords(row.startedAt),
    },
    // A report that cannot be read says nothing of its tasks: that is no count of zero.
    tasks: { text: row.problem === undefined ? String(row.tasks) : undefined },
    configurations: {
      text: row.problem === undefined ? String(row.configurations) : undefined,
    },
    time: { text: durationWords(row.startedAt, row.endedAt) },
    cost: {
      text: row.costUsd == null ? undefined : atLeastWords(row.costUsd),
      why: "No trial reported a cost",
    },
  },
});

const TASKS: readonly RowsColumn[] = [
  { id: "task", label: "Task", share: 33.9 },
  { id: "pinned", label: "Pinned to", share: 30.2 },
  { id: "proof", label: "Proof" },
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

const CONFIGURATIONS: readonly RowsColumn[] = [
  { id: "name", label: "Configuration", share: 33 },
  { id: "harness", label: "Harness", share: 18.7 },
  { id: "model", label: "Model", share: 18.7 },
  { id: "worker", label: "Worker" },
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
function chosenOf(data: BenchmarksData, asked: string | undefined) {
  const suites = suitesOf(data);
  return suites.find(({ slug }) => slug === asked) ?? suites[0];
}

const QUEUE =
  "The runner runs a queued benchmark where the tasks leave room. A cost is what the adapters reported: read it as a lower bound.";

/** What a cell of an override is when none names it: the factory's own. */
const part = (words: string, name = modelWords(words)) =>
  words === ""
    ? { text: undefined, why: "As the factory has it" }
    : { text: name, known: words, mono: name === words };

function Runs(props: {
  readonly factory: string;
  readonly suite: string;
  readonly runs: readonly RunRowData[];
}) {
  const { factory, suite, runs } = props;
  if (runs.length === 0)
    return (
      <Empty
        what="This suite has not been run yet."
        next="A run takes every configuration through every task in a clean worktree, and each task's own checks decide a trial."
      />
    );
  return (
    <Stack gap="snug">
      <Rows
        label="Benchmark runs"
        look="wide"
        columns={RUNS}
        rows={runs.map((row) => runRow(factory, suite, row))}
      />
      <Facts look="note">
        Succeeded: the run wrote its report. Failed: a configuration measured
        nothing, or the report cannot be read. Cancelled: what had run is kept.
      </Facts>
    </Stack>
  );
}

function Tasks({ suite }: { readonly suite: SuiteData | undefined }) {
  if (suite === undefined) return <NoFiles />;
  return (
    <Rows
      label="Tasks of the suite"
      look="wide"
      columns={TASKS}
      rows={suite.tasks.map(({ slug, title, checks, refs }) => ({
        id: slug,
        cells: {
          task: { text: title, under: { text: slug, mono: true } },
          pinned: { text: pinnedOf(refs), mono: true },
          proof: {
            text: checks === 1 ? "1 check passes" : `${checks} checks pass`,
          },
        },
      }))}
      empty="This suite lists no task"
    />
  );
}

function Config({ suite }: { readonly suite: SuiteData | undefined }) {
  if (suite === undefined) return <NoFiles />;
  return (
    <Stack gap="snug">
      <Rows
        label="Configurations of the suite"
        look="wide"
        columns={CONFIGURATIONS}
        rows={suite.configurations.map((one) => ({
          id: one.name,
          cells: {
            name: { text: one.name, mono: true, strong: true },
            harness: part(partsOf(one, "harness")),
            model: part(partsOf(one, "model")),
            worker: part(partsOf(one, "worker")),
          },
        }))}
        empty="This suite declares no configuration: it runs the factory as it is"
      />
      <Facts look="note">
        Measures {suite.target}
        {suite.judgeModel !== undefined && ", judged by "}
        {suite.judgeModel !== undefined && <ModelName id={suite.judgeModel} />}.
        Configurations live in benchmarks/{suite.slug}/suite.yaml.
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
    <>
      <span>Suite</span>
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
        onChoose={(suite) => go(factory, "benchmarks", suite)}
      />
      <span>
        {at} of {suites.length} {suites.length === 1 ? "suite" : "suites"}
      </span>
    </>
  );
}

const EditSuite = () => (
  <Off
    text="Edit suite"
    about="opens the suite's file"
    look="ghost"
    size="full"
    icon="pencil"
  />
);

const ABOUT =
  "Tasks pinned to commits, run through each configuration and decided by each task's own checks.";

/** With the notice of how a run is run and what a cost is, as every tab of the board has it. */
const Noted = (props: { readonly children: ReactNode }) => (
  <Stack gap="snug">
    <Notice text={QUEUE} />
    {props.children}
  </Stack>
);

function Suite(props: {
  readonly factory: string;
  readonly data: BenchmarksData;
  readonly asked: string | undefined;
}) {
  const { factory, data, asked } = props;
  const [tab, setTab] = useState("runs");
  const suites = suitesOf(data);
  const chosen = chosenOf(data, asked);
  if (chosen === undefined)
    return (
      <Stack gap="large">
        <ThingHead
          title={TITLE}
          about={ABOUT}
          action={
            <>
              <EditSuite />
              <RunPopover word="Run" suite="<suite>" />
            </>
          }
        />
        {data.runs.length === 0 ? (
          <Empty
            what="This factory declares no benchmark suite, and none has run."
            next="A suite is a folder of the factory, benchmarks/<name>/, with a suite.yaml and its tasks."
            action={<Command command="ofs bench <suite>" />}
          />
        ) : (
          // Only reports that cannot be read: they are listed, so that none is lost.
          <Runs factory={factory} suite={NO_SUITE} runs={data.runs} />
        )}
      </Stack>
    );
  // A report that cannot be read names no suite: it is listed with each, so that it is not lost.
  const runs = data.runs.filter((run) => {
    const slug = slugOf(run);
    return slug === undefined || slug === chosen.slug;
  });
  const suite = chosen.declared;
  return (
    <Stack gap="none">
      <ThingHead
        over={<Chooser factory={factory} suites={suites} chosen={chosen} />}
        title={chosen.name}
        about={suite?.description ?? ABOUT}
        actionAt="top"
        action={
          <>
            <EditSuite />
            {suite === undefined ? (
              <RunPopover word="Run" suite={chosen.slug} />
            ) : (
              <PlanLink factory={factory} suite={chosen.slug} />
            )}
          </>
        }
      />
      <Tabs
        label="Parts of the suite"
        look="page"
        value={tab}
        onChange={setTab}
        items={[
          {
            value: "runs",
            label: "Runs",
            count: runs.length,
            content: (
              <Noted>
                <Runs factory={factory} suite={chosen.slug} runs={runs} />
              </Noted>
            ),
          },
          {
            value: "tasks",
            label: "Tasks",
            count: suite?.tasks.length,
            content: (
              <Noted>
                <Tasks suite={suite} />
              </Noted>
            ),
          },
          {
            value: "config",
            label: "Config",
            count: suite?.configurations.length,
            content: (
              <Noted>
                <Config suite={suite} />
              </Noted>
            ),
          },
        ]}
      />
    </Stack>
  );
}

export function Page({ factory, rest = HERE }: PageProps) {
  const { ask } = useServices();
  const [suite, run] = rest;
  const query = useQuery(
    benchmarksQuery(
      ask,
      factory,
      run === undefined || run === NEW ? null : run,
    ),
  );
  const { data: known, isError, dataUpdatedAt } = query;
  useSuiteNames(factory, known?.suites ?? NO_SUITES);
  if (known === undefined && isError)
    return (
      <Stack gap="large">
        <ThingHead title={TITLE} about={ABOUT} />
        <Unavailable
          what="The server's answer about the benchmarks cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui" />}
        />
      </Stack>
    );
  if (known === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the benchmarks" }}>
        <Stack gap="large">
          <ThingHead title={TITLE} about={ABOUT} />
          <Runs factory={factory} suite={NO_SUITE} runs={PLACEHOLDER.runs} />
        </Stack>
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
      {run === undefined || suite === undefined ? (
        <Suite factory={factory} data={known} asked={suite} />
      ) : run === NEW ? (
        <NewRun
          factory={factory}
          asked={suite}
          suite={known.suites?.find(({ slug }) => slug === suite)}
        />
      ) : (
        <UnderRun
          place={{ factory, suite, run }}
          data={known}
          under={underOf(rest)}
        />
      )}
    </Content>
  );
}
