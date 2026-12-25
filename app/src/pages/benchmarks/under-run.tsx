/** What the address of a run leads to: the run, its trials, those of one configuration, or one trial. */
import type { BenchmarksData } from "./reads.ts";
import { RunResult } from "./run.tsx";
import { TrialPage } from "./trial.tsx";
import { nameIn, type RunPlace, TRIALS, TrialsPage } from "./trials.tsx";

/** What the address names under a run: its trials, those of one configuration, or one trial. */
type Under =
  | { readonly kind: "trials"; readonly configuration?: string }
  | {
      readonly kind: "trial";
      readonly configuration: string;
      readonly task: string;
      readonly trial: number;
    };

export function underOf(rest: readonly string[]): Under | undefined {
  const [, , ...parts] = rest;
  if (parts.at(-1) === TRIALS)
    return parts.length === 1
      ? { kind: "trials" }
      : { kind: "trials", configuration: nameIn(parts[0] ?? "") };
  const [configuration, task, trial] = parts;
  if (configuration === undefined || task === undefined) return undefined;
  return {
    kind: "trial",
    configuration: nameIn(configuration),
    task,
    trial: Number(trial),
  };
}

/** A run, or what the address names under it. */
export function UnderRun(props: {
  readonly place: RunPlace;
  readonly data: BenchmarksData;
  readonly under: Under | undefined;
}) {
  const { place, data, under } = props;
  if (under === undefined)
    return (
      <RunResult
        factory={place.factory}
        suite={place.suite}
        asked={place.run}
        data={data}
      />
    );
  if (under.kind === "trials")
    return <TrialsPage place={place} data={data} {...under} />;
  const row = data.runs.find(({ runId }) => runId === place.run);
  const pairs = (row?.tasks ?? 0) * (row?.configurations ?? 0);
  return (
    <TrialPage
      key={`${under.configuration} ${under.task} ${under.trial}`}
      place={place}
      of={under}
      data={data}
      trials={
        data.run?.trialsPerTask ??
        (row === undefined || pairs === 0
          ? undefined
          : Math.round(row.trials / pairs))
      }
    />
  );
}
