/**
 * One automation, as the design's board of a poll's history has it: when it polled last and polls
 * next, what its file says of its trigger, its polls with the tasks each started, the items of the
 * last poll, and its limits.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  BoxedSwitch,
  DetailActions,
  DetailCard,
  DetailColumns,
  DetailNote,
  DetailPage,
  type FactRow,
  FactRows,
  type Limit,
  Limits,
  MonoChip,
  type PollItem,
  PollItems,
  PollNumber,
  PollNumbers,
  RunnerNote,
} from "../../kit/automation-detail.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Notice } from "../../kit/notice.tsx";
import { Off } from "../../kit/off.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { taskAddress } from "../../shell/address.ts";
import { useClockTime } from "../../shell/clock.ts";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import { History } from "./polls.tsx";
import {
  type AutomationData,
  automationQuery,
  FIRST_POLLS,
  MOST_POLLS,
  type OneData,
  type PollData,
} from "./reads.ts";
import {
  agoWords,
  everyWords,
  firesWords,
  nameOf,
  nextWords,
  pollsWords,
  secondsWords,
  spanWords,
} from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

const NOT_BUILT = "Not built yet";
const UNFINISHED = new Set([
  "queued",
  "running",
  "waiting_gate",
  "waiting_retry",
]);

function Numbers({ data }: { readonly data: OneData }) {
  const { automation, polls, day, polling } = data;
  // What counts down goes on between two answers of the server.
  const now = useClockTime(data.now);
  const { lastPoll, failedInRow, failedInRowAtLeast } = automation;
  const started = polls.flatMap((poll) => poll.started);
  const active = started.filter(
    ({ status }) => status !== undefined && UNFINISHED.has(status),
  ).length;
  const next = nextWords(automation, polling, now);
  const due = polling ? automation.nextDue : undefined;
  return (
    <PollNumbers>
      <PollNumber
        label="Last poll"
        value={lastPoll === undefined ? null : agoWords(lastPoll.at, now, true)}
        {...(lastPoll !== undefined && {
          chip:
            lastPoll.result === "ok"
              ? { text: "ok", tone: "ok" }
              : { text: "failed", tone: "fail" },
        })}
        {...(lastPoll === undefined
          ? { note: "It never polled" }
          : lastPoll.result !== "ok" && {
              note: `failed: ${lastPoll.reason ?? "no reason recorded"}`,
            })}
      />
      <PollNumber
        label="Next poll in"
        value={
          due === undefined
            ? null
            : spanWords(Date.parse(due) - Date.parse(now), true)
        }
        {...(due === undefined && { note: next.value })}
      />
      <PollNumber
        label="Tasks started"
        value={String(started.length)}
        unit={`· ${active} active`}
        {...(data.total > polls.length && {
          note: `In the ${pollsWords(polls.length)} shown`,
        })}
      />
      <PollNumber
        label="Failed polls, last 24h"
        value={String(day.failed)}
        unit={`of ${day.polls}`}
        {...(failedInRow > 0 && {
          note: `${failedInRow}${failedInRowAtLeast ? " or more" : ""} failed in a row`,
        })}
      />
    </PollNumbers>
  );
}

function triggerRows(data: OneData): FactRow[] {
  const { automation, claimant } = data;
  const { kind, schedule, hooks, run, claim, leaseSeconds, stage } = automation;
  const rows: FactRow[] = [];
  if (schedule.length > 0)
    rows.push({
      label: "Every",
      text: schedule
        .map(everyWords)
        .map((every) => every.replace(/^every /, ""))
        .join("; "),
    });
  for (const hook of hooks) rows.push({ label: "On", mono: hook });
  if (kind !== "poll") return rows;
  if (run !== undefined) rows.push({ label: "Command", code: run });
  rows.push(
    {
      label: "Item key",
      mono: "key",
      text: "an item is new the first time its key shows up",
    },
    { label: "Runs in", text: "The factory's folder" },
    {
      label: "Starts",
      mono: stage === undefined ? "the first stage" : stageName(stage),
      known: stage,
      text: "the automation's text and the item become the task's request",
    },
  );
  if (claim !== undefined)
    rows.push(
      {
        label: "Claim",
        code: claim,
        text: `stands ${secondsWords(leaseSeconds ?? 0)} after it was last renewed`,
      },
      claimant === undefined
        ? { label: "Claims as", text: "No claim was asked for yet" }
        : { label: "Claims as", mono: claimant },
    );
  return rows;
}

/** What the last poll did with each item it names. A poll records no title: the task's stands for it. */
function itemsOf(factory: string, poll: PollData | undefined): PollItem[] {
  if (poll === undefined) return [];
  return [
    ...poll.started.map(
      ({ key, taskId, title, status }): PollItem => ({
        id: key,
        title: title ?? taskId,
        under:
          status === undefined
            ? "Its task is not known here"
            : `Task is ${status}`,
        state: "Task started",
        tone: "run",
        to: taskAddress(factory, taskId),
      }),
    ),
    ...poll.refused.map(
      ({ key, reason }): PollItem => ({
        id: key,
        title: "No task",
        under: reason,
        state: "Refused",
      }),
    ),
    ...poll.held.map(
      (key): PollItem => ({
        id: key,
        title: "No task yet",
        under: "Over the most one poll starts; a later poll starts it",
        state: "Held",
      }),
    ),
    ...poll.skipped.map(
      ({ key, by, since }): PollItem => ({
        id: key,
        title: "No task here",
        under: `By ${by}${since === undefined ? "" : ` since ${since}`}`,
        state: "Claimed elsewhere",
      }),
    ),
  ];
}

const NOT_BUILT_LIMIT = { value: undefined, note: NOT_BUILT, notBuilt: true };

/** The limits its file sets, in the design's rows, and the design's two that the runtime lacks. */
function limitsOf(automation: AutomationData): Limit[] {
  const { maxItems, timeoutSeconds, leaseSeconds } = automation;
  const set: Limit[] = [];
  if (maxItems !== undefined)
    set.push({
      label: "Most tasks one poll starts",
      value: String(maxItems),
      note: "maxItems in its file",
    });
  if (timeoutSeconds !== undefined)
    set.push({
      label: "Time one poll may take",
      value: secondsWords(timeoutSeconds),
      note: "timeoutSeconds in its file",
    });
  if (leaseSeconds !== undefined)
    set.push({
      label: "A claim stands",
      value: secondsWords(leaseSeconds),
      note: "claim.leaseSeconds in its file",
    });
  return [
    ...set,
    { label: "Parallel tasks", bar: { of: 2, full: 0 }, ...NOT_BUILT_LIMIT },
    { label: "Queued", bar: { of: 1, full: 0 }, ...NOT_BUILT_LIMIT },
  ];
}

/** The limits of its file as they are written there, for the chip in the card's head. */
function limitChip({ maxItems, timeoutSeconds }: AutomationData) {
  const said = [
    maxItems === undefined ? "" : `maxItems ${maxItems}`,
    timeoutSeconds === undefined
      ? ""
      : `timeout ${secondsWords(timeoutSeconds)}`,
  ].filter((word) => word !== "");
  return said.length === 0 ? undefined : said.join(" · ");
}

function Shown(props: {
  readonly factory: string;
  readonly data: OneData;
  readonly more: (() => void) | undefined;
}) {
  const { factory, data } = props;
  const { automation } = data;
  const { lastPoll, kind, polled, name } = automation;
  const items = itemsOf(factory, lastPoll);
  const chip = limitChip(automation);
  const rows = triggerRows(data);
  return (
    <DetailPage>
      <ThingHead
        back={{ text: "Automations", to: placeOf(factory, "automations") }}
        title={nameOf(automation)}
        about={`${automation.about}${automation.about === "" ? "" : " "}Defined in ${automation.file}.`}
        actionAt="beside"
        action={
          <DetailActions>
            <BoxedSwitch label="Active on this machine" checked={polled} />
            <Off
              text="Poll now"
              about={`polls ${name} once`}
              icon="clock"
              size="full"
            />
            <Off
              text="Open in editor"
              about="opens the automation's file"
              icon="code"
              size="full"
            />
          </DetailActions>
        }
      />
      {kind === "poll" ? (
        <Numbers data={data} />
      ) : (
        <Notice text="Nothing fires this automation: the runner fires only a poll (x-ofs.poll in its file). A schedule that starts a task by itself and a hook are not built yet." />
      )}
      <DetailColumns
        main={
          <>
            <DetailCard
              title="Trigger"
              end={
                <MonoChip
                  plain
                  text={firesWords(automation).split(" · ")[0] ?? ""}
                />
              }
            >
              {rows.length === 0 ? (
                <DetailNote text="Its file names no trigger" />
              ) : (
                <FactRows rows={rows} />
              )}
            </DetailCard>
            <History factory={factory} data={data} more={props.more} />
          </>
        }
        side={
          <>
            <DetailCard
              title="Items in the last poll"
              tight
              {...(lastPoll !== undefined && { end: String(lastPoll.items) })}
            >
              <PollItems
                items={items}
                empty={
                  lastPoll === undefined
                    ? "It has not polled yet"
                    : "The last poll started, refused and held nothing"
                }
              />
              <DetailNote text="An item that has been seen never starts a second task. A poll records the items it started, refused or held, not those it had seen before." />
            </DetailCard>
            <DetailCard
              title="Limits"
              {...(chip !== undefined && { end: <MonoChip text={chip} /> })}
            >
              <Limits limits={limitsOf(automation)} />
            </DetailCard>
            <RunnerNote
              on={data.polling}
              title="Fires only while the runner runs."
              text="Polls missed while it is off are not made up. The first poll after it starts sees anything new."
            />
          </>
        }
      />
    </DetailPage>
  );
}

export function Detail(props: {
  readonly factory: string;
  readonly name: string;
}) {
  const { factory, name } = props;
  const { ask } = useServices();
  const [limit, setLimit] = useState(FIRST_POLLS);
  const query = useQuery(automationQuery(ask, factory, name, limit));
  const { data: known, isError, dataUpdatedAt } = query;
  const back = placeOf(factory, "automations");
  if (known === undefined && isError)
    return (
      <Unavailable
        what="The server's answer about this automation cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui" />}
      />
    );
  if (known === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the automation" }}>
        <ThingHead back={{ text: "Automations", to: back }} title={name} />
      </Content>
    );
  if (known === null)
    return (
      <Stack gap="large">
        <ThingHead back={{ text: "Automations", to: back }} title={name} />
        <Empty
          what={`This factory has no automation ${name}.`}
          next="It may have been renamed or taken out of the factory's files. The list has those that are there."
          action={
            <Link text="Automations" to={{ kind: "inside", path: back }} />
          }
        />
      </Stack>
    );
  const more =
    limit < MOST_POLLS
      ? () => setLimit(Math.min(MOST_POLLS, limit + FIRST_POLLS * 2))
      : undefined;
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Shown factory={factory} data={known} more={more} />
    </Content>
  );
}
