/**
 * The Dashboard: whether anything runs, what needs a person in any factory, and how each factory is
 * doing. It reads and changes nothing; where a person would act it shows the command.
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Unavailable } from "../../kit/data-state.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { LinkList, type LinkRow } from "../../kit/link-list.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { CountPill } from "../../kit/pill.tsx";
import { StateWord } from "../../kit/state-word.tsx";
import { Heading, Text } from "../../kit/text.tsx";
import { ValueView } from "../../kit/value.tsx";
import { useServices } from "../../shell/services.ts";
import { FactoryCards } from "./factory-cards.tsx";
import { needsOf } from "./needs.ts";
import { type DashboardData, dashboardQuery } from "./reads.ts";
import { type Hold, useStill } from "./still.ts";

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
  factories: [
    {
      id: "factory",
      name: "Factory",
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

/** One line, and the commands behind its button. */
function Runner({ data }: { readonly data: DashboardData }) {
  const { machine, queued } = data;
  const { runtimeAlive: alive, slotsUsed, limit } = machine;
  return (
    <Row>
      <StateWord
        tone={alive ? "good" : "warning"}
        word={alive ? "Runner running" : "Runner not running"}
      />
      <ValueView
        value={{
          type: "number",
          value: slotsUsed,
          unit: `of ${limit} slots in use`,
        }}
      />
      <ValueView
        value={{
          type: "number",
          value: queued,
          unit: queued === 1 ? "task queued" : "tasks queued",
        }}
      />
      <Popover
        title="The runner"
        trigger={
          <Button look="ghost" dense>
            How
          </Button>
        }
      >
        <Text
          text={
            alive
              ? "To stop it, in your terminal:"
              : "To start it, in your terminal:"
          }
        />
        <Command command={alive ? "ofs stop" : "ofs start"} />
        <Text text="To change how many slots there are, set limits.parallelRuns in the machine's config file:" />
        <Command command={OPEN_CONFIG} />
      </Popover>
    </Row>
  );
}

function needsNote({ held }: DashboardData, waiting: number): string {
  if (waiting === 1) return "1 change is shown when you move away";
  if (waiting > 1) return `${waiting} changes are shown when you move away`;
  return held === undefined ? "Held tasks: not available" : "";
}

function NeedsYou(props: {
  readonly loading: boolean;
  readonly data: DashboardData;
  readonly rows: readonly LinkRow[];
  readonly waiting: number;
  readonly hold: Hold;
}) {
  const { loading, data, rows, waiting, hold } = props;
  return (
    <Stack gap="small">
      <Row>
        <Heading level={2} text="Needs you" />
        {rows.length > 0 && <CountPill count={rows.length} label="waiting" />}
        <div role="status">
          <Text text={loading ? "" : needsNote(data, waiting)} />
        </div>
      </Row>
      <Awaited loading={loading} label="Loading what needs you">
        <div {...hold}>
          <LinkList
            label="What needs you"
            rows={rows}
            now={data.now}
            empty="Nothing needs you. An open gate, a failed task or a held task of any factory appears here by itself."
          />
        </div>
      </Awaited>
    </Stack>
  );
}

export function Page() {
  const { ask } = useServices();
  const { data: known, isError, dataUpdatedAt } = useQuery(dashboardQuery(ask));
  const loading = known === undefined;
  const data = known ?? PLACEHOLDER;
  const all = useMemo(() => needsOf(data), [data]);
  const { rows, waiting, hold } = useStill(all);
  if (loading && isError)
    return (
      <Unavailable
        what="The server's answer about the factories cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui --next" />}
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
      <Stack gap="large">
        <Awaited loading={loading} label="Loading the runner">
          <Runner data={data} />
        </Awaited>
        <NeedsYou {...{ loading, data, rows, waiting, hold }} />
        <Stack>
          <Heading level={2} text="Factories" />
          <Awaited loading={loading} label="Loading the factories">
            <FactoryCards data={data} hold={hold} />
          </Awaited>
        </Stack>
      </Stack>
    </Content>
  );
}
