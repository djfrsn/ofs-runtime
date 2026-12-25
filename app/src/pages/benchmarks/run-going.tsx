/**
 * A run that waits, goes on or was cancelled, to the boards `BenchRunning` and `BenchCancelled`: how
 * many trials ended, how many run, what is left and what it cost so far, each trial, and for a
 * person **Run now** and **Cancel run**. It is read from the run's log (`GET /api/bench-run`), again
 * at each of its events.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { overviewQuery } from "../../data/reads.ts";
import { atLeastWords, dateWords } from "../../kit/board-words.ts";
import { Button } from "../../kit/button.tsx";
import { Fact, Facts } from "../../kit/facts.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Notice } from "../../kit/notice.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { type RunFigure, RunFigures } from "../../kit/trial-table.tsx";
import { useClockTime } from "../../shell/clock.ts";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import { START_COMMAND } from "../task/commands.ts";
import { useMayBench, useRunAct } from "./bench-acts.ts";
import type { BenchRunData } from "./bench-reads.ts";
import { aboutTime } from "./estimate.ts";
import { countWords, durationWords } from "./figures.ts";
import { PlanLink } from "./plan-link.tsx";
import type { BenchmarksData } from "./reads.ts";
import { Refused } from "./refused.tsx";
import { standingOf } from "./run-state.ts";
import { LoggedTrials, lookOf, type RunPlace, titlesOf } from "./trials.tsx";

const howMany = (run: BenchRunData, state: "waiting" | "running" | "ended") =>
  run.trials.filter((trial) => trial.state === state).length;

/** `31 passed · 10 failed · 1 out of time`: only what there is. */
function endedWords(run: BenchRunData): string {
  const ended = run.trials
    .filter(({ state }) => state === "ended")
    .map((trial) => lookOf(trial));
  const parts = (
    [
      ["passed", "passed"],
      ["failed", "failed"],
      ["out-of-time", "out of time"],
      ["broke", "not measured"],
    ] as const
  ).flatMap(([look, word]) => {
    const count = ended.filter((one) => one === look).length;
    return count === 0 ? [] : [`${count} ${word}`];
  });
  return parts.length === 0 ? "None yet" : parts.join(" · ");
}

/** What is left takes, by earlier trials: a lower bound where one of its configurations never ran. */
function leftWords({ estimate }: BenchRunData): string {
  if (estimate.durationMs === null) return "Not known";
  const partly = estimate.configurations.some(
    ({ left, durationMs }) => left > 0 && durationMs === null,
  );
  const time = aboutTime(estimate.durationMs);
  return `${partly ? `≥ ${time.slice(1)}` : time} left`;
}

const costFigure = (run: BenchRunData, label: string): RunFigure => ({
  label,
  value:
    run.costUsd !== null
      ? atLeastWords(run.costUsd)
      : howMany(run, "ended") === 0
        ? "None yet"
        : "Not known",
  under:
    run.costUnknown === 0
      ? howMany(run, "ended") === 0
        ? "Known when a trial ends"
        : "Local estimate"
      : `Local estimate, without ${countWords(run.costUnknown, "attempt")} whose cost was lost`,
});

const finishedFigure = (run: BenchRunData): RunFigure => ({
  label: "Finished",
  value: `${howMany(run, "ended")} of ${run.trials.length}`,
  under: endedWords(run),
});

const startedWords = ({ startedAt, queuedAt }: BenchRunData) =>
  startedAt === undefined
    ? `Queued ${dateWords(queuedAt)}`
    : `Started ${dateWords(startedAt)}`;

const goingFigures = (run: BenchRunData): RunFigure[] => [
  finishedFigure(run),
  {
    label: "Running now",
    value: String(howMany(run, "running")),
    under: "Side by side",
  },
  {
    label: "Estimate",
    value: leftWords(run),
    under: `Agent time · ${startedWords(run)}`,
  },
  costFigure(run, "Cost so far"),
];

const overFigures = (run: BenchRunData): RunFigure[] => [
  finishedFigure(run),
  { label: "Scores", value: "None", under: "A cancelled run compares nothing" },
  {
    label: "Run time",
    value: durationWords(run.startedAt, run.endedAt) ?? "None",
    under: run.startedAt === undefined ? "No trial started" : startedWords(run),
  },
  costFigure(run, "Cost"),
];

/** Cancelling asks first, and says what becomes of the trials. */
function CancelRun({ run }: { readonly run: BenchRunData }) {
  const { sending, refused, send } = useRunAct("cancel", run.runId);
  const [open, setOpen] = useState(false);
  const running = howMany(run, "running");
  const waiting = howMany(run, "waiting");
  const finish =
    running === 0
      ? "No trial is running."
      : `${countWords(running, "running trial")} ${running === 1 ? "finishes" : "finish"}.`;
  return (
    <>
      <Dialog
        shown={{ open, onChange: setOpen }}
        trigger={
          <Button loading={sending} loadingLabel="Cancelling">
            Cancel run
          </Button>
        }
        title="Cancel this run?"
        description={`${finish} No other starts: ${countWords(waiting, "trial")} will not run. The results so far stay, marked incomplete.`}
        actions={
          <>
            <DialogClose>
              <Button>Keep it</Button>
            </DialogClose>
            <Button
              look="primary"
              onClick={() => {
                setOpen(false);
                send();
              }}
            >
              Cancel run
            </Button>
          </>
        }
      />
      <Refused what="Not cancelled" refused={refused} />
    </>
  );
}

function RunNow({ run }: { readonly run: string }) {
  const { sending, refused, send } = useRunAct("now", run);
  return (
    <>
      <Button
        loading={sending}
        loadingLabel="Asking"
        title="Its trials go ahead of the tasks that wait. Running tasks are left alone."
        onClick={send}
      >
        Run now
      </Button>
      <Refused what="Not put first" refused={refused} />
    </>
  );
}

/** What a person does with a run that goes on, and who else is told that they cannot. */
function Acts({ run }: { readonly run: BenchRunData }) {
  const may = useMayBench();
  if (may?.allowed !== true || run.state === "cancelling") return null;
  return (
    <>
      {!run.now && <RunNow run={run.runId} />}
      <CancelRun run={run} />
    </>
  );
}

/** What the run waits for: a runner, a place, a usage limit; and what a person has to know of it. */
function Going({ run }: { readonly run: BenchRunData }) {
  const { ask } = useServices();
  const may = useMayBench();
  const alive = useQuery(overviewQuery(ask)).data?.machine.runtimeAlive;
  const running = howMany(run, "running");
  const waits = howMany(run, "waiting");
  return (
    <>
      {may?.why !== undefined && <Notice text={may.why} />}
      {run.state === "cancelling" ? (
        <Notice
          text={`Cancelled${run.cancelled?.by === undefined ? "" : ` by ${run.cancelled.by.name}`}. ${running === 0 ? "No trial is running" : `${countWords(running, "running trial")} ${running === 1 ? "finishes" : "finish"}`}, and ${countWords(waits, "trial")} will not run.`}
        />
      ) : (
        <WaitsFor run={run} running={running} waits={waits} />
      )}
      {alive === false && (
        <Notice
          warn="No runner is on."
          text={`Nothing goes on until one is: ${START_COMMAND}.`}
        />
      )}
    </>
  );
}

function WaitsFor(props: {
  readonly run: BenchRunData;
  readonly running: number;
  readonly waits: number;
}) {
  const { run, running, waits } = props;
  if (run.waiting !== undefined)
    return <Notice text={`Waiting: ${run.waiting}`} />;
  if (waits === 0) return null;
  const place = run.now
    ? "for a free place, ahead of the tasks that wait."
    : "for a place no real task needs.";
  return (
    <Notice
      text={
        running === 0
          ? `The run waits ${place}`
          : `${countWords(waits, "trial")} ${waits === 1 ? "waits" : "wait"} ${place}`
      }
    />
  );
}

function cancelledWords(run: BenchRunData): string {
  const ended = howMany(run, "ended");
  const not = run.trials.length - ended;
  const kept =
    ended === 0
      ? "No trial had ended"
      : `The results of the ${countWords(ended, "trial")} that ended are kept and marked incomplete`;
  return `${kept}. ${countWords(not, "trial")} did not run.`;
}

const byWords = ({ cancelled }: BenchRunData) =>
  cancelled?.by === undefined
    ? "Cancelled."
    : `Cancelled by ${cancelled.by.name}.`;

/** The tasks a comparison took no trial of, with why. */
const leftOutWords = (
  leftOut: NonNullable<BenchRunData["plan"]["leftOut"]>,
  titles: ReadonlyMap<string, string>,
) =>
  `Left out, because ${leftOut.length === 1 ? "it" : "they"} had not passed every check: ${leftOut
    .map(({ task, reason }) => `${titles.get(task) ?? task} (${reason})`)
    .join("; ")}.`;

export function GoingRun(props: {
  readonly place: RunPlace;
  readonly run: BenchRunData;
  readonly data: BenchmarksData;
}) {
  const { place, run, data } = props;
  const { plan } = run;
  const now = useClockTime(data.now);
  const titles = titlesOf(data, place.suite);
  const over = run.state === "cancelled";
  const standing = standingOf({ state: run.state });
  const declared = data.suites?.some(({ slug }) => slug === plan.suite.slug);
  const ended = howMany(run, "ended");
  return (
    <Stack gap="large">
      <ThingHead
        back={{
          text: plan.suite.name,
          to: placeOf(place.factory, "benchmarks", plan.suite.slug),
        }}
        title={plan.name}
        mono
        actionAt="top"
        action={
          over ? (
            declared === true && (
              <PlanLink
                factory={place.factory}
                suite={plan.suite.slug}
                text="Re-run"
              />
            )
          ) : (
            <Acts run={run} />
          )
        }
      >
        <Row gap="small">
          <StatusPill
            state={over ? "held" : standing.state}
            word={standing.text}
            detail={standing.why}
            {...(run.state === "running" && { live: true })}
          />
          <Facts look="small">
            <Fact label={countWords(plan.tasks.length, "task")} />
            <Fact
              label={countWords(plan.configurations.length, "configuration")}
            />
            <Fact label={`${countWords(plan.trials, "trial")} each`} />
            <Fact
              label={`${plan.factory.branch ?? "commit"} @ ${plan.factory.commit.slice(0, 7)}`}
            />
          </Facts>
        </Row>
      </ThingHead>
      <Stack>
        {over ? (
          <Notice text={`${byWords(run)} ${cancelledWords(run)}`} />
        ) : (
          <Going run={run} />
        )}
        {plan.leftOut !== undefined && plan.leftOut.length > 0 && (
          <Notice text={leftOutWords(plan.leftOut, titles)} />
        )}
        <RunFigures
          figures={over ? overFigures(run) : goingFigures(run)}
          bar={{
            label: "Trials",
            done: ended,
            running: howMany(run, "running"),
            total: run.trials.length,
            over,
          }}
        />
        <LoggedTrials place={place} run={run} titles={titles} now={now} />
      </Stack>
    </Stack>
  );
}
