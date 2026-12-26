/**
 * The trials of a run, a cell each: of one that goes on or was cancelled from its log, and of one
 * that ended from its report, at `/<factory>/benchmarks/<suite>/<run>/trials` and for one
 * configuration at `…/<run>/<configuration>/trials`. Every cell leads to its trial.
 */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Empty } from "../../kit/data-state.tsx";
import { Stack } from "../../kit/layout.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import {
  type TrialCell,
  type TrialLook,
  type TrialRow,
  TrialTable,
} from "../../kit/trial-table.tsx";
import { placeOf, useNarrow } from "../../shell/places.ts";
import type { BenchRunData, BenchRunTrial } from "./bench-reads.ts";
import { durationWords, minutesWords } from "./figures.ts";
import type { BenchmarksData, RunData } from "./reads.ts";
import type { TrialPlace } from "./trial-reads.ts";

/** The last part of the address of a list of trials. */
export const TRIALS = "trials";

/** Where a run stands in the address. */
export interface RunPlace {
  readonly factory: string;
  readonly suite: string;
  readonly run: string;
}

/** The server takes no encoded slash in an address: a name that has one is encoded twice. */
const partOf = (name: string) =>
  name.replaceAll(/[/\\]/g, (sign) => encodeURIComponent(sign));

/** A name as an address has it, read back. */
export const nameIn = (part: string) =>
  part.replaceAll(/%2F|%5C/g, (sign) => decodeURIComponent(sign));

export const trialAddress = (
  { factory, suite, run }: RunPlace,
  trial: Pick<TrialPlace, "configuration" | "task" | "trial">,
) =>
  placeOf(
    factory,
    "benchmarks",
    suite,
    run,
    partOf(trial.configuration),
    trial.task,
    String(trial.trial),
  );

/** Every trial of the run, or of one configuration of it. */
export const trialsAddress = (
  { factory, suite, run }: RunPlace,
  configuration?: string,
) =>
  configuration === undefined
    ? placeOf(factory, "benchmarks", suite, run, TRIALS)
    : placeOf(factory, "benchmarks", suite, run, partOf(configuration), TRIALS);

/** What is known of how a trial ended, from the log of its run or from its report. */
interface Ended {
  readonly outcome?: string | undefined;
  readonly ran?: boolean | undefined;
  readonly outOfTime?: boolean | undefined;
}

/** How a trial that ended is drawn: one that stopped at a gate nobody answered counts as failed. */
export function lookOf({ outcome, ran, outOfTime }: Ended): TrialLook {
  if (outOfTime === true) return "out-of-time";
  if (ran === false) return "broke";
  if (outcome === "pass") return "passed";
  return outcome === "fail" || outcome === "needs_human" ? "failed" : "broke";
}

export const LOOK_WORDS = {
  passed: "Passed",
  failed: "Failed",
  "out-of-time": "Ran out of time",
  broke: "Not measured",
  running: "Running",
  waiting: "Waiting",
} satisfies Record<TrialLook, string>;

/** One trial of the table: how it is drawn, and what its cell says. */
interface Shown extends Pick<TrialPlace, "configuration" | "task" | "trial"> {
  readonly look: TrialLook;
  readonly text: string;
}

function cellOf(place: RunPlace, title: string, one: Shown): TrialCell {
  const { configuration, task, trial, look, text } = one;
  const said = look === "waiting" ? text : `${LOOK_WORDS[look]}, ${text}`;
  return {
    id: `${configuration} ${task} ${trial}`,
    look,
    text,
    says: `${said}: ${title}, ${configuration}, trial ${trial}`,
    to: trialAddress(place, one),
  };
}

/** What the tasks of a run are called, by their folder: as its report or the suite has them now. */
export function titlesOf(
  { run, suites }: BenchmarksData,
  suite: string,
): ReadonlyMap<string, string> {
  const tasks =
    run?.tasks ?? suites?.find(({ slug }) => slug === suite)?.tasks ?? [];
  return new Map(
    tasks.flatMap(({ slug, title }) => (title === "" ? [] : [[slug, title]])),
  );
}

function rowsOf(
  place: RunPlace,
  titles: ReadonlyMap<string, string>,
  run: {
    readonly tasks: readonly string[];
    readonly configurations: readonly string[];
    readonly trials: readonly Shown[];
  },
): TrialRow[] {
  const byCell = new Map<string, Shown[]>();
  for (const one of run.trials) {
    const cell = JSON.stringify([one.configuration, one.task]);
    byCell.set(cell, [...(byCell.get(cell) ?? []), one]);
  }
  return run.tasks.map((task) => {
    const title = titles.get(task) ?? task;
    return {
      id: task,
      title,
      cells: run.configurations.map((configuration) =>
        (byCell.get(JSON.stringify([configuration, task])) ?? []).map((one) =>
          cellOf(place, title, one),
        ),
      ),
    };
  });
}

/** What a trial says that has not started: it waits, or the run starts no trial any more. */
const waitWords = (over: boolean) => (over ? "Not run" : "Waiting");

function shownOf(one: BenchRunTrial, now: string, over: boolean): Shown {
  const { configuration, task, trial, state } = one;
  const at = { configuration, task, trial };
  if (state === "waiting")
    return { ...at, look: "waiting", text: waitWords(over) };
  if (state === "running")
    return {
      ...at,
      look: "running",
      text: durationWords(one.startedAt, now) ?? "0s",
    };
  return { ...at, look: lookOf(one), text: minutesWords(one.durationMs) };
}

/** Tasks none of whose trials started, over this many, are one line at the table's end. */
const FEW = 3;

/** The trials of a run as its log has them: those that started, and in one line those that did not. */
export function LoggedTrials(props: {
  readonly place: RunPlace;
  readonly run: BenchRunData;
  readonly titles: ReadonlyMap<string, string>;
  /** The server's clock, which the time of a running trial is counted to. */
  readonly now: string;
}) {
  const { place, run, titles, now } = props;
  const { plan } = run;
  const [all, showAll] = useState(false);
  const over = run.state === "cancelled" || run.state === "cancelling";
  const rows = rowsOf(place, titles, {
    tasks: plan.tasks,
    configurations: plan.configurations,
    trials: run.trials.map((one) => shownOf(one, now, over)),
  });
  const begun = rows.filter(({ cells }) =>
    cells.flat().some(({ look }) => look !== "waiting"),
  );
  const rest = rows.length - begun.length;
  const whole = all || rest <= FEW;
  return (
    <TrialTable
      title="Trials"
      label="Trials of the run"
      configurations={plan.configurations}
      trials={plan.trials}
      rows={whole ? rows : begun}
      narrow={useNarrow()}
      foot={
        whole ? undefined : (
          <Button look="link" onClick={() => showAll(true)}>
            {rest} {begun.length === 0 ? "" : "more "}tasks · {waitWords(over)}
          </Button>
        )
      }
    />
  );
}

/** The trials of a run as its report has them. */
const reportedTrials = (run: RunData): Shown[] =>
  run.cells.flatMap(({ configuration, task, trials }) =>
    trials.map((one) => ({
      configuration,
      task,
      trial: one.trial,
      look: lookOf(one),
      text: one.ran ? minutesWords(one.durationMs ?? undefined) : "Not run",
    })),
  );

/** The page of the trials of a run that ended, or of one configuration of it. */
export function TrialsPage(props: {
  readonly place: RunPlace;
  readonly data: BenchmarksData;
  readonly configuration?: string;
}) {
  const { place, data, configuration } = props;
  const { run, runProblem } = data;
  const narrow = useNarrow();
  const names = run?.configurations.map(({ name }) => name) ?? [];
  const chosen =
    configuration === undefined
      ? names
      : names.filter((name) => name === configuration);
  return (
    <Stack gap="large">
      <ThingHead
        back={{
          text: place.run,
          to: placeOf(place.factory, "benchmarks", place.suite, place.run),
        }}
        title={configuration === undefined ? "Trials" : "Trials of"}
        {...(configuration !== undefined && { subject: configuration })}
        about="Each task under each configuration. A trial opens to its result, its checks, its change and what its agent did."
      />
      {run === undefined || chosen.length === 0 ? (
        <Empty
          what={
            runProblem === undefined
              ? "This run has no such configuration."
              : `The trials cannot be listed: ${runProblem}`
          }
          next="The page of the run says how it stands."
        />
      ) : (
        <TrialTable
          title="Trials"
          label="Trials of the run"
          configurations={chosen}
          trials={run.trialsPerTask}
          rows={rowsOf(place, titlesOf(data, place.suite), {
            tasks: run.tasks.map(({ slug }) => slug),
            configurations: chosen,
            trials: reportedTrials(run),
          })}
          narrow={narrow}
        />
      )}
    </Stack>
  );
}
