/**
 * What the panels of the Blueprint share: the routes of a stage, a prompt as it reads and as it
 * was written, the tasks at a place, the views under the panel's tabs, and what is wrong with the
 * factory's files or missing on this machine.
 */
import { useQuery } from "@tanstack/react-query";
import { Fragment, type ReactNode, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { InPlace } from "../../kit/data-state.tsx";
import { agoText } from "../../kit/format.ts";
import { Finding, PanelNote, PickRow, Written } from "../../kit/inspector.tsx";
import { Part, Step, WayRow } from "../../kit/inspector-parts.tsx";
import { Tabs } from "../../kit/tabs.tsx";
import { Markdown } from "../../markdown.tsx";
import { titledOf } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import type { CheckpointsData } from "./checkpoints.ts";
import type { Route } from "./layout/routes.ts";
import { type Reads, stageId } from "./model.ts";
import {
  type BlueprintData,
  type DiagnosticData,
  type FactoryMapData,
  type GateData,
  type LiveData,
  visitsQuery,
} from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

export interface PaneProps {
  readonly map: FactoryMapData;
  readonly blueprint: BlueprintData;
  readonly reads: Reads;
  /** Absent until it is read, and when it cannot be. */
  readonly live: LiveData | undefined;
  readonly liveFailed: boolean;
  /** What the factory's file says of checkpoints; nothing where it names none. */
  readonly checkpoints: CheckpointsData | null | undefined;
  readonly onSelect: (id: string | undefined) => void;
  /** A route is pointed at, or none any more: the drawing shows its line. */
  readonly onPoint: (route: string | undefined) => void;
  readonly onClose: () => void;
}

const STATUS = new Map(
  Object.entries({
    queued: "Queued",
    running: "Running",
    waiting_gate: "Waiting on a person",
    waiting_retry: "Waiting to run again",
    completed: "Completed",
    failed: "Failed",
    cancelled: "Cancelled",
  }),
);

const statusWord = (status: string) => STATUS.get(status) ?? status;

/** One end of a route: what it is called, by its identifier too, and what choosing it chooses. */
function endOf(
  route: Route,
  end: "source" | "target",
  blueprint: BlueprintData,
) {
  const name = route[end];
  const nested = route.scope !== "root";
  if (name === "start" || name === "end") {
    const word = name === "start" ? "Start" : "End";
    return {
      name: nested ? `${word} of ${stageName(route.scope)}` : word,
      known: name,
      id: nested ? stageId(route.scope) : `${name}:root`,
    };
  }
  const stage = blueprint.stages.find((one) => one.name === name);
  return {
    name: stage?.displayName ?? stageName(name),
    known: name,
    id: stageId(name),
  };
}

/** When a route is taken, in words: every route says something. */
function whenOf(route: Route, among: readonly Route[]): string {
  if (route.when !== undefined) return route.when;
  const alone = among.every(
    (other) => other === route || other.source !== route.source,
  );
  return alone ? "Always" : "When no other holds";
}

const iconOf = ({ back, role }: Route) => {
  if (back) return "return" as const;
  return role === "other" ? ("ahead" as const) : ("on" as const);
};

/** A list of routes under its label, each with the stage at its other end and its condition. */
export function Ways(
  props: Pick<PaneProps, "blueprint" | "reads" | "onSelect" | "onPoint"> & {
    readonly title: "Goes on to" | "Goes back to" | "Comes from";
    readonly routes: readonly Route[];
  },
) {
  const { title, routes, blueprint, reads, onSelect, onPoint } = props;
  if (routes.length === 0) return null;
  const from = title === "Comes from";
  return (
    <Part label={title}>
      {routes.map((route) => {
        const end = endOf(route, from ? "source" : "target", blueprint);
        const itself = route.source === route.target;
        return (
          <WayRow
            key={route.id}
            icon={from ? "on" : iconOf(route)}
            name={itself ? `${end.name}, again` : end.name}
            known={end.known}
            note={whenOf(route, reads.get(route.scope)?.routes ?? [])}
            onPoint={(on) => onPoint(on ? route.id : undefined)}
            onPick={() => onSelect(end.id)}
          />
        );
      })}
    </Part>
  );
}

/** The ways out of one stage in the order they are tried in, each with its rule. */
export function Priority(
  props: Pick<PaneProps, "blueprint" | "reads" | "onSelect"> & {
    readonly routes: readonly Route[];
  },
) {
  const { routes, blueprint, reads, onSelect } = props;
  if (routes.length === 0) return <PanelNote>None.</PanelNote>;
  return routes.map((route, at) => {
    const end = endOf(route, "target", blueprint);
    return (
      <Step
        key={route.id}
        number={at + 1}
        name={end.name}
        known={end.known}
        note={whenOf(route, reads.get(route.scope)?.routes ?? [])}
        onPick={() => onSelect(end.id)}
      />
    );
  });
}

export const Prose = (props: { readonly text: string | undefined }) =>
  props.text === undefined || props.text.trim() === "" ? (
    <PanelNote>None declared.</PanelNote>
  ) : (
    <Written>
      <Markdown text={props.text} />
    </Written>
  );

/** A prompt as it reads, and on request as it was written. */
export function Prompt(props: { readonly text: string }) {
  const [source, setSource] = useState(false);
  if (props.text.trim() === "")
    return <PanelNote>This has no prompt of its own.</PanelNote>;
  return (
    <>
      {source ? (
        <Written source>{props.text}</Written>
      ) : (
        <Written>
          <Markdown text={props.text} />
        </Written>
      )}
      <div>
        <Button look="link" onClick={() => setSource(!source)}>
          {source ? "Show it rendered" : "Show its source"}
        </Button>
      </div>
    </>
  );
}

/** The tasks that stand somewhere now, each a link to its page. */
export function Positions(props: {
  readonly factory: string;
  readonly live: LiveData | undefined;
  readonly failed: boolean;
  readonly stage?: string;
}) {
  const { factory, live, failed, stage } = props;
  if (live === undefined)
    return (
      <InPlace
        state={
          failed
            ? { kind: "error", message: "Where the tasks are cannot be read." }
            : { kind: "loading" }
        }
        empty=""
      />
    );
  const here = live.positions.filter(
    (position) => stage === undefined || position.stage === stage,
  );
  if (here.length === 0)
    return (
      <PanelNote>
        {stage === undefined
          ? "No task of this factory is under way."
          : "No task is at this stage now."}
      </PanelNote>
    );
  /** Its state, where it is by the stage's name or by its identifier, and since when. */
  const noteOf = (
    { status, stage: at, since }: LiveData["positions"][number],
    name: (stage: string) => string,
  ) =>
    [
      statusWord(status),
      stage === undefined ? `at ${name(at)}` : "",
      since === undefined ? "" : agoText(since, live.now),
    ]
      .filter((part) => part !== "")
      .join(" · ");
  return here.map((position) => (
    <PickRow
      key={position.id}
      icon="tasks"
      name={position.title}
      of={titledOf(position)}
      note={noteOf(position, stageName)}
      noteKnown={noteOf(position, String)}
      href={taskAddress(factory, position.id)}
    />
  ));
}

export function Visits(props: {
  readonly factory: string;
  readonly stage: string;
}) {
  const { ask } = useServices();
  const { factory, stage } = props;
  const { data, isError } = useQuery(visitsQuery(ask, factory, stage));
  if (data === undefined)
    return (
      <InPlace
        state={
          isError
            ? { kind: "error", message: "The visits cannot be read." }
            : { kind: "loading" }
        }
        empty=""
      />
    );
  if (data.length === 0)
    return <PanelNote>No task has entered this stage yet.</PanelNote>;
  return data.map((visit) => (
    <PickRow
      key={`${visit.taskId} ${visit.visit}`}
      icon="tasks"
      name={visit.title}
      of={titledOf({ ...visit, id: visit.taskId })}
      note={`${statusWord(visit.status)} · visit ${visit.visit}`}
      href={taskAddress(factory, visit.taskId)}
    />
  ));
}

/** One view of the panel: its name, what it shows, and how many it holds. */
export type View = readonly [string, ReactNode, (number | undefined)?];

/**
 * The body of the panel under its tabs. With one view there is one tab, as the design has it.
 * `later` are views of the design that are not built: their tabs are there, and off.
 */
export function Views(props: {
  readonly views: readonly View[];
  readonly later?: readonly string[];
}) {
  const [shown, setShown] = useState(props.views[0]?.[0] ?? "");
  return (
    <Tabs
      label="Views of what is chosen"
      value={shown}
      onChange={setShown}
      items={[
        ...props.views.map(([label, content, count]) => ({
          value: label,
          label,
          content,
          count,
        })),
        ...(props.later ?? []).map((label) => ({
          value: label,
          label,
          content: null,
          disabled: true,
          hint: "Not built yet",
        })),
      ]}
    />
  );
}

export const Problems = (props: { readonly list: readonly DiagnosticData[] }) =>
  props.list.map((one) => (
    <Finding
      key={`${one.code} ${one.file} ${one.pointer} ${one.message}`}
      grave={one.severity === "error"}
      code={one.code}
      message={one.message}
      where={[one.file, one.pointer].filter(Boolean).join(" ")}
    />
  ));

/** How many things this machine lacks to run the factory. */
export function toFixCount({ readiness }: FactoryMapData): number {
  return (
    readiness.unmappedRoles.length +
    readiness.missingAdapters.length +
    readiness.missingCheckouts.length +
    readiness.other.length +
    (readiness.renamed === undefined ? 0 : 1)
  );
}

const used = (workers: readonly string[]) => `Used by ${workers.join(", ")}`;

/** What this machine lacks to run the factory, each with what it concerns. */
export function ToFix({ map }: { readonly map: FactoryMapData }) {
  const { unmappedRoles, missingAdapters, missingCheckouts, renamed, other } =
    map.readiness;
  return (
    <>
      {unmappedRoles.map((one) => (
        <PickRow
          key={`role ${one.role}`}
          icon="worker"
          name={one.role}
          note={`A role this machine's config does not map. ${used(one.workers)}`}
        />
      ))}
      {missingAdapters.map((one) => (
        <PickRow
          key={`adapter ${one.adapter}`}
          icon="plugin"
          name={one.adapter}
          note={`No adapter for it on this machine. ${used(one.workers)}`}
        />
      ))}
      {missingCheckouts.map((one) => (
        <Fragment key={`checkout ${one.repository}`}>
          <PickRow
            icon="branch"
            name={one.repository}
            note={
              one.reason === "gone"
                ? "Its checkout is mapped, and the folder is not there"
                : "No checkout of it on this machine"
            }
          />
          <Command command={one.command} />
        </Fragment>
      ))}
      {renamed !== undefined && (
        <PickRow
          icon="factory"
          name={renamed.nowNamed}
          note={`Its files name it so; it is registered as ${renamed.registeredAs}`}
        />
      )}
      {other.map((sentence) => (
        <PanelNote key={sentence}>{sentence}</PanelNote>
      ))}
    </>
  );
}

export function opensWords(gate: GateData): string {
  if (gate.opens === "when") return `opens when: ${gate.when ?? ""}`;
  if (gate.opens === "openIf") return "opens when a command says so";
  if (gate.opens === "requested") return "opens only when the agent asks";
  return "opens on every task";
}
