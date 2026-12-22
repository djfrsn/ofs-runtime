/**
 * The Dashboard: whether anything runs, what needs a person in any factory, and how each factory is
 * doing. It reads and changes nothing; where a person would act it shows the command.
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { Section } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Unavailable } from "../../kit/data-state.tsx";
import { Grid, Item, Stack } from "../../kit/layout.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { Stat } from "../../kit/stat.tsx";
import { Table } from "../../kit/table.tsx";
import type { TableRow } from "../../kit/table-order.ts";
import { Heading, Text } from "../../kit/text.tsx";
import { useServices } from "../../shell/services.ts";
import { FactoryCards } from "./factory-cards.tsx";
import { NEEDS_COLUMNS, needsOf } from "./needs.ts";
import { type DashboardData, dashboardQuery } from "./reads.ts";
import { useStill } from "./still.ts";

const NO_COST = {
  usd: null,
  estimatedUsd: null,
  reported: 0,
  estimated: 0,
  notReported: 0,
};

/** Laid out and not shown while the real one loads, so that each part is as high as it will be. */
const PLACEHOLDER: DashboardData = {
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

function Runner({ data }: { readonly data: DashboardData | undefined }) {
  const { machine, queued } = data ?? PLACEHOLDER;
  const { runtimeAlive: alive, slotsUsed, limit } = machine;
  return (
    <Section
      title="Runner"
      action={
        data && (
          <StatusPill
            state={alive ? "ok" : "warn"}
            word={alive ? "Running" : "Not running"}
          />
        )
      }
    >
      <Awaited loading={data === undefined} label="Loading the runner">
        <Stack>
          <Grid columns={4}>
            <Item>
              <Stat
                label="Slots in use"
                value={slotsUsed}
                unit={`of ${limit}`}
              />
            </Item>
            <Item>
              <Stat label="Tasks queued" value={queued} />
            </Item>
            <Item span={2}>
              <Stack gap="small">
                <Text
                  text={
                    alive
                      ? "To stop it, in your terminal:"
                      : "To start it, in your terminal:"
                  }
                />
                <Command command={alive ? "ofs stop" : "ofs start"} />
              </Stack>
            </Item>
          </Grid>
          <Stack gap="small">
            <Text text="To change how many slots there are, set limits.parallelRuns in the machine's config file:" />
            <Command command={OPEN_CONFIG} />
          </Stack>
        </Stack>
      </Awaited>
    </Section>
  );
}

const NO_ROWS: readonly TableRow[] = [];

/** How many rows are seen at once. The table is as high with fewer, so what is below it stays. */
const ROWS_SEEN = 6;

function needsNote(
  data: DashboardData | undefined,
  waiting: number,
): string | undefined {
  if (waiting > 0)
    return waiting === 1
      ? "1 change is shown when you leave the list"
      : `${waiting} changes are shown when you leave the list`;
  if (data !== undefined && data.held === undefined)
    return "Held tasks: not available";
  return undefined;
}

function NeedsYou({ data }: { readonly data: DashboardData | undefined }) {
  const all = useMemo(() => (data ? needsOf(data) : NO_ROWS), [data]);
  const { rows, waiting, at } = useStill(all);
  return (
    <Section
      title="Needs you"
      action={
        <div role="status">
          <Text text={needsNote(data, waiting) ?? ""} />
        </div>
      }
    >
      <div {...at}>
        <Table
          label="What needs you"
          columns={NEEDS_COLUMNS}
          rows={rows}
          pageSize={ROWS_SEEN}
          steady
          firstSort={{ column: "since", direction: "descending" }}
          state={data === undefined ? { kind: "loading" } : { kind: "ready" }}
          empty="Nothing needs you. An open gate, a failed task or a held task of any factory appears here by itself."
        />
      </div>
    </Section>
  );
}

export function Page() {
  const { ask } = useServices();
  const { data, isError, dataUpdatedAt } = useQuery(dashboardQuery(ask));
  if (data === undefined && isError)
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
        <Runner data={data} />
        <NeedsYou data={data} />
        <Stack>
          <Heading level={2} text="Factories" />
          <Awaited loading={data === undefined} label="Loading the factories">
            <FactoryCards data={data ?? PLACEHOLDER} />
          </Awaited>
        </Stack>
      </Stack>
    </Content>
  );
}
