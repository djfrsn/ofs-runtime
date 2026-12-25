/**
 * What one benchmark run found. A run that goes on or was cancelled is drawn by `run-going.tsx`, one
 * whose report has a verdict by `verdict.tsx`, and one of a version that worked out none by
 * `older-result.tsx`.
 */
import { useQuery } from "@tanstack/react-query";
import { Button, ButtonLink } from "../../kit/button.tsx";
import {
  Content,
  Empty,
  ErrorNotice,
  Unavailable,
} from "../../kit/data-state.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { ThingHead, ThingSteps } from "../../kit/thing-head.tsx";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import { benchRunQuery } from "./bench-reads.ts";
import { OlderResult } from "./older-result.tsx";
import { PlanLink } from "./plan-link.tsx";
import { GoingRun } from "./run-going.tsx";
import { type RunPlace, trialsAddress } from "./trials.tsx";
import { RunPopover } from "./run-popover.tsx";
import { countWords, trialsCsv } from "./figures.ts";
import type { BenchmarksData, RunData, RunRowData } from "./reads.ts";
import { goesOn, standingOf } from "./run-state.ts";
import { VerdictResult } from "./verdict.tsx";

/** Hands the reader a file made in the page: no request is sent for it. */
function download(name: string, content: string): void {
  const file = new Blob([content], { type: "text/csv;charset=utf-8" });
  const address = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  URL.revokeObjectURL(address);
}

/** Beside the run's id: its trials, the file of them, and the way to run the suite again. */
const Actions = (props: {
  readonly place: RunPlace;
  readonly run: RunData | undefined;
  /** The factory's files have the suite: a run of it can be planned. */
  readonly declared: boolean;
}) => {
  const { place, run, declared } = props;
  const suite = run?.suite.slug;
  return (
    <>
      {run !== undefined && (
        <ButtonLink
          text="Open trials"
          to={{ kind: "inside", path: trialsAddress(place) }}
        />
      )}
      <Button
        look="ghost"
        disabled={run === undefined}
        onClick={() =>
          run !== undefined && download(`${run.runId}.csv`, trialsCsv(run))
        }
      >
        <Icon name="outside" />
        Export CSV
      </Button>
      {suite !== undefined && declared ? (
        <PlanLink factory={place.factory} suite={suite} text="Re-run" />
      ) : (
        <RunPopover word="Re-run" suite={suite ?? "<suite>"} />
      )}
    </>
  );
};

/** A run that has nothing to read. */
function NoResult(props: {
  readonly asked: string;
  readonly row: RunRowData | undefined;
  readonly problem: string | undefined;
}) {
  const { asked, row, problem } = props;
  // The queue has no such run, and its row says that it has not ended: that is no error.
  if (row !== undefined && goesOn(row))
    return (
      <Empty
        what={`This run is ${standingOf(row).text.toLowerCase()}: its result is written when it ends.`}
        next={`In a terminal, ofs bench show ${asked} says how far it is.`}
      />
    );
  if (problem === undefined)
    return (
      <Empty what="This run is not shown." next="Open it from the list." />
    );
  return (
    <ErrorNotice
      what={`Run ${asked} cannot be shown: ${problem}`}
      next="The other runs are in the list. A report that cannot be read stays on disk as it is."
    />
  );
}

/** The runs of the same suite before and after this one, by when they started. */
function Steps(props: {
  readonly factory: string;
  readonly suite: string;
  readonly asked: string;
  readonly runs: readonly RunRowData[];
}) {
  const { factory, suite, asked, runs } = props;
  // Newest first, as the list has them.
  const same = runs.filter((row) => row.suiteSlug === suite);
  const at = same.findIndex(({ runId }) => runId === asked);
  if (at === -1) return null;
  const step = (row: RunRowData | undefined, which: string) => ({
    label: row === undefined ? `No run ${which}` : `Run ${which}: ${row.runId}`,
    to: row && placeOf(factory, "benchmarks", suite, row.runId),
  });
  return (
    <ThingSteps
      before={step(same[at + 1], "before this one")}
      after={step(same[at - 1], "after this one")}
    />
  );
}

/** The run as its report has it. */
function Reported(props: {
  readonly factory: string;
  /** The suite the address names: where the way back leads. */
  readonly suite: string;
  readonly asked: string;
  readonly data: BenchmarksData;
}) {
  const { factory, suite, asked, data } = props;
  const { run, runProblem } = data;
  const row = data.runs.find(({ runId }) => runId === asked);
  const standing = standingOf(row ?? {});
  const of = run?.suite.slug ?? suite;
  const place = { factory, suite: of, run: asked };
  const declared = data.suites?.find(({ slug }) => slug === run?.suite.slug);
  return (
    <Stack gap="large">
      <ThingHead
        back={{
          text: run?.suite.name ?? suite,
          to: placeOf(factory, "benchmarks", of),
        }}
        title={run?.runId ?? asked}
        mono
        beside={
          <Steps factory={factory} suite={of} asked={asked} runs={data.runs} />
        }
        actionAt="top"
        action={
          <Actions place={place} run={run} declared={declared !== undefined} />
        }
      >
        {run !== undefined && (
          <Row gap="small">
            <StatusPill
              state={standing.state}
              word={standing.text}
              detail={standing.why}
            />
            <Facts look="small">
              <Fact label={countWords(run.tasks.length, "task")} />
              <Fact
                label={countWords(run.configurations.length, "configuration")}
              />
              <Fact label={`${countWords(run.trialsPerTask, "trial")} each`} />
            </Facts>
          </Row>
        )}
      </ThingHead>
      {run === undefined ? (
        <NoResult asked={asked} row={row} problem={runProblem} />
      ) : run.verdict === undefined ? (
        <OlderResult run={run} suite={declared} place={place} />
      ) : (
        <VerdictResult
          run={run}
          verdict={run.verdict}
          suite={declared}
          place={place}
        />
      )}
    </Stack>
  );
}

/** A run that has not ended, or was cancelled: read from its log, which its report does not replace. */
function Logged(props: Parameters<typeof Reported>[0]) {
  const { factory, suite, asked, data } = props;
  const { ask } = useServices();
  const read = useQuery(benchRunQuery(ask, factory, asked));
  if (read.data)
    return (
      <GoingRun
        place={{ factory, suite, run: asked }}
        run={read.data}
        data={data}
      />
    );
  if (read.data === null) return <Reported {...props} />;
  return read.isError ? (
    <Unavailable
      what="The server's answer about this run cannot be read."
      next={`In a terminal, ofs bench show ${asked} says how far it is.`}
    />
  ) : (
    <Content state={{ kind: "loading", label: "Loading the run" }}>
      <ThingHead title={asked} mono />
    </Content>
  );
}

export function RunResult(props: Parameters<typeof Reported>[0]) {
  const row = props.data.runs.find(({ runId }) => runId === props.asked);
  const logged =
    row !== undefined && (goesOn(row) || row.state === "cancelled");
  return logged ? <Logged {...props} /> : <Reported {...props} />;
}
