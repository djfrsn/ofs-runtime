/**
 * One automation, as the design's board of a poll's history has it: when it polled last and polls
 * next, what its file says of its trigger, its polls with the tasks each started, the items of the
 * last poll, and its limits.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { OffSwitch } from "../../kit/automation-card.tsx";
import { Card } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { type Entry, EntryList } from "../../kit/entry-list.tsx";
import { KeyValue, type Pair } from "../../kit/key-value.tsx";
import { Grid, Item, Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Notice } from "../../kit/notice.tsx";
import { Off } from "../../kit/off.tsx";
import { Panel, PanelLines, Panels } from "../../kit/panel.tsx";
import { Badge } from "../../kit/pill.tsx";
import { ScoreKpi } from "../../kit/score-kpi.tsx";
import { Hint, Text } from "../../kit/text.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { taskAddress } from "../../shell/address.ts";
import { placeOf, useNarrow } from "../../shell/places.ts";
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

const NOT_BUILT = "Not built yet";
const UNFINISHED = new Set([
  "queued",
  "running",
  "waiting_gate",
  "waiting_retry",
]);

function Numbers({ data }: { readonly data: OneData }) {
  const narrow = useNarrow();
  const { automation, polls, day, now, polling } = data;
  const { lastPoll, failedInRow, failedInRowAtLeast } = automation;
  const started = polls.flatMap((poll) => poll.started);
  const active = started.filter(
    ({ status }) => status !== undefined && UNFINISHED.has(status),
  ).length;
  const next = nextWords(automation, polling, now);
  const due = polling ? automation.nextDue : undefined;
  return (
    <Grid columns={narrow ? 2 : 4}>
      <Item>
        <Card>
          <ScoreKpi
            small
            label="Last poll"
            value={
              lastPoll === undefined ? null : agoWords(lastPoll.at, now, true)
            }
            {...(lastPoll?.result === "ok" && { unit: "ok" })}
            {...(lastPoll === undefined
              ? { note: "It never polled" }
              : lastPoll.result !== "ok" && {
                  note: `failed: ${lastPoll.reason ?? "no reason recorded"}`,
                })}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            small
            label="Next poll in"
            value={
              due === undefined
                ? null
                : spanWords(Date.parse(due) - Date.parse(now), true)
            }
            {...(due === undefined && { note: next.value })}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            small
            label="Tasks started"
            value={String(started.length)}
            unit={`· ${active} active`}
            {...(data.total > polls.length && {
              note: `In the ${pollsWords(polls.length)} shown`,
            })}
          />
        </Card>
      </Item>
      <Item>
        <Card>
          <ScoreKpi
            small
            label="Failed polls, last 24h"
            value={String(day.failed)}
            unit={`of ${day.polls}`}
            {...(failedInRow > 0 && {
              note: `${failedInRow}${failedInRowAtLeast ? " or more" : ""} failed in a row`,
            })}
          />
        </Card>
      </Item>
    </Grid>
  );
}

const text = (label: string, value: string): Pair => ({
  label,
  value: { type: "text", text: value },
});

function triggerPairs(data: OneData): Pair[] {
  const { automation, claimant } = data;
  const { kind, schedule, hooks, run, claim, leaseSeconds, stage } = automation;
  const pairs: Pair[] = [];
  if (schedule.length > 0)
    pairs.push(text("Every", schedule.map(everyWords).join("; ")));
  for (const hook of hooks) pairs.push(text("On", hook));
  if (kind !== "poll") return pairs;
  if (run !== undefined) pairs.push(text("Command", run));
  pairs.push(
    text("Item key", "key · an item is new the first time its key shows up"),
    text("Runs in", "The factory's folder"),
    text(
      "Starts",
      `A task at ${stage ?? "the blueprint's start"} · the automation's text and the item become its request`,
    ),
  );
  if (claim !== undefined)
    pairs.push(
      text(
        "Claim",
        `${claim} · stands ${secondsWords(leaseSeconds ?? 0)} after it was last renewed`,
      ),
      text("Claims as", claimant ?? "No claim was asked for yet"),
    );
  return pairs;
}

function itemsOf(factory: string, poll: PollData | undefined): Entry[] {
  if (poll === undefined) return [];
  return [
    ...poll.started.map(
      ({ key, taskId, title, status }): Entry => ({
        id: `started ${key}`,
        title: key,
        mono: true,
        to: taskAddress(factory, taskId),
        end: "Task started",
        lines: [
          { text: title ?? taskId },
          { label: "Now", text: status ?? "" },
        ],
      }),
    ),
    ...poll.refused.map(
      ({ key, reason }): Entry => ({
        id: `refused ${key}`,
        title: key,
        mono: true,
        end: "Refused",
        lines: [{ text: reason }],
      }),
    ),
    ...poll.held.map(
      (key): Entry => ({
        id: `held ${key}`,
        title: key,
        mono: true,
        end: "Held",
        lines: [
          { text: "Over the most one poll starts; a later poll starts it." },
        ],
      }),
    ),
    ...poll.skipped.map(
      ({ key, by, since }): Entry => ({
        id: `skipped ${key}`,
        title: key,
        mono: true,
        end: "Claimed elsewhere",
        lines: [
          { text: `By ${by}${since === undefined ? "" : ` since ${since}`}` },
        ],
      }),
    ),
  ];
}

const said = (value: number | undefined, words: (n: number) => string) =>
  value === undefined ? undefined : words(value);

function limitLines(automation: AutomationData) {
  const { maxItems, timeoutSeconds, leaseSeconds } = automation;
  return [
    {
      label: "Most tasks one poll starts",
      name: "maxItems",
      value: said(maxItems, String),
      why: "It is no poll",
    },
    {
      label: "Time one poll may take",
      name: "timeoutSeconds",
      value: said(timeoutSeconds, secondsWords),
      why: "It is no poll",
    },
    {
      label: "A claim stands",
      name: "claim.leaseSeconds",
      value: said(leaseSeconds, secondsWords),
      why: "It claims nothing",
    },
    {
      label: "Parallel tasks",
      name: undefined,
      value: undefined,
      why: NOT_BUILT,
    },
    { label: "Queued", name: undefined, value: undefined, why: NOT_BUILT },
  ];
}

function Shown(props: {
  readonly factory: string;
  readonly data: OneData;
  readonly more: (() => void) | undefined;
}) {
  const { factory, data } = props;
  const narrow = useNarrow();
  const { automation } = data;
  const { lastPoll, kind, polled, name } = automation;
  const items = itemsOf(factory, lastPoll);
  return (
    <Stack gap="large">
      <ThingHead
        back={{ text: "Automations", to: placeOf(factory, "automations") }}
        title={nameOf(automation)}
        about={`${automation.about}${automation.about === "" ? "" : " "}Defined in ${automation.file}.`}
        actionAt="top"
        action={
          <Row gap="small">
            <OffSwitch label="Active on this machine" checked={polled} />
            <Off
              text="Poll now"
              about={`polls ${name} once`}
              icon="clock"
              size="full"
            />
            <Off
              text="Open in editor"
              about="opens the automation's file"
              icon="outside"
              size="full"
            />
          </Row>
        }
      />
      {kind === "poll" ? (
        <Numbers data={data} />
      ) : (
        <Notice text="Nothing fires this automation: the runner fires only a poll (x-ofs.poll in its file). A schedule that starts a task by itself and a hook are not built yet." />
      )}
      <Panels split="side" narrow={narrow}>
        <Stack gap="large">
          <Panel
            title="Trigger"
            action={
              <Badge text={firesWords(automation).split(" · ")[0] ?? ""} />
            }
          >
            <KeyValue
              pairs={triggerPairs(data)}
              empty="Its file names no trigger"
            />
          </Panel>
          <History factory={factory} data={data} more={props.more} />
        </Stack>
        <Stack gap="large">
          <Panel
            title="Items in the last poll"
            action={lastPoll === undefined ? undefined : String(lastPoll.items)}
          >
            <EntryList
              label="Items in the last poll"
              entries={items}
              empty={
                lastPoll === undefined
                  ? "It has not polled yet"
                  : "The last poll started, refused and held nothing"
              }
            />
            <Hint
              text="An item that has been seen never starts a second task"
              detail="A poll records how many items it saw and the keys of those it started, refused or held. The items it had seen before, and the title of an item, are not recorded with it."
            />
          </Panel>
          <Panel title="Limits">
            <PanelLines lines={limitLines(automation)} />
          </Panel>
          <Panel title="Fires only while the runner runs">
            <Text
              look="note"
              text="Polls missed while it is off are not made up: the first poll after it starts sees anything new."
            />
          </Panel>
        </Stack>
      </Panels>
    </Stack>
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
        action={<Command command="ofs ui --next" />}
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
