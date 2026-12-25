/**
 * Automations: the files of the factory that start work by themselves, what fires each, when it
 * last started a task and when it is due next. `/<factory>/automations/<name>` opens one with its polls, and
 * `/<factory>/automations/new/automation` the form of a new one. Each can be run now
 * (`run-now.tsx`); whether it is on is what its file says, which its own page switches
 * (`switch.tsx`) and the list shows.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  AutomationCard,
  EndRule,
  RunnerLine,
} from "../../kit/automation-card.tsx";
import { ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { PlainPill } from "../../kit/record.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { useClockTime } from "../../shell/clock.ts";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import { NewLoopLink } from "../improvement/loop-link.tsx";
import type { Crumb, PageProps } from "../registry.ts";
import { Detail } from "./detail.tsx";
import { NewAutomation } from "./new.tsx";
import { RunNow } from "./run-now.tsx";
import {
  type AutomationData,
  automationsQuery,
  type ListData,
} from "./reads.ts";
import {
  firesWords,
  lastFacts,
  nameOf,
  nextWords,
  switchWords,
  waitingWords,
} from "./words.ts";

const TITLE = "Automations";
const ABOUT =
  "Schedules, git hooks and polls that start work for this factory. Each one is a file in the repository.";

/** The two parts of the address of the form: no automation's own address has two. */
const NEW = ["new", "automation"] as const;
const isNew = (rest: readonly string[]) =>
  rest.length === NEW.length && rest.every((part, at) => part === NEW[at]);

/** No part after the page in the address: the list. */
const HERE: readonly string[] = [];

/** Where the reader is: the page, and the automation that is open on it by the name its file gives it. */
function useCrumbs({ factory, rest = HERE }: PageProps): readonly Crumb[] {
  const { ask } = useServices();
  const { data } = useQuery(automationsQuery(ask, factory));
  const [name] = rest;
  if (name === undefined) return [{ label: TITLE }];
  const list = { label: TITLE, to: placeOf(factory, "automations") };
  if (isNew(rest)) return [list, { label: "New automation" }];
  const found = data?.automations.find((a) => a.name === name);
  return [list, { label: found === undefined ? name : nameOf(found) }];
}

export { useCrumbs as crumbs };

/** Laid out and not shown while the real ones load, so that each part holds a place. */
const PLACEHOLDER: ListData = {
  now: "",
  polling: false,
  automations: ["first", "second", "third"].map((name) => ({
    name,
    about: "about",
    file: "file",
    kind: "poll",
    enabled: true,
    fires: true,
    schedule: [],
    hooks: [],
    failedInRow: 0,
    failedInRowAtLeast: false,
  })),
};

/** The design's picture by what fires it; one that nothing fires has the plain one. */
const TILE = {
  poll: "poll",
  schedule: "sun",
  hook: "hook",
  none: "bars",
} as const;

function Card(props: {
  readonly factory: string;
  readonly automation: AutomationData;
  readonly data: ListData;
}) {
  const { factory, automation, data } = props;
  const { name, kind, fires } = automation;
  const now = useClockTime(data.now);
  const next = nextWords(automation, data.polling, now);
  const waiting = waitingWords(automation, data.polling, now);
  return (
    <AutomationCard
      tile={TILE[kind]}
      name={nameOf(automation)}
      to={placeOf(factory, "automations", name)}
      fires={firesWords(automation)}
      about={automation.about}
      facts={[
        ...lastFacts(automation, now),
        { label: "Next", ...next },
        ...(waiting === undefined ? [] : [{ label: "Asked for", ...waiting }]),
      ]}
      file={automation.file}
      quiet={!fires || !data.polling}
      end={
        <>
          <RunNow
            factory={factory}
            name={name}
            title={nameOf(automation)}
            text="Run now"
            look="ghost"
          />
          <EndRule />
          <PlainPill text={switchWords(automation)} />
        </>
      }
    />
  );
}

const NOTE =
  "Automations fire only while the runner is running. One is switched on or off on its own page.";

function Runner({ data }: { readonly data: ListData }) {
  const all = data.automations.length;
  const fire = data.automations.filter((a) => a.fires).length;
  return data.polling ? (
    <RunnerLine
      on
      title="Runner online"
      text={`${fire} of ${all} fire by themselves`}
      note={NOTE}
    />
  ) : (
    <RunnerLine
      on={false}
      title="Runner offline"
      text={`none of ${all} fires until it runs`}
      note={NOTE}
    />
  );
}

const NewLink = ({ factory }: { readonly factory: string }) => (
  <ButtonLink
    to={{ kind: "inside", path: placeOf(factory, "automations", ...NEW) }}
    look="primary"
    icon={<Icon name="add" />}
    text="New automation"
  />
);

const Head = (props: {
  readonly factory: string;
  readonly children?: ReactNode;
}) => (
  <Stack>
    <ThingHead
      title={TITLE}
      about={ABOUT}
      actionAt="beside"
      action={
        <Row gap="small">
          <NewLoopLink factory={props.factory} />
          <NewLink factory={props.factory} />
        </Row>
      }
    />
    {props.children}
  </Stack>
);

const NoAutomation = () => (
  <Empty
    what="This factory has no automation yet."
    next="An automation is a file of the factory, automations/<name>/automation.md: a schedule and the request of the task it starts. With a command under x-ofs.poll the runner polls instead, and starts a task for each new item."
    action={<Command command="ofs triggers" />}
  />
);

function List(props: { readonly factory: string; readonly data: ListData }) {
  const { factory, data } = props;
  if (data.problem !== undefined)
    return (
      <Stack gap="large">
        <Head factory={factory} />
        <Unavailable
          what={`The automations cannot be read: ${data.problem}.`}
          next="The runner starts nothing of this factory by itself until its files can be read. Your terminal says what is wrong with them."
          action={<Command command="ofs triggers" />}
        />
      </Stack>
    );
  if (data.automations.length === 0)
    return (
      <Stack gap="large">
        <Head factory={factory} />
        <NoAutomation />
      </Stack>
    );
  return (
    <Head factory={factory}>
      <Runner data={data} />
      <Stack gap="snug">
        {data.automations.map((automation) => (
          <Card
            key={automation.name}
            factory={factory}
            automation={automation}
            data={data}
          />
        ))}
      </Stack>
    </Head>
  );
}

function ListPage({ factory }: { readonly factory: string }) {
  const { ask } = useServices();
  const query = useQuery(automationsQuery(ask, factory));
  const { data: known, isError, dataUpdatedAt } = query;
  if (known === undefined && isError)
    return (
      <Stack gap="large">
        <Head factory={factory} />
        <Unavailable
          what="The server's answer about the automations cannot be read."
          next="The page and the server may be of two versions. Stop the control room and start it again."
          action={<Command command="ofs ui" />}
        />
      </Stack>
    );
  if (known === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the automations" }}>
        <List factory={factory} data={PLACEHOLDER} />
      </Content>
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <List factory={factory} data={known} />
    </Content>
  );
}

export function Page({ factory, rest = HERE }: PageProps) {
  const [name] = rest;
  if (name === undefined) return <ListPage factory={factory} />;
  if (isNew(rest)) return <NewAutomation factory={factory} />;
  return <Detail key={name} factory={factory} name={name} />;
}
