/**
 * Improve (`#/improve?factory=<id>&proposal=<id>`): what repeats in one factory's event log,
 * which of those patterns are candidates for a change to the factory's files, and the proposals
 * a person has started. Read-only, like every view: it starts no proposal and dismisses none; it
 * shows the exact command for a person to copy and says that only a person runs it. The page
 * computes nothing of its own: the patterns, the thresholds and every command come from
 * `/api/improve`. Every text comes from the event log or a proposal record and is written as text.
 */
import { useCallback, useEffect, useState } from "react";
import type { ImproveResponse } from "../../../../src/ui/server/api-types.ts";
import { type Resource, useResource } from "../../data/services.tsx";
import type { Route } from "../../shell/routes.ts";
import { ErrorBox } from "../../kit/alert.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { SelectField } from "../../kit/fields.tsx";
import { ViewTitle } from "../../kit/text.tsx";
import { type Controls, useControls } from "./controls.ts";
import { Patterns } from "./patterns.tsx";
import { ProposalDetail } from "./proposal-detail.tsx";
import { ProposalList } from "./proposal-list.tsx";
import { improveSchema } from "./schema.ts";
import { countsLine, leftOut } from "./words.ts";

function improvePath(factory: string): string {
  return factory === ""
    ? "/api/improve"
    : `/api/improve?factory=${encodeURIComponent(factory)}`;
}

function Head(props: { readonly data: ImproveResponse | null }) {
  return (
    <div
      data-slot="view-head"
      className="mb-md flex flex-wrap items-baseline gap-x-lg gap-y-xs"
    >
      <ViewTitle>Improve</ViewTitle>
      <p
        role="status"
        aria-live="polite"
        data-slot="improve-counts"
        className="m-0 text-sm text-muted"
      >
        {props.data === null ? "" : countsLine(props.data)}
      </p>
      <p className="m-0 text-sm text-muted">
        The problems that repeat in this factory’s log, and the changes a person
        has proposed from them. This page starts nothing and dismisses nothing.
      </p>
    </div>
  );
}

function Rule(props: { readonly data: ImproveResponse }) {
  const { data } = props;
  const out = leftOut(data.excluded);
  return (
    <>
      <p
        data-slot="improve-rule"
        className="m-0 mt-sm max-w-180 text-sm text-muted"
      >
        {data.candidateRule}
        {out === null ? "" : ` ${out}`}
      </p>
      {data.problem === undefined ? null : (
        <p className="m-0 mt-xs max-w-180 text-sm break-words text-muted">
          The factory’s own files could not be read, so the runtime's default
          thresholds apply: {data.problem}
        </p>
      )}
    </>
  );
}

/** How the reader got to a proposal: from the address, or by opening it here. */
interface Opened {
  readonly id: string;
  readonly focus: boolean;
}

function Report(props: {
  readonly data: ImproveResponse;
  readonly controls: Controls;
  readonly onControls: (next: Controls) => void;
}) {
  const { data, controls, onControls } = props;
  const factory = data.factory.id;
  // While another factory's report loads, the last one stays; its proposal waits for its own.
  const current = controls.factory === "" || controls.factory === factory;
  const [opened, setOpened] = useState<Opened | null>(null);
  const focus = opened !== null && opened.id === controls.proposal;
  const open = useCallback(
    (id: string) => {
      setOpened({ id, focus: true });
      onControls({ factory, proposal: id });
    },
    [factory, onControls],
  );
  const close = useCallback(() => {
    const was = controls.proposal;
    onControls({ factory, proposal: "" });
    const button = document.querySelector<HTMLElement>(
      `[data-proposal="${CSS.escape(was)}"] [data-slot="proposal-open"]`,
    );
    button?.focus({ preventScroll: true });
  }, [controls.proposal, factory, onControls]);
  return (
    <>
      <div className="flex">
        <SelectField
          id="improve-factory"
          slot="field-select"
          label="Factory"
          options={data.factories.map((f) => ({ value: f.id, label: f.name }))}
          value={controls.factory === "" ? factory : controls.factory}
          onChange={(id) => onControls({ factory: id, proposal: "" })}
        />
      </div>
      <Rule data={data} />
      {data.unreadable === undefined ? (
        <>
          <Patterns data={data} onProposal={open} />
          <ProposalList
            proposals={data.proposals}
            selected={controls.proposal}
            onOpen={open}
          />
        </>
      ) : (
        <EmptyState
          title="No report: the state of this factory cannot be read"
          text={data.unreadable.message}
        />
      )}
      {controls.proposal === "" || !current ? null : (
        <ProposalDetail
          key={`${factory}/${controls.proposal}`}
          factory={factory}
          id={controls.proposal}
          focus={focus && opened.focus}
          onClose={close}
        />
      )}
    </>
  );
}

function NoFactory() {
  return (
    <EmptyState
      title="No factory is registered on this machine"
      text="The improve loop reads a registered factory’s own event log, finds the problems that repeat, and a person proposes a change to the factory’s files from them."
      commands={["ofs register <path-to-factory>"]}
    />
  );
}

/**
 * The report of the factory asked for. While another factory's report loads, the last one stays
 * on screen, so the factory control keeps its place and its focus.
 */
function Body(props: {
  readonly data: ImproveResponse;
  readonly controls: Controls;
  readonly onControls: (next: Controls) => void;
}) {
  if (props.data.factories.length === 0) return <NoFactory />;
  return (
    <Report
      data={props.data}
      controls={props.controls}
      onControls={props.onControls}
    />
  );
}

interface ReportState {
  readonly report: Resource<ImproveResponse>;
  /** The report to show: this one when it is ready, else the last one that was. */
  readonly shown: ImproveResponse | null;
}

function useReport(factory: string): ReportState {
  const [kept, setKept] = useState<ImproveResponse | null>(null);
  // Only the events of the factory the report is of reload it; until one is in, every event.
  const report = useResource(
    improvePath(factory),
    improveSchema,
    kept === null ? {} : { filter: { factoryId: kept.factory.id } },
  );
  useEffect(() => {
    if (report.kind === "ready") setKept(report.data);
  }, [report]);
  return { report, shown: report.kind === "ready" ? report.data : kept };
}

export function ImproveView(props: { readonly route: Route }) {
  const [controls, setControls] = useControls(props.route.query);
  const { report, shown: data } = useReport(controls.factory);
  return (
    <>
      <Head data={data} />
      {report.kind === "loading" && data === null ? (
        <p className="text-muted">Loading the improvement report…</p>
      ) : null}
      {report.kind === "failed" ? (
        <ErrorBox
          title="The improvement report could not be loaded"
          message={report.message}
        />
      ) : null}
      {data === null || report.kind === "failed" ? null : (
        <Body data={data} controls={controls} onControls={setControls} />
      )}
    </>
  );
}
