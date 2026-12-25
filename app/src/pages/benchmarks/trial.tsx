/**
 * One trial of a run, at `/<factory>/benchmarks/<suite>/<run>/<configuration>/<task>/<trial>`: its
 * result and why, each check, the change its agent made and what the agent did, from the files the
 * trial keeps. A trial that never started says why.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { atLeastWords, dateWords, moneyWords } from "../../kit/board-words.ts";
import { Button } from "../../kit/button.tsx";
import { ChangeCard, LineCounts, RestRow } from "../../kit/commits.tsx";
import { ActivityText } from "../../kit/activity.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Facts } from "../../kit/facts.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Notice } from "../../kit/notice.tsx";
import { Panel } from "../../kit/panel.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { RowFact, RowFacts, Rows } from "../../kit/rows.tsx";
import type { State } from "../../kit/state-mark.tsx";
import { Text } from "../../kit/text.tsx";
import { ThingHead, ThingSteps } from "../../kit/thing-head.tsx";
import type { TrialLook } from "../../kit/trial-table.tsx";
import { useServices } from "../../shell/services.ts";
import { ChangedFile } from "../task/file-change.tsx";
import { countWords, minutesWords } from "./figures.ts";
import { placeOf, useNarrow } from "../../shell/places.ts";
import { sentence } from "../task/words.ts";
import type { BenchmarksData } from "./reads.ts";
import {
  LOOK_WORDS,
  lookOf,
  type RunPlace,
  titlesOf,
  trialAddress,
} from "./trials.tsx";
import {
  type OneTrialData,
  type TrialKept,
  type TrialPlace,
  trialPath,
  trialQuery,
} from "./trial-reads.ts";
import { Conversation, LongText } from "./trial-turns.tsx";

const PILLS = {
  passed: "ok",
  failed: "fail",
  "out-of-time": "fail",
  broke: "warn",
  running: "run",
  waiting: "held",
} satisfies Record<TrialLook, State>;

interface Standing {
  readonly state: State;
  readonly word: string;
}

/** How the trial stands, in a word with its mark. */
function standing(trial: OneTrialData): Standing {
  if (trial.state === "never") return { state: "held", word: "Never started" };
  const look = trial.state === "ended" ? lookOf(trial) : trial.state;
  return { state: PILLS[look], word: LOOK_WORDS[look] };
}

/** `$0.31`; a lower bound where a part of it was lost. */
function costWords({ costUsd, costUnknown }: OneTrialData): string | undefined {
  if (costUsd === undefined) return undefined;
  return costUnknown === true ? atLeastWords(costUsd) : moneyWords(costUsd);
}

/** What is said of a trial that did not end: why there is nothing to read yet, or ever. */
const NOT_ENDED = {
  waiting: "This trial waits for a place.",
  running: "This trial is running: what it did is kept when it ends.",
  never: "This trial never started.",
  ended: undefined,
} as const;

const Result = ({ trial }: { readonly trial: OneTrialData }) => (
  <Panel title="Result" look="snug">
    <Stack>
      <Text
        text={
          (trial.reason && sentence(trial.reason)) ??
          NOT_ENDED[trial.state] ??
          (trial.outcome === "pass"
            ? "Every check of the task passed."
            : "Nothing says why.")
        }
      />
      <RowFacts>
        <RowFact
          label="Time"
          value={
            trial.durationMs === undefined
              ? undefined
              : minutesWords(trial.durationMs)
          }
        />
        <RowFact
          label="Cost"
          value={costWords(trial)}
          why="It reported no cost"
        />
        <RowFact
          label="Model"
          value={
            trial.models.length === 0 ? undefined : trial.models.join(", ")
          }
          mono
        />
        <RowFact
          label="Started"
          value={trial.startedAt && dateWords(trial.startedAt)}
          why="It did not start"
        />
        {trial.cut > 0 && (
          <RowFact
            label="Cut before"
            value={`${trial.cut}×`}
            after="and run again"
          />
        )}
      </RowFacts>
      {trial.notes.map((note) => (
        <Text key={note} look="note" text={note} />
      ))}
    </Stack>
  </Panel>
);

type Check = OneTrialData["checks"][number];

const checkWords = ({ passed, timedOut, exitCode }: Check) =>
  passed
    ? "Passed"
    : timedOut
      ? "Timed out"
      : exitCode === null
        ? "Failed"
        : `Failed, exit ${exitCode}`;

const checkTime = ({ durationMs }: Check) =>
  durationMs === null ? undefined : minutesWords(durationMs);

/** The checks of the trial's exam; each opens to the end of what it wrote. */
function Checks(props: {
  readonly place: TrialPlace;
  readonly trial: OneTrialData;
}) {
  const { place, trial } = props;
  const [all, showAll] = useState(false);
  const exam = trial.kept?.exam;
  // A phone has no room for three columns: what came of a check stands under its name.
  const narrow = useNarrow();
  return (
    <Panel title="Checks" look="snug" flush>
      <Rows
        label="Checks of the trial"
        columns={
          narrow
            ? [{ id: "name", label: "Check" }]
            : [
                { id: "name", label: "Check" },
                { id: "result", label: "Result", share: 34 },
                { id: "time", label: "Time", share: 20, end: true },
              ]
        }
        rows={trial.checks.map((check) => ({
          id: check.name,
          cells: {
            name: {
              text: check.name,
              mono: true,
              strong: true,
              ...(narrow && {
                under: {
                  text: [checkWords(check), checkTime(check)]
                    .filter((one) => one !== undefined)
                    .join(" · "),
                },
              }),
            },
            result: {
              state: check.passed ? "ok" : "fail",
              text: checkWords(check),
            },
            time: { text: checkTime(check) },
          },
          ...(check.tail !== "" && {
            more: (
              <ActivityText
                label={`The end of what ${check.name} wrote`}
                text={check.tail}
              />
            ),
          }),
        }))}
        firstOpen={trial.checks
          .filter(({ passed }) => !passed)
          .slice(0, 1)
          .map(({ name }) => name)}
        empty="No check ran"
      />
      {exam !== undefined && (
        <div className="kit-section-words">
          <Row>
            <Button
              look="link"
              aria-expanded={all}
              onClick={() => showAll(!all)}
            >
              {all ? "Hide" : "Show"} all the setup and the checks wrote (
              {exam.toLocaleString("en-US")} characters)
            </Button>
          </Row>
          {all && (
            <LongText
              place={place}
              part="exam"
              label="What the setup and the checks wrote"
            />
          )}
        </div>
      )}
    </Panel>
  );
}

function Change(props: {
  readonly place: TrialPlace;
  readonly kept: TrialKept;
}) {
  const { place, kept } = props;
  const { files, moreFiles, unread } = kept;
  const sum = (of: "added" | "removed") =>
    files.reduce((total, file) => total + file[of], 0);
  return (
    <ChangeCard
      title="Change"
      note={
        <>
          {countWords(files.length + moreFiles, "file")} ·{" "}
          <LineCounts added={sum("added")} removed={sum("removed")} />
        </>
      }
      said={[
        ...(files.length === 0 && unread.length === 0
          ? ["The agent changed no file."]
          : []),
        ...unread.map(
          ({ repository, why }) =>
            `The change of ${repository} cannot be read here: ${why}`,
        ),
      ]}
      open
    >
      {files.map(({ repository, path, change, added, removed }) => (
        <ChangedFile
          key={`${repository} ${path}`}
          asked={{
            read: trialPath(place, "/file-change"),
            repository,
            path,
            at: "",
          }}
          name={path}
          kind={change}
          lines={{ added, removed }}
          none="The trial kept no change of this file."
        />
      ))}
      {moreFiles > 0 && <RestRow text={`and ${moreFiles} more`} />}
    </ChangeCard>
  );
}

const Kept = (props: {
  readonly place: TrialPlace;
  readonly trial: OneTrialData;
}) => {
  const { place, trial } = props;
  const { kept } = trial;
  if (trial.state !== "ended") return null;
  return (
    <>
      <Checks place={place} trial={trial} />
      {kept === undefined ? (
        <Notice text="The files of this trial are gone: its change and its conversation cannot be shown." />
      ) : (
        <>
          <Change place={place} kept={kept} />
          <Panel title="Conversation" look="snug">
            <Conversation place={place} kept={kept} />
          </Panel>
        </>
      )}
    </>
  );
};

export function TrialPage(props: {
  readonly place: RunPlace;
  readonly of: Pick<TrialPlace, "configuration" | "task" | "trial">;
  readonly data: BenchmarksData;
  /** How many trials the run has of each task under each configuration, where that is known. */
  readonly trials: number | undefined;
}) {
  const { place, of, data, trials } = props;
  const { ask } = useServices();
  const asked = { run: place.run, ...of };
  const read = useQuery(trialQuery(ask, place.factory, asked));
  const { data: trial, isError } = read;
  const step = (at: number, which: string) => {
    const there = at >= 1 && at <= (trials ?? of.trial);
    return {
      label: there ? `Trial ${at} of the same` : `No trial ${which}`,
      to: there ? trialAddress(place, { ...of, trial: at }) : undefined,
    };
  };
  const head = (
    <ThingHead
      back={{
        text: `Run ${place.run}`,
        to: placeOf(place.factory, "benchmarks", place.suite, place.run),
      }}
      title={titlesOf(data, place.suite).get(of.task) ?? of.task}
      beside={
        <ThingSteps
          before={step(of.trial - 1, "before this one")}
          after={step(of.trial + 1, "after this one")}
        />
      }
    >
      <Row gap="small">
        {trial && (
          <StatusPill
            {...standing(trial)}
            {...(trial.state === "running" && { live: true })}
          />
        )}
        <Facts look="small">
          <span>{of.configuration}</span>
          <span>
            Trial {of.trial}
            {trials !== undefined && ` of ${trials}`}
          </span>
        </Facts>
      </Row>
    </ThingHead>
  );
  if (trial === undefined)
    return (
      <Stack gap="large">
        {head}
        {isError ? (
          <Unavailable
            what="The server's answer about this trial cannot be read."
            next="The run is still listed. Open the trial again in a moment."
          />
        ) : (
          <Content state={{ kind: "loading", label: "Loading the trial" }}>
            <Panel title="Result" look="snug">
              <Text text="Loading" />
            </Panel>
          </Content>
        )}
      </Stack>
    );
  return (
    <Stack gap="large">
      {head}
      {trial === null || trial.factory.id !== place.factory ? (
        <Empty
          what="This run has no such trial."
          next="The page of the run lists the trials it has."
        />
      ) : (
        <Stack>
          <Result trial={trial} />
          <Kept place={asked} trial={trial} />
        </Stack>
      )}
    </Stack>
  );
}
