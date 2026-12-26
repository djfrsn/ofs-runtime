/**
 * The Dashboard: whether anything runs, what needs a person in any factory, and how each factory is
 * doing. Where one factory is registered it says nothing that tells several apart. A failed task is
 * retried from its row, and the runner started and stopped; where else a person would act it shows
 * the command, or a button that is off until the control room can do it.
 */
import { FactorySummaryPlace } from "../../contributions/places.tsx";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState } from "react";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Card, Section } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Unavailable } from "../../kit/data-state.tsx";
import { Fact, Facts, SlotsFact } from "../../kit/facts.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { LinkList } from "../../kit/link-list.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { Text } from "../../kit/text.tsx";
import { PlanWay } from "../../plans/plan-way.tsx";
import { pageAddress } from "../../shell/address.ts";
import { FactoryNumbers } from "../../shell/headlines.tsx";
import { LiveFact } from "../../shell/live-words.tsx";
import { StartRunner, StopRunner } from "../../shell/runner-acts.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { FactoryCards } from "./factory-cards.tsx";
import { Fixes } from "./fixes.tsx";
import {
  LooksFinished,
  type MatchNeed,
  partsOf,
  withMatches,
} from "./looks-finished.tsx";
import { useNarrow } from "./narrow.ts";
import { type NeedRow, needsOf } from "./needs.ts";
import { type DashboardData, dashboardQuery, isSeveral } from "./reads.ts";
import { RetryRow } from "./retry-row.tsx";
import { type Hold, useStill } from "./still.ts";

export { TotalNumbers as Top } from "../../shell/headlines.tsx";

const numbersOf = (factory: string) => (
  <FactoryNumbers factory={factory} look="line" />
);

const planOf = (factory: string) => <PlanWay factory={factory} />;

const fixesOf = (factory: string) => <Fixes factory={factory} />;

const NO_COST = {
  usd: null,
  estimatedUsd: null,
  reported: 0,
  estimated: 0,
  notReported: 0,
};

/** Laid out and not shown while the real one loads, so that each part holds a place. */
const PLACEHOLDER: DashboardData = {
  now: "",
  machine: { slotsUsed: 0, limit: 0, runtimeAlive: true },
  queued: 0,
  gates: [],
  failed: [],
  held: [],
  looksFinished: [],
  factories: [
    {
      id: "factory",
      name: "Factory",
      repositories: ["repository"],
      counts: {
        queued: 0,
        running: 0,
        waiting_gate: 0,
        waiting_retry: 0,
        completed: 0,
        failed: 0,
        cancelled: 0,
      },
      openGates: 0,
      cost: { today: NO_COST, week: NO_COST },
      completedWeek: 0,
      thingsToFix: 0,
      fileErrors: 0,
    },
  ],
  problems: [],
};

/** A part of the page that says what it waits for until there is data. */
const Awaited = (props: {
  readonly loading: boolean;
  readonly label: string;
  readonly children: ReactNode;
}) => (
  <Content
    state={
      props.loading
        ? { kind: "loading", label: props.label }
        : { kind: "ready" }
    }
  >
    {props.children}
  </Content>
);

/** No command changes the limit: it is a line of the machine's config file. */
const OPEN_CONFIG = '${EDITOR:-vi} "${OFS_HOME:-$HOME/.ofs}/config.yaml"';

const NotRunning = () => (
  <Facts look="note">
    <Row gap="small">
      No runner is alive, so queued tasks wait.
      <StartRunner look="link" />
    </Row>
  </Facts>
);

/**
 * A task whose command stage waits to be run again, or whose agent has reached its usage limit,
 * holds no slot meanwhile (docs/cli.md), so the slots in use are fewer than the tasks under way:
 * the line says how many those are, and which limits some of them wait for.
 */
export function noSlotWords({ factories }: DashboardData): string {
  const limits = new Set(
    factories.flatMap(({ listed }) => listed?.limits ?? []),
  );
  const waiting = factories.reduce(
    (sum, { counts }) => sum + counts.waiting_retry,
    0,
  );
  if (waiting === 0) return "";
  const many = waiting.toLocaleString("en-US");
  const count =
    waiting === 1
      ? "1 more task waits to be run again and holds no slot."
      : `${many} more tasks wait to be run again and hold no slot.`;
  return [count, ...[...limits].map((limit) => `${limit}.`)].join(" ");
}

function Runner({ data }: { readonly data: DashboardData }) {
  const { machine, queued } = data;
  const { runtimeAlive: alive, slotsUsed, limit } = machine;
  const noSlot = noSlotWords(data);
  // With nothing to say under the line, the whole strip is one row.
  const under = !alive ? (
    <NotRunning />
  ) : noSlot !== "" ? (
    <Facts look="note">
      <Fact label={noSlot} />
    </Facts>
  ) : undefined;
  return (
    <Card look="line">
      <Stack gap="small">
        <Row apart gap="none">
          <Facts>
            <Fact
              state={alive ? "ok" : "warn"}
              alive={alive}
              value={alive ? "Runner running" : "Runner not running"}
            />
            <SlotsFact used={slotsUsed} of={limit} />
            <Fact value={queued.toLocaleString("en-US")} unit="queued" />
          </Facts>
          <Row gap="medium">
            {under === undefined && <LiveFact />}
            <Facts look="small" between="gap">
              <Fact label="Parallel tasks" value={String(limit)} />
              <Popover
                title="Parallel tasks"
                trigger={<Button look="link">Change</Button>}
              >
                <Text text="How many tasks run at once is limits.parallelRuns in the machine's config file:" />
                <Command command={OPEN_CONFIG} />
              </Popover>
              {alive && <StopRunner look="link" />}
            </Facts>
          </Row>
        </Row>
        {under !== undefined && (
          <Row apart gap="none">
            <div>{under}</div>
            <LiveFact />
          </Row>
        )}
      </Stack>
    </Card>
  );
}

function needsNote({ held }: DashboardData, waiting: number): string {
  if (waiting === 1) return "1 change is shown when you move away";
  if (waiting > 1) return `${waiting} changes are shown when you move away`;
  return held === undefined ? "Held tasks: not available" : "";
}

/** The button of a failed task's row; that of any other is not built yet. */
const retryIn =
  (onGiven: (row: string) => void) =>
  ({ id, text, failed }: NeedRow) =>
    failed && (
      <RetryRow task={failed} name={text} onGiven={() => onGiven(id)} />
    );

function Inbox(props: {
  readonly loading: boolean;
  readonly several: boolean;
  readonly data: DashboardData;
  readonly rows: readonly NeedRow[];
  readonly matches: readonly MatchNeed[];
  readonly waiting: number;
  readonly hold: Hold;
  /** Told of a row whose button gave its command. */
  readonly onGiven: (row: string) => void;
}) {
  const { loading, several, data, rows, matches, waiting, hold, onGiven } =
    props;
  const narrow = useNarrow();
  return (
    <Section
      title="Inbox"
      look="list"
      beside={
        <>
          {!loading && (
            <CountPill count={rows.length + matches.length} label="waiting" />
          )}
          <div role="status">
            <Facts look="note">{loading ? "" : needsNote(data, waiting)}</Facts>
          </div>
        </>
      }
      action={several && <Facts look="note">across every factory</Facts>}
    >
      <Awaited loading={loading} label="Loading the Inbox">
        <div {...hold}>
          {(rows.length > 0 || matches.length === 0) && (
            <LinkList
              label="What waits on you"
              rows={rows}
              now={data.now}
              empty="Nothing waiting on you"
              narrow={narrow}
              act={retryIn(onGiven)}
            />
          )}
          <LooksFinished matches={matches} now={data.now} narrow={narrow} />
        </div>
      </Awaited>
    </Section>
  );
}

/** The line under the page's title. */
export function About() {
  const { ask } = useServices();
  const { data } = useQuery(dashboardQuery(ask));
  return (
    <Text
      look="lead"
      text={
        data === undefined || isSeveral(data)
          ? "Every factory and the runner they share."
          : "Your factory and its runner."
      }
    />
  );
}

/** What waits; where there is one factory no row says whose it is. */
function waitsOf(data: DashboardData) {
  const all = withMatches(needsOf(data), data.looksFinished);
  return isSeveral(data) ? all : all.map((one) => ({ ...one, of: undefined }));
}

/** What stands beside the page's title. */
export const Action = () => (
  <ButtonLink
    size="large"
    icon={<Icon name="add" />}
    text="Add a factory"
    to={{ kind: "inside", path: "/setup" }}
  />
);

/** In the line of a factory's costs, so the card is no higher for it: what each plugin's view of the factory says. */
const summaryOf = (factory: string) => (
  <FactorySummaryPlace factory={factory} />
);

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const { data: known, isError, dataUpdatedAt } = useQuery(dashboardQuery(ask));
  const loading = known === undefined;
  const data = known ?? PLACEHOLDER;
  // Until the server has answered it is not known that there is one alone.
  const several = loading || isSeveral(data);
  const all = useMemo(() => waitsOf(data), [data]);
  const [given, setGiven] = useState<ReadonlySet<string>>(new Set());
  const { rows: needs, waiting, hold } = useStill(all, given);
  if (loading && isError)
    return (
      <Unavailable
        what="The server's answer about the factories cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui" />}
      />
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Stack>
        <Awaited loading={loading} label="Loading the runner">
          <Runner data={data} />
        </Awaited>
        <Inbox
          {...{ loading, several, data, waiting, hold }}
          {...partsOf(needs)}
          onGiven={(row) => setGiven((rows) => new Set([...rows, row]))}
        />
        <Section
          title={several ? "Factories" : "Factory"}
          // The sidebar has a part named Factories too: two parts of one page have two names.
          name={several ? "Factory cards" : "Factory card"}
          look="group"
          beside={
            !loading &&
            several && (
              <CountPill
                count={data.factories.length + data.problems.length}
                label="registered"
              />
            )
          }
          action={
            <Link
              small
              text="All tasks"
              to={{ kind: "inside", path: pageAddress(factory, "all-tasks") }}
            />
          }
        >
          <Awaited loading={loading} label="Loading the factories">
            <FactoryCards
              data={data}
              hold={hold}
              fixes={fixesOf}
              {...(!loading && { under: summaryOf, foot: planOf })}
              {...(!loading && several && { numbers: numbersOf })}
            />
          </Awaited>
        </Section>
      </Stack>
    </Content>
  );
}
